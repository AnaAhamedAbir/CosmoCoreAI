import os
import json
import requests
import re
import asyncio
import hashlib
import time
import logging
try:
    from google import genai
except ImportError:
    genai = None
    logging.getLogger(__name__).warning("google-genai library not found. Gemini AI functionalities may be limited.")
from dotenv import load_dotenv
from app.core.config import settings
import spacy
from spacy.pipeline import entityruler
import subprocess
import sys

logger = logging.getLogger(__name__)

load_dotenv()

_PLACEHOLDER_TOKENS = ("your_", "xxx", "changeme", "placeholder", "replace_me")
AUTH_COOLDOWN_SEC = 6 * 3600      # 6 hours for 401/403 invalid/revoked/expired keys
RATE_LIMIT_COOLDOWN_SEC = 90      # 90 seconds for 429 rate-limited keys

# Process-local caches (backed by Redis when available so forked Celery workers share key health)
_LOCAL_KEY_COOLDOWNS: dict[str, tuple[float, str]] = {}
_LOCAL_EXHAUSTED_LOG_UNTIL: dict[str, float] = {}


def _is_usable_api_key(key: str | None) -> bool:
    """Return True if the API key looks like a real credential rather than empty or a .env placeholder."""
    if not key or not isinstance(key, str):
        return False
    cleaned = key.strip().strip('"').strip("'")
    if len(cleaned) < 12:
        return False
    lower = cleaned.lower()
    return not any(tok in lower for tok in _PLACEHOLDER_TOKENS)


def _key_fingerprint(api_key: str) -> str:
    """Short non-reversible fingerprint so changing a key in .env automatically resets its cooldown."""
    return hashlib.sha256(api_key.strip().encode("utf-8")).hexdigest()[:12]


def _format_duration(seconds: int) -> str:
    if seconds >= 3600 and seconds % 3600 == 0:
        return f"{seconds // 3600}h"
    if seconds >= 60 and seconds % 60 == 0:
        return f"{seconds // 60}m"
    return f"{seconds}s"


def _extract_concise_api_reason(error_str: str) -> tuple[int, str]:
    """Extract (http_status, concise_reason) from _call_openai_compatible error strings."""
    if not error_str:
        return 0, "empty response"
    m = re.match(r"API Error (\d{3}):\s*(.*)", error_str, re.DOTALL)
    if not m:
        short = error_str.splitlines()[0][:80]
        return 0, short

    status = int(m.group(1))
    body = m.group(2).strip()
    detail = ""
    if body.startswith("{"):
        try:
            parsed = json.loads(body)
            err_obj = parsed.get("error") if isinstance(parsed, dict) else None
            if isinstance(err_obj, dict):
                detail = err_obj.get("code") or err_obj.get("type") or ""
        except Exception:
            detail = ""

    if status == 401:
        label = "invalid/expired key"
    elif status == 403:
        label = f"forbidden ({detail})" if detail else "forbidden/restricted key"
    elif status == 429:
        label = "rate limit"
    else:
        label = detail or "upstream failure"
    return status, f"HTTP {status} {label}"


def _get_key_cooldown_reason(provider: str, api_key: str) -> str | None:
    """Return the active mute reason if this key is on cooldown (in-memory or Redis), else None."""
    fp = _key_fingerprint(api_key)
    cache_key = f"{provider}:{fp}"
    now = time.time()

    local_entry = _LOCAL_KEY_COOLDOWNS.get(cache_key)
    if local_entry is not None:
        expires_at, reason = local_entry
        if now < expires_at:
            return reason
        _LOCAL_KEY_COOLDOWNS.pop(cache_key, None)

    try:
        from app.utils import get_redis_client
        r = get_redis_client()
        rkey = f"ai:key_cooldown:{cache_key}"
        pipe = r.pipeline(transaction=False)
        pipe.ttl(rkey)
        pipe.get(rkey)
        ttl_val, raw_reason = pipe.execute()
        if isinstance(ttl_val, int) and ttl_val > 0 and raw_reason:
            reason_str = raw_reason.decode("utf-8", errors="replace") if isinstance(raw_reason, bytes) else str(raw_reason)
            _LOCAL_KEY_COOLDOWNS[cache_key] = (now + ttl_val, reason_str)
            return reason_str
    except Exception:
        pass

    return None


def _set_key_cooldown(provider: str, api_key: str, cooldown_sec: int, reason: str) -> None:
    """Mute a failing API key locally and in Redis so all workers stop hammering it."""
    fp = _key_fingerprint(api_key)
    cache_key = f"{provider}:{fp}"
    _LOCAL_KEY_COOLDOWNS[cache_key] = (time.time() + cooldown_sec, reason)
    try:
        from app.utils import get_redis_client
        r = get_redis_client()
        r.setex(f"ai:key_cooldown:{cache_key}", cooldown_sec, reason)
    except Exception:
        pass


def _should_log_provider_exhausted(provider: str, keys: list[str], window_sec: int) -> bool:
    """Ensure 'all keys unavailable' is logged at most once per cooldown window across all workers."""
    combo_raw = f"{provider}:" + ",".join(_key_fingerprint(k) for k in keys)
    combo_hash = hashlib.sha256(combo_raw.encode("utf-8")).hexdigest()[:12]
    now = time.time()

    until = _LOCAL_EXHAUSTED_LOG_UNTIL.get(combo_hash, 0.0)
    if now < until:
        return False
    _LOCAL_EXHAUSTED_LOG_UNTIL[combo_hash] = now + window_sec

    try:
        from app.utils import get_redis_client
        r = get_redis_client()
        acquired = r.set(f"ai:exhausted_log:{combo_hash}", "1", nx=True, ex=window_sec)
        return bool(acquired)
    except Exception:
        return True


# 1. Global AI Clients Setup (Dual Key Rotation)
gemini_client = None
gemini_clients = []

if genai is not None:
    _seen_gemini: set[str] = set()
    for _key in [getattr(settings, 'GEMINI_API_KEY', None), getattr(settings, 'GEMINI_API_KEY_2', None)]:
        if _is_usable_api_key(_key):
            _clean_gkey = _key.strip()
            if _clean_gkey in _seen_gemini:
                continue
            _seen_gemini.add(_clean_gkey)
            try:
                _client = genai.Client(api_key=_clean_gkey)
                gemini_clients.append(_client)
            except Exception as e:
                logger.warning(f"[AIService] Gemini client init skipped: {e}")

    if gemini_clients:
        gemini_client = gemini_clients[0]
        logger.info(f"[AIService] {len(gemini_clients)} Gemini client(s) initialized.")

groq_keys: list[str] = []
for _key in [getattr(settings, 'GROQ_API_KEY', None), getattr(settings, 'GROQ_API_KEY_2', None)]:
    if _is_usable_api_key(_key):
        _clean_k = _key.strip()
        if _clean_k not in groq_keys:
            groq_keys.append(_clean_k)

if groq_keys:
    logger.info(f"[AIService] {len(groq_keys)} Groq key(s) loaded.")
# 2. Global Spacy Model (Singleton)
_nlp_model = None

class AIService:
    """
    Unified AI Service capable of switching between Gemini, OpenAI, and DeepSeek.
    """
    def __init__(self):
        # Limit concurrent requests to external LLM APIs to avoid burst limits & bans
        self._concurrent_limit = asyncio.Semaphore(3)

    def _get_provider(self, requested_provider=None):
        # যদি রিকোয়েস্টে প্রোভাইডার আসে সেটা নিবে, নাহলে এনভায়রনমেন্ট ভেরিয়েবল, নাহলে ডিফল্ট 'gemini'
        if requested_provider:
            return requested_provider.lower()
        return settings.LLM_PROVIDER.lower() if hasattr(settings, 'LLM_PROVIDER') else "gemini"

    def has_usable_provider(self, requested_provider: str = None) -> bool:
        """
        Fast zero-network check: returns True if the active (or fallback) LLM provider
        has at least one configured, non-placeholder API key that is NOT currently muted.
        """
        active_provider = self._get_provider(requested_provider)

        if active_provider == "groq":
            if any(_get_key_cooldown_reason("groq", k) is None for k in groq_keys):
                return True
            return bool(gemini_clients)

        if active_provider == "gemini":
            if gemini_clients:
                return True
            return any(_get_key_cooldown_reason("groq", k) is None for k in groq_keys)

        if active_provider == "openai":
            okey = getattr(settings, "OPENAI_API_KEY", None)
            return _is_usable_api_key(okey) and _get_key_cooldown_reason("openai", okey) is None

        if active_provider == "deepseek":
            dkey = getattr(settings, "DEEPSEEK_API_KEY", None)
            return _is_usable_api_key(dkey) and _get_key_cooldown_reason("deepseek", dkey) is None

        return False

    # --- Core Generation Methods ---

    async def generate_market_sentiment_summary(self, headlines: str, asset: str, provider: str = None) -> str:
        system_prompt = f"""
        You are a crypto market analyst. 
        Analyze these headlines for {asset} and provide a concise 2-sentence summary of the current market sentiment (Bullish/Bearish/Neutral) and why.
        """
        user_content = f"Headlines: {headlines}"
        return await self._route_request(system_prompt, user_content, provider)

    async def generate_macro_overview(self, macro_data: str, provider: str = None, language: str = "en") -> str:
        lang_instruction = "Respond in English." if language == "en" else "Respond in Bengali (Bangla)."

        system_prompt = f"""
        You are a Global Macro Strategist for a hedge fund.
        Analyze the provided economic indicators (CPI, Rates, GDP, etc.) and generate a concise "Macro Overview" for traders.
        Focus on:
        1. Inflationary/Deflationary trends.
        2. Central Bank Policy outlook (Hawkish/Dovish).
        3. Overall Risk Sentiment (Risk-On/Risk-Off).
        
        Keep it professional, concise (max 3 sentences), and actionable for a crypto/stock trader.
        {lang_instruction}
        """
        user_content = f"Economic Data: {macro_data}"
        return await self._route_request(system_prompt, user_content, provider)

    async def generate_ai_strategy_templates(self, user_prompt: str = None, provider: str = None):
        system_instruction = """
        You are a professional quantitative trading architect. Generate 3 unique algorithmic trading strategies in JSON format.
        Strict Output Format (Array of Objects):
        [{"name": "...", "description": "...", "strategy_type": "...", "tags": [], "params": {}}]
        Return ONLY raw JSON. No markdown.
        """
        user_content = f"User Requirement: {user_prompt}" if user_prompt else "Generate 3 diverse strategies."
        
        response_text = await self._route_request(system_instruction, user_content, provider)
        return self._clean_and_parse_json(response_text)

    async def generate_strategy_code(self, user_prompt: str, provider: str = None) -> str:
        system_instruction = """
        You are an expert algorithmic trading developer using 'backtrader'. 
        Convert natural language ideas into a Python Backtrader Strategy.
        (Output ONLY raw Python code. No markdown.)
        """
        return await self._route_request(system_instruction, f"User Strategy Idea: {user_prompt}", provider)

    async def generate_visual_strategy(self, user_prompt: str, provider: str = None) -> dict:
        system_instruction = """
        You are an architect for a Visual Strategy Builder.
        Convert the idea into a JSON configuration of Nodes and Edges for a React Flow diagram.
        Output ONLY raw JSON.
        """
        response_text = await self._route_request(system_instruction, f"User Idea: {user_prompt}", provider)
        return self._clean_and_parse_json(response_text, default={"nodes": [], "edges": []})

    async def generate_market_narratives(self, headlines: str, provider: str = None) -> dict:
        system_instruction = """
        You are a crypto narrative hunter. Analyze the provided headlines and extract:
        1. 'word_cloud': Top 20 trending keywords/tokens (e.g., 'Solana', 'ETF', 'Hack') with a 'weight' (10-100) based on frequency/importance.
        2. 'narratives': Top 3 dominant market narratives explaining WHY these are trending (max 15 words each).
        
        Strict Output JSON Format:
        {
            "word_cloud": [{"text": "Bitcoin", "weight": 90}, {"text": "Regulation", "weight": 60}, ...],
            "narratives": [
                "AI tokens surging due to NVIDIA's record earnings report.",
                "Solana meme coins recovering after network congestion fix.",
                "Regulatory fears rising ahead of upcoming SEC decision."
            ]
        }
        Return ONLY raw JSON.
        """
        user_content = f"Analyze these headlines: {headlines}"
        response_text = await self._route_request(system_instruction, user_content, provider)
        return self._clean_and_parse_json(response_text, default={"word_cloud": [], "narratives": []})

    async def analyze_news_credibility(self, news_content: str, provider: str = None) -> dict:
        system_instruction = """
        You are an AI 'FUD Buster' and Fact Checker for Crypto News.
        Analyze the provided news content for credibility, logical fallacies, and 'FUD' (Fear, Uncertainty, Doubt).
        
        Strict Output JSON Format:
        {
            "score": 85, (0-100, where 100 is Highly Credible, 0 is Total FUD/Fake)
            "label": "Credible", ("Credible", "Potential FUD", "Clickbait", "Unverified")
            "reason": "The source cites official on-chain data and avoids emotional language." (Max 20 words)
        }
        Return ONLY raw JSON.
        """
        user_content = f"Analyze this news item: {news_content}"
        response_text = await self._route_request(system_instruction, user_content, provider)
        return self._clean_and_parse_json(response_text, default={"score": 50, "label": "Unknown", "reason": "Analysis failed."})

    async def generate_comprehensive_report(self, headlines: list, score: float, correlation: float, whale_data: dict, provider: str = None, language: str = "en") -> dict:
        lang_instruction = "Respond in English." if language == "en" else "Respond in Bengali (Bangla)."
        
        system_instruction = f"""
        You are a Chief Market Strategist for a crypto hedge fund.
        Generate a comprehensive 'Market Narrative Report' based on the provided data points.
        {lang_instruction}
        
        Analyze the following inputs:
        1. **Sentiment Score**: Float 0-100 (0=Extreme Fear, 100=Extreme Greed).
        2. **Recent Headlines**: List of news titles.
        3. **Correlation**: Float -1 to 1 (Price vs Sentiment Correlation).
        4. **Whale Activity**: Transaction stats (Net Buy/Sell).

        Strict Output JSON Format:
        {{
            "score_analysis": "Explanation of why the score is X based on market mood.",
            "news_summary": "A cohesive narrative summary weaving the headlines together.",
            "correlation_insight": "Insight on price-sentiment divergence/convergence.",
            "whale_insight": "Analysis of smart money flow based on whale data.",
            "executive_summary": "A master summary of the overall market condition (max 2 sentences)."
        }}
        Return ONLY raw JSON.
        """
        user_content = f"""
        Sentiment Score: {score}
        Correlation: {correlation}
        Whale Data: {json.dumps(whale_data)}
        Headlines: {json.dumps(headlines)}
        """
        response_text = await self._route_request(system_instruction, user_content, provider)
        default_response = {
            "score_analysis": "Data unavailable.",
            "news_summary": "Data unavailable.",
            "correlation_insight": "Data unavailable.",
            "whale_insight": "Data unavailable.",
            "executive_summary": "Analysis failed."
        }
        return self._clean_and_parse_json(response_text, default=default_response)

    def _get_nlp_model(self):
        """
        Singleton Lazy Loader for Spacy Model with Auto-Download & Custom Entity Ruler.
        """
        global _nlp_model
        if _nlp_model:
            return _nlp_model

        model_name = "en_core_web_sm"
        try:
            print(f"Generating NLP model: Loading {model_name}...")
            nlp = spacy.load(model_name)
        except OSError:
            print(f"⚠️ Model '{model_name}' not found. Downloading...")
            subprocess.check_call([sys.executable, "-m", "spacy", "download", model_name])
            nlp = spacy.load(model_name)

        # Add Custom Entity Ruler
        if "entity_ruler" not in nlp.pipe_names:
            ruler = nlp.add_pipe("entity_ruler", before="ner")
            patterns = [
                # COINS
                {"label": "COIN", "pattern": [{"LOWER": {"IN": ["bitcoin", "btc", "xbt", "sats"]}}]},
                {"label": "COIN", "pattern": [{"LOWER": {"IN": ["ethereum", "eth", "ether"]}}]},
                {"label": "COIN", "pattern": [{"LOWER": {"IN": ["solana", "sol"]}}]},
                {"label": "COIN", "pattern": [{"LOWER": {"IN": ["ripple", "xrp"]}}]},
                {"label": "COIN", "pattern": [{"LOWER": {"IN": ["cardano", "ada"]}}]},
                {"label": "COIN", "pattern": [{"LOWER": {"IN": ["dogecoin", "doge"]}}]},
                {"label": "COIN", "pattern": [{"LOWER": {"IN": ["bnb", "binance coin"]}}]},
                
                # ORGS
                {"label": "ORG", "pattern": [{"LOWER": {"IN": ["binance", "cz"]}}]},
                {"label": "ORG", "pattern": [{"LOWER": {"IN": ["coinbase", "brian armstrong"]}}]},
                {"label": "ORG", "pattern": [{"LOWER": {"IN": ["sec", "gary gensler"]}}]},
                {"label": "ORG", "pattern": [{"LOWER": {"IN": ["ftx", "sbf", "alameda"]}}]},
                {"label": "ORG", "pattern": [{"LOWER": {"IN": ["blackrock", "larry fink"]}}]},
                {"label": "ORG", "pattern": [{"LOWER": {"IN": ["microstrategy", "michael saylor"]}}]},

                # EVENTS
                {"label": "EVENT", "pattern": [{"LOWER": {"IN": ["etf", "etfs"]}}]},
                {"label": "EVENT", "pattern": [{"LOWER": {"IN": ["hack", "hacked", "exploit", "exploited"]}}]},
                {"label": "EVENT", "pattern": [{"LOWER": {"IN": ["halving", "halven"]}}]},
                {"label": "EVENT", "pattern": [{"LOWER": {"IN": ["listing", "listed", "delisting", "delisted"]}}]},
                {"label": "EVENT", "pattern": [{"LOWER": {"IN": ["cpi", "inflation", "fomc", "fed rate"]}}]},
                {"label": "EVENT", "pattern": [{"LOWER": {"IN": ["bull run", "bear market", "ath", "all time high"]}}]}
            ]
            ruler.add_patterns(patterns)
        
        _nlp_model = nlp
        return _nlp_model

    def extract_crypto_entities(self, text: str) -> dict:
        """
        Extracts Crypto Coins, Orgs, and Events from text using Custom Spacy NER.
        """
        nlp = self._get_nlp_model()
        doc = nlp(text)
        
        entities = {
            "coins": [],
            "orgs": [],
            "events": []
        }
        
        # Helper to deduplicate while preserving order
        def add_unique(category, value):
            if value not in entities[category]:
                entities[category].append(value)

        for ent in doc.ents:
            if ent.label_ == "COIN":
                add_unique("coins", ent.text)
            elif ent.label_ == "ORG":
                add_unique("orgs", ent.text)
            elif ent.label_ == "EVENT":
                add_unique("events", ent.text)
            # We can also capture standard ORG/PERSON if needed, but keeping it strict for now as per constraints
            elif ent.label_ == "ORG" and ent.text.lower() in ["sec", "fed"]: # Fallback if ruler misses but standard NER catches
                 add_unique("orgs", ent.text)

        return entities

    # --- Internal Routing & API Calls ---

    async def _call_groq_with_rotation(self, system_prompt: str, user_content: str) -> str | None:
        """
        Try healthy Groq keys in order, muting invalid (401/403 -> 6h) or rate-limited (429 -> 90s)
        keys across workers via Redis + memory, and emitting at most one concise log message.
        Returns generated text on success, or None if all Groq keys are unavailable.
        """
        if not groq_keys:
            if _should_log_provider_exhausted("groq", ["missing"], AUTH_COOLDOWN_SEC):
                logger.warning("[AIService] No valid Groq API keys configured — using fallback.")
            return None

        muted_summaries: list[str] = []
        candidates: list[tuple[int, str]] = []
        for idx, k in enumerate(groq_keys):
            muted_reason = _get_key_cooldown_reason("groq", k)
            if muted_reason:
                muted_summaries.append(f"key #{idx + 1}: {muted_reason}")
            else:
                candidates.append((idx, k))

        if not candidates:
            logger.debug(
                f"[AIService] Skipping Groq call — all {len(groq_keys)} key(s) in cooldown "
                f"({', '.join(muted_summaries)})."
            )
            return None

        newly_muted: list[tuple[int, str, int]] = []
        transient_failures: list[str] = []

        for idx, k in candidates:
            res_temp = await self._call_openai_compatible(
                k,
                "https://api.groq.com/openai/v1",
                "llama-3.3-70b-versatile",
                system_prompt,
                user_content,
                max_retries=1,
            )
            if res_temp and (res_temp.startswith("API Error ") or res_temp.startswith("Connection Error:")):
                status_code, short_reason = _extract_concise_api_reason(res_temp)
                if status_code in (401, 403):
                    _set_key_cooldown("groq", k, AUTH_COOLDOWN_SEC, short_reason)
                    newly_muted.append((idx + 1, short_reason, AUTH_COOLDOWN_SEC))
                elif status_code == 429:
                    _set_key_cooldown("groq", k, RATE_LIMIT_COOLDOWN_SEC, short_reason)
                    newly_muted.append((idx + 1, short_reason, RATE_LIMIT_COOLDOWN_SEC))
                else:
                    transient_failures.append(f"key #{idx + 1}: {short_reason}")
                continue

            if newly_muted:
                muted_desc = ", ".join(
                    f"key #{k_num} muted {_format_duration(ttl)} ({rsn})"
                    for k_num, rsn, ttl in newly_muted
                )
                logger.info(f"[AIService] Groq {muted_desc}; request succeeded via key #{idx + 1}.")
            return res_temp

        all_reasons = (
            muted_summaries
            + [f"key #{k_num}: {rsn}" for k_num, rsn, _ in newly_muted]
            + transient_failures
        )
        all_auth_failed = bool(newly_muted) and not transient_failures and all(
            "401" in rsn or "403" in rsn for _, rsn, _ in newly_muted
        )
        log_window = AUTH_COOLDOWN_SEC if all_auth_failed else 300

        if _should_log_provider_exhausted("groq", groq_keys, log_window):
            mute_label = f"keys muted for {_format_duration(log_window)}" if newly_muted else "retrying after cooldown"
            logger.warning(
                f"[AIService] All {len(groq_keys)} Groq key(s) unavailable "
                f"({', '.join(all_reasons)}) — {mute_label}, using fallback."
            )
        return None

    async def _route_request(self, system_prompt: str, user_content: str, provider: str = None) -> str:
        """
        Routes the request to the appropriate LLM provider with smart key circuit-breaking and fallback.
        """
        active_provider = self._get_provider(provider)
        full_prompt = f"{system_prompt}\n\n{user_content}"

        try:
            async with self._concurrent_limit:
                if active_provider == "gemini":
                    return await self._call_gemini(full_prompt)
                
                elif active_provider == "openai":
                    okey = getattr(settings, "OPENAI_API_KEY", None)
                    if not _is_usable_api_key(okey) or _get_key_cooldown_reason("openai", okey):
                        return self._generate_fallback_summary(user_content)
                    res = await self._call_openai_compatible(
                        okey, 
                        settings.OPENAI_BASE_URL, 
                        "gpt-4o", 
                        system_prompt, 
                        user_content
                    )
                    if res.startswith("API Error "):
                        sc, rsn = _extract_concise_api_reason(res)
                        if sc in (401, 403):
                            _set_key_cooldown("openai", okey, AUTH_COOLDOWN_SEC, rsn)
                            logger.warning(f"[AIService] OpenAI key unavailable ({rsn}) — muted for 6h, using fallback.")
                        return self._generate_fallback_summary(user_content)
                    return res
                
                elif active_provider == "deepseek":
                    dkey = getattr(settings, "DEEPSEEK_API_KEY", None)
                    if not _is_usable_api_key(dkey) or _get_key_cooldown_reason("deepseek", dkey):
                        return self._generate_fallback_summary(user_content)
                    res = await self._call_openai_compatible(
                        dkey, 
                        settings.DEEPSEEK_BASE_URL, 
                        "deepseek-chat", 
                        system_prompt, 
                        user_content
                    )
                    if res.startswith("API Error "):
                        sc, rsn = _extract_concise_api_reason(res)
                        if sc in (401, 403):
                            _set_key_cooldown("deepseek", dkey, AUTH_COOLDOWN_SEC, rsn)
                            logger.warning(f"[AIService] DeepSeek key unavailable ({rsn}) — muted for 6h, using fallback.")
                        return self._generate_fallback_summary(user_content)
                    return res

                elif active_provider == "groq":
                    groq_res = await self._call_groq_with_rotation(system_prompt, user_content)
                    if groq_res is not None:
                        return groq_res
                    if gemini_clients:
                        return await self._call_gemini(full_prompt)
                    return self._generate_fallback_summary(user_content)
            
                else:
                    return f"❌ Error: Unknown Provider '{active_provider}'"

        except Exception as e:
            logger.warning(f"[AIService] {active_provider} call unavailable ({type(e).__name__}) — trying fallback.")
            if active_provider == "gemini" and groq_keys:
                groq_fb = await self._call_groq_with_rotation(system_prompt, user_content)
                if groq_fb is not None:
                    return groq_fb
            
            # Final Fallback: Rule-based Summary
            return self._generate_fallback_summary(user_content)

    def _generate_fallback_summary(self, content: str) -> str:
        """
        Generates a basic summary when AI is unavailable.
        """
        if "bull" in content.lower() or "surge" in content.lower() or "high" in content.lower():
            sentiment = "Bullish"
        elif "bear" in content.lower() or "crash" in content.lower() or "low" in content.lower():
            sentiment = "Bearish"
        else:
            sentiment = "Mixed/Neutral"
            
        return f"Market Sentiment appears {sentiment} based on recent headlines. (AI Unavailable, using heuristics)"

    async def _call_gemini(self, full_prompt: str) -> str:
        if not gemini_clients:
            return "❌ Gemini API Key missing or client init failed."
        
        # Model cascade: try each model in order
        MODELS = [
            "gemini-2.5-flash",
            "gemini-2.0-flash",
            "gemini-2.0-flash-lite",
        ]
        MAX_RETRIES = 1  # retries per combo for per-minute limits
        
        import re as _re
        
        last_error = None
        # Outer loop: try each API key (client), inner loop: each model
        for client_idx, active_client in enumerate(gemini_clients):
            for model in MODELS:
                for attempt in range(MAX_RETRIES + 1):
                    try:
                        def _sync_gemini(c=active_client, m=model):
                            response = c.models.generate_content(
                                model=m,
                                contents=full_prompt
                            )
                            return response.text.strip()
                        
                        result = await asyncio.to_thread(_sync_gemini)
                        if client_idx > 0 or model != MODELS[0]:
                            logger.warning(f"✅ Gemini success: key={client_idx+1} model={model}")
                        return result
                        
                    except Exception as e:
                        err_str = str(e)
                        last_error = e
                        
                        if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
                            # Any quota error → skip to next model immediately (no point waiting)
                            logger.warning(f"⚠️ Quota error: key={client_idx+1} model={model} → trying next...")
                            break  # try next model with same or next key
                        else:
                            raise e  # Non-rate-limit error → fail fast
        
        # All clients and models exhausted
        raise last_error



    async def _call_openai_compatible(self, api_key: str, base_url: str, model: str, system_msg: str, user_msg: str, max_retries: int = 3) -> str:
        if not api_key:
            return "❌ API Key missing for selected provider."
        
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json"
        }
        payload = {
            "model": model,
            "messages": [
                {"role": "system", "content": system_msg},
                {"role": "user", "content": user_msg}
            ],
            "temperature": 0.7
        }
        
        import aiohttp
        import random
        
        for attempt in range(max_retries):
            try:
                # Using aiohttp for non-blocking async requests and better rate limit handling
                async with aiohttp.ClientSession() as session:
                    async with session.post(f"{base_url}/chat/completions", headers=headers, json=payload, timeout=aiohttp.ClientTimeout(total=45)) as response:
                        if response.status == 200:
                            data = await response.json()
                            return data['choices'][0]['message']['content'].strip()
                        elif response.status == 429:
                            error_text = await response.text()
                            if attempt == max_retries - 1:
                                return f"API Error 429: Rate Limit Exceeded. {error_text}"

                            # 429 Too Many Requests - Exponential Backoff with Jitter (only when retrying)
                            wait_time = (2 ** attempt) + random.uniform(0, 1)
                            retry_after = response.headers.get("Retry-After")
                            if retry_after and retry_after.replace('.','',1).isdigit():
                                wait_time = float(retry_after) + random.uniform(0.1, 1.0)
                            
                            logger.debug(f"[AIService] 429 rate limit on {base_url} (attempt {attempt+1}/{max_retries}), waiting {wait_time:.2f}s")
                            await asyncio.sleep(wait_time)
                            continue
                        else:
                            error_text = await response.text()
                            return f"API Error {response.status}: {error_text}"
            except asyncio.TimeoutError:
                if attempt == max_retries - 1:
                    return "Connection Error: Request timed out."
                await asyncio.sleep(1 + random.uniform(0, 1))
            except Exception as e:
                return f"Connection Error: {str(e)}"
                
        return "Connection Error: Max retries exceeded."

    async def generate_strategy_config(self, prompt: str) -> dict:
        """
        Generates a structured trading strategy configuration from a natural language prompt.
        Currently uses MOCK logic for demonstration.
        """
        prompt_lower = prompt.lower()
        
        # --- Mock Logic ---
        if "risky" in prompt_lower or "aggressive" in prompt_lower:
            return {
                "strategy_name": "Aggressive Alpha Hunter",
                "description": "High leverage, tight stop-loss strategy for volatile markets.",
                "leverage": 50,
                "stop_loss": 2.0,
                "take_profit": 10.0,
                "timeframe": "5m",
                "amount_per_trade": 100.0
            }
        elif "safe" in prompt_lower or "conservative" in prompt_lower:
             return {
                "strategy_name": "Conservative Wealth Preserver",
                "description": "Low leverage, swing trading strategy focusing on capital preservation.",
                "leverage": 3,
                "stop_loss": 5.0,
                "take_profit": 8.0,
                "timeframe": "4h",
                "amount_per_trade": 500.0
            }
        else:
             return {
                "strategy_name": "Balanced Trend Follower",
                "description": "Medium leverage strategy following major market trends.",
                "leverage": 10,
                "stop_loss": 3.0,
                "take_profit": 6.0,
                "timeframe": "1h",
                "amount_per_trade": 250.0
            }

        # --- Real Logic (Scaffold) ---
        # system_instruction = """
        # You are a quantitative trading expert. Convert the user's request into a JSON object with fields: 
        # `strategy_name`, `description`, `leverage` (1-125), `stop_loss` (%), `take_profit` (%), `timeframe` (e.g., '15m'), and `amount_per_trade`.
        # Ensure strict JSON output.
        # """
        # response_text = await self._route_request(system_instruction, f"User Request: {prompt}")
        # return self._clean_and_parse_json(response_text)

    def _clean_and_parse_json(self, text: str, default=None):
        if default is None: default = []
        if not text or not isinstance(text, str):
            return default
        stripped = text.strip()
        # Skip noisy JSON parse warnings when AI is muted/unavailable and returned a fallback sentinel
        if stripped.startswith(("❌", "API Error ", "Connection Error:")) or "(AI Unavailable, using heuristics)" in stripped:
            return default
        try:
            import re
            # Extract anything between the first { and last } or first [ and last ]
            match = re.search(r'(\{.*\}|\[.*\])', text, re.DOTALL)
            if match:
                clean_text = match.group(1)
            else:
                clean_text = text.replace("```json", "").replace("```", "").strip()
            
            # strict=False allows literal control characters (like newlines) in strings
            return json.loads(clean_text, strict=False)
        except json.JSONDecodeError as e:
            # Strip newlines from the snippet to ensure the log stays on a single line.
            # This is critical so the log_monitor_service's IGNORE_PATTERNS can match the entire string
            # via the 'AI JSON Parse issue' prefix.
            safe_snippet = text[:100].replace('\n', ' ').replace('\r', ' ')
            # Use logger.warning and avoid "Error:" prefix to prevent triggering the orange system alert.
            logger.warning(f"AI JSON Parse issue: {safe_snippet}... Details: {e}")
            return default

# ✅ Create Global Instance
ai_service = AIService()

# ✅ Module-Level Wrapper Functions (Backwards Compatibility for strategies.py)
# strategies.py ফাইলটি মডিউল ফাংশন এক্সপেক্ট করে, তাই আমরা ক্লাসের মেথডগুলোকে র‍্যাপ করে দিচ্ছি।

async def generate_ai_strategy_templates(user_prompt: str = None):
    return await ai_service.generate_ai_strategy_templates(user_prompt)

async def generate_strategy_code(user_prompt: str):
    return await ai_service.generate_strategy_code(user_prompt)

async def generate_visual_strategy(user_prompt: str):
    return await ai_service.generate_visual_strategy(user_prompt)

async def generate_market_sentiment_summary(headlines: str, asset: str):
    return await ai_service.generate_market_sentiment_summary(headlines, asset)

async def generate_macro_overview(macro_data: str):
    return await ai_service.generate_macro_overview(macro_data)

async def generate_market_narratives(headlines: str):
    return await ai_service.generate_market_narratives(headlines)

async def analyze_news_credibility(news_content: str):
    return await ai_service.analyze_news_credibility(news_content)

async def generate_strategy_config(prompt: str):
    return await ai_service.generate_strategy_config(prompt)

def extract_crypto_entities(text: str) -> dict:
    return ai_service.extract_crypto_entities(text)

async def generate_comprehensive_report(headlines: list, score: float, correlation: float, whale_data: dict):
    return await ai_service.generate_comprehensive_report(headlines, score, correlation, whale_data)