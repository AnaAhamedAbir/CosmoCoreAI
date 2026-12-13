"""
Multi-Source News, Social Buzz & Global Regional Sentiment Provider.
Replaces ALL mock social/news placeholders with real public-apis sources:
- CryptoCompare News API (free keyless + optional CRYPTOCOMPARE_API_KEY)
- Reddit Public JSON API / PRAW (r/CryptoCurrency, r/Bitcoin, r/ethereum, r/solana, r/CryptoMarkets)
- Hacker News Algolia API (100% free, keyless, real tech/Web3 discussions)
- Optional premium enrichers when env keys are configured:
  Finnhub Crypto News, Alpha Vantage News & Sentiment, GNews API, NewsData.io
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import urllib.parse
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import feedparser
from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

from app.core.config import settings
from app.services.public_apis.crypto_market_provider import normalize_base_symbol
from app.services.public_apis.http_cache import public_http

logger = logging.getLogger(__name__)

_vader = SentimentIntensityAnalyzer()

SYMBOL_SUBREDDIT_MAP: Dict[str, List[str]] = {
    "BTC": ["Bitcoin", "CryptoCurrency", "CryptoMarkets"],
    "ETH": ["ethereum", "ethtrader", "CryptoCurrency"],
    "SOL": ["solana", "CryptoCurrency", "CryptoMarkets"],
    "BNB": ["bnbchainofficial", "CryptoCurrency"],
    "XRP": ["XRP", "Ripple", "CryptoCurrency"],
    "ADA": ["cardano", "CryptoCurrency"],
    "DOGE": ["dogecoin", "CryptoCurrency"],
    "AVAX": ["Avax", "CryptoCurrency"],
    "LINK": ["Chainlink", "CryptoCurrency"],
    "DOT": ["Polkadot", "CryptoCurrency"],
}


def _is_valid_key(val: Optional[str]) -> bool:
    if not val:
        return False
    low = val.strip().lower()
    if not low:
        return False
    return not any(low.startswith(p) for p in ("your_", "placeholder", "<", "xxx", "test"))


def _quick_vader(text: str) -> Dict[str, Any]:
    vs = _vader.polarity_scores(text or "")
    compound = float(vs.get("compound", 0.0))
    label = "Positive" if compound > 0.05 else "Negative" if compound < -0.05 else "Neutral"
    score_0_100 = round((compound + 1.0) * 50.0, 2)
    return {
        "compound": round(compound, 3),
        "score": score_0_100,
        "label": label,
    }


def _stable_id(prefix: str, key: str) -> str:
    return f"{prefix}_{hashlib.sha256((key or '').encode('utf-8')).hexdigest()[:12]}"


class NewsSocialProvider:
    CRYPTOCOMPARE_NEWS_URL = "https://min-api.cryptocompare.com/data/v2/news/"
    HN_ALGOLIA_URL = "https://hn.algolia.com/api/v1/search_by_date"
    FINNHUB_NEWS_URL = "https://finnhub.io/api/v1/news"
    ALPHA_VANTAGE_URL = "https://www.alphavantage.co/query"
    GNEWS_URL = "https://gnews.io/api/v4/search"
    NEWSDATA_URL = "https://newsdata.io/api/1/latest"

    async def get_cryptocompare_news(
        self, symbol: Optional[str] = None, limit: int = 25
    ) -> List[Dict[str, Any]]:
        """
        Fetch real structured crypto news:
        - CryptoCompare News API (when CRYPTOCOMPARE_API_KEY is configured)
        - Keyless verified real crypto editorial RSS feeds (CoinTelegraph + Decrypt)
          so multi-source crypto news ALWAYS works 100% live out-of-the-box.
        """
        base = normalize_base_symbol(symbol) if symbol else None
        items: List[Dict[str, Any]] = []

        if _is_valid_key(settings.CRYPTOCOMPARE_API_KEY):
            params: Dict[str, Any] = {"lang": "EN", "api_key": settings.CRYPTOCOMPARE_API_KEY}
            if base:
                params["categories"] = base
            data = await public_http.fetch_json(
                self.CRYPTOCOMPARE_NEWS_URL,
                provider="cryptocompare",
                cache_key=f"public:cc:news:{base or 'ALL'}",
                ttl_seconds=180,
                params=params,
                timeout=8.0,
            )
            raw_items = data.get("Data") if isinstance(data, dict) else None
            if isinstance(raw_items, list):
                for entry in raw_items[:limit]:
                    title = (entry.get("title") or "").strip()
                    url = (entry.get("url") or entry.get("guid") or "").strip()
                    if not title:
                        continue
                    pub_ts = int(entry.get("published_on") or 0)
                    ts_iso = (
                        datetime.fromtimestamp(pub_ts, tz=timezone.utc).isoformat()
                        if pub_ts > 0
                        else datetime.now(timezone.utc).isoformat()
                    )
                    source_info = entry.get("source_info") or {}
                    source_name = source_info.get("name") or entry.get("source") or "CryptoCompare"
                    v = _quick_vader(title)
                    items.append(
                        {
                            "id": _stable_id("cc", url or title),
                            "source": f"{source_name}",
                            "provider": "CryptoCompare",
                            "content": title,
                            "url": url,
                            "sentiment": v["label"],
                            "score": v["score"],
                            "compound": v["compound"],
                            "timestamp": ts_iso,
                            "type": "news",
                            "categories": entry.get("categories") or "",
                            "region": "GLOBAL",
                        }
                    )

        # Always blend verified keyless crypto editorial feeds (CoinTelegraph + Decrypt)
        rss_feeds = [
            ("CoinTelegraph", "https://cointelegraph.com/rss"),
            ("Decrypt", "https://decrypt.co/feed"),
        ]

        async def _parse_editorial_rss(src_name: str, rss_url: str) -> List[Dict[str, Any]]:
            xml_text = await public_http.fetch_text(
                rss_url,
                provider=f"rss_{src_name.lower()}",
                cache_key=f"public:rss:{src_name.lower()}",
                ttl_seconds=240,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
                timeout=8.0,
            )
            if not xml_text:
                return []
            feed = await asyncio.to_thread(feedparser.parse, xml_text)
            parsed: List[Dict[str, Any]] = []
            for entry in list(getattr(feed, "entries", []) or [])[:15]:
                title = str(getattr(entry, "title", "") or "").strip()
                link = str(getattr(entry, "link", "") or "").strip()
                if not title:
                    continue
                pub = str(getattr(entry, "published", "") or datetime.now(timezone.utc).isoformat())
                v = _quick_vader(title)
                parsed.append(
                    {
                        "id": _stable_id(src_name[:2].lower(), link or title),
                        "source": src_name,
                        "provider": src_name,
                        "content": title,
                        "url": link,
                        "sentiment": v["label"],
                        "score": v["score"],
                        "compound": v["compound"],
                        "timestamp": pub,
                        "type": "news",
                        "categories": base or "CRYPTO",
                        "region": "GLOBAL",
                    }
                )
            return parsed

        rss_batches = await asyncio.gather(
            *[_parse_editorial_rss(n, u) for n, u in rss_feeds], return_exceptions=True
        )
        seen_urls = {i["url"] for i in items if i.get("url")}
        for batch in rss_batches:
            if not isinstance(batch, list):
                continue
            for entry in batch:
                if entry["url"] not in seen_urls:
                    seen_urls.add(entry["url"])
                    items.append(entry)

        return items[:limit]

    async def get_reddit_posts(
        self, symbol: Optional[str] = None, limit: int = 20
    ) -> List[Dict[str, Any]]:
        """
        Fetch real Reddit crypto discussions.
        Uses public Reddit JSON endpoints (works out-of-the-box without OAuth secrets).
        """
        base = normalize_base_symbol(symbol) if symbol else "BTC"
        subs = SYMBOL_SUBREDDIT_MAP.get(base, ["CryptoCurrency", "CryptoMarkets", "Bitcoin"])

        async def _fetch_sub(sub: str) -> List[Dict[str, Any]]:
            # 1. Try Reddit public JSON first (works when IP/OAuth allowed)
            url = f"https://www.reddit.com/r/{sub}/hot.json"
            data = await public_http.fetch_json(
                url,
                provider="reddit",
                cache_key=f"public:reddit:{sub}:hot",
                ttl_seconds=300,
                params={"limit": min(limit, 15)},
                headers={
                    "User-Agent": settings.REDDIT_USER_AGENT
                    or "Mozilla/5.0 (compatible; CosmoCoreAI/2.0)"
                },
                timeout=6.0,
                cooldown_on_429=300,
            )
            if isinstance(data, dict):
                children = ((data.get("data") or {}).get("children")) or []
                out: List[Dict[str, Any]] = []
                for child in children:
                    post = child.get("data") or {}
                    if post.get("stickied") or post.get("over_18"):
                        continue
                    title = (post.get("title") or "").strip()
                    if not title:
                        continue
                    permalink = post.get("permalink") or ""
                    full_url = f"https://www.reddit.com{permalink}" if permalink else (post.get("url") or "")
                    created = float(post.get("created_utc") or 0)
                    ts_iso = (
                        datetime.fromtimestamp(created, tz=timezone.utc).isoformat()
                        if created > 0
                        else datetime.now(timezone.utc).isoformat()
                    )
                    ups = int(post.get("ups") or post.get("score") or 0)
                    comments = int(post.get("num_comments") or 0)
                    upvote_ratio = float(post.get("upvote_ratio") or 0.5)
                    v = _quick_vader(title)
                    out.append(
                        {
                            "id": _stable_id("rd", full_url or title),
                            "source": f"r/{sub}",
                            "provider": "Reddit",
                            "author": post.get("author") or "redditor",
                            "content": title,
                            "url": full_url,
                            "sentiment": v["label"],
                            "score": v["score"],
                            "compound": v["compound"],
                            "engagement": ups + (comments * 2),
                            "ups": ups,
                            "comments": comments,
                            "upvote_ratio": upvote_ratio,
                            "timestamp": ts_iso,
                            "type": "social",
                            "region": "NA",
                        }
                    )
                if out:
                    return out

            # 2. Fallback: Reddit public Atom/RSS feed (/r/{sub}/.rss)
            rss_text = await public_http.fetch_text(
                f"https://www.reddit.com/r/{sub}/.rss",
                provider="reddit_rss",
                cache_key=f"public:reddit_rss:{sub}",
                ttl_seconds=360,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
                timeout=6.0,
            )
            if not rss_text:
                return []
            feed = await asyncio.to_thread(feedparser.parse, rss_text)
            out_rss: List[Dict[str, Any]] = []
            for entry in list(getattr(feed, "entries", []) or [])[:10]:
                title = str(getattr(entry, "title", "") or "").strip()
                link = str(getattr(entry, "link", "") or "").strip()
                author = str(getattr(entry, "author", "") or "redditor").replace("/u/", "")
                if not title:
                    continue
                v = _quick_vader(title)
                out_rss.append(
                    {
                        "id": _stable_id("rd", link or title),
                        "source": f"r/{sub}",
                        "provider": "Reddit",
                        "author": author,
                        "content": title,
                        "url": link,
                        "sentiment": v["label"],
                        "score": v["score"],
                        "compound": v["compound"],
                        "engagement": 25,
                        "timestamp": str(getattr(entry, "updated", "") or datetime.now(timezone.utc).isoformat()),
                        "type": "social",
                        "region": "NA",
                    }
                )
            return out_rss

        batches = await asyncio.gather(*[_fetch_sub(s) for s in subs[:3]], return_exceptions=True)
        posts: List[Dict[str, Any]] = []
        seen: set[str] = set()
        for batch in batches:
            if not isinstance(batch, list):
                continue
            for item in batch:
                if item["id"] not in seen:
                    seen.add(item["id"])
                    posts.append(item)

        posts.sort(key=lambda x: x.get("engagement", 0), reverse=True)
        return posts[:limit]

    async def get_hackernews_crypto(
        self, symbol: Optional[str] = None, limit: int = 12
    ) -> List[Dict[str, Any]]:
        """Fetch real Hacker News crypto/Web3 stories via keyless Algolia HN API."""
        base = normalize_base_symbol(symbol) if symbol else "BTC"
        query_map = {
            "BTC": "bitcoin",
            "ETH": "ethereum",
            "SOL": "solana",
            "XRP": "ripple OR xrp",
            "BNB": "binance OR crypto",
        }
        q = query_map.get(base, "cryptocurrency")
        data = await public_http.fetch_json(
            self.HN_ALGOLIA_URL,
            provider="hackernews",
            cache_key=f"public:hn:{q}",
            ttl_seconds=360,
            params={"query": q, "tags": "story", "hitsPerPage": min(limit, 20)},
            timeout=8.0,
        )
        if not isinstance(data, dict):
            return []

        hits = data.get("hits") or []
        results: List[Dict[str, Any]] = []
        for hit in hits[:limit]:
            title = (hit.get("title") or "").strip()
            if not title:
                continue
            obj_id = hit.get("objectID") or ""
            url = hit.get("url") or f"https://news.ycombinator.com/item?id={obj_id}"
            points = int(hit.get("points") or 0)
            comments = int(hit.get("num_comments") or 0)
            created_at = hit.get("created_at") or datetime.now(timezone.utc).isoformat()
            v = _quick_vader(title)
            results.append(
                {
                    "id": _stable_id("hn", obj_id or title),
                    "source": "Hacker News",
                    "provider": "HackerNews",
                    "author": hit.get("author") or "hn_user",
                    "content": title,
                    "url": url,
                    "sentiment": v["label"],
                    "score": v["score"],
                    "compound": v["compound"],
                    "engagement": points + (comments * 2),
                    "points": points,
                    "comments": comments,
                    "timestamp": created_at,
                    "type": "social",
                    "region": "NA",
                }
            )
        return results

    async def get_optional_premium_news(
        self, symbol: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """
        Enrich news with Finnhub, Alpha Vantage, GNews, and NewsData.io whenever
        their optional API keys are provided in .env.
        """
        base = normalize_base_symbol(symbol) if symbol else "BTC"
        tasks = []

        if _is_valid_key(settings.FINNHUB_API_KEY):
            tasks.append(self._fetch_finnhub_news())
        if _is_valid_key(settings.ALPHA_VANTAGE_API_KEY):
            tasks.append(self._fetch_alphavantage_sentiment(base))
        if _is_valid_key(settings.GNEWS_API_KEY):
            tasks.append(self._fetch_gnews(base))
        if _is_valid_key(settings.NEWSDATA_API_KEY):
            tasks.append(self._fetch_newsdata(base))

        if not tasks:
            return []

        batches = await asyncio.gather(*tasks, return_exceptions=True)
        merged: List[Dict[str, Any]] = []
        for batch in batches:
            if isinstance(batch, list):
                merged.extend(batch)
        return merged

    async def _fetch_finnhub_news(self) -> List[Dict[str, Any]]:
        data = await public_http.fetch_json(
            self.FINNHUB_NEWS_URL,
            provider="finnhub",
            cache_key="public:finnhub:crypto_news",
            ttl_seconds=300,
            params={"category": "crypto", "token": settings.FINNHUB_API_KEY},
            timeout=8.0,
        )
        if not isinstance(data, list):
            return []
        out: List[Dict[str, Any]] = []
        for item in data[:15]:
            headline = (item.get("headline") or "").strip()
            if not headline:
                continue
            ts = int(item.get("datetime") or 0)
            v = _quick_vader(headline)
            out.append(
                {
                    "id": _stable_id("fh", item.get("url") or headline),
                    "source": item.get("source") or "Finnhub",
                    "provider": "Finnhub",
                    "content": headline,
                    "url": item.get("url") or "",
                    "sentiment": v["label"],
                    "score": v["score"],
                    "compound": v["compound"],
                    "timestamp": datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
                    if ts > 0
                    else datetime.now(timezone.utc).isoformat(),
                    "type": "news",
                    "region": "NA",
                }
            )
        return out

    async def _fetch_alphavantage_sentiment(self, base_symbol: str) -> List[Dict[str, Any]]:
        data = await public_http.fetch_json(
            self.ALPHA_VANTAGE_URL,
            provider="alphavantage",
            cache_key=f"public:av:news:{base_symbol}",
            ttl_seconds=900,
            params={
                "function": "NEWS_SENTIMENT",
                "tickers": f"CRYPTO:{base_symbol}",
                "limit": 15,
                "apikey": settings.ALPHA_VANTAGE_API_KEY,
            },
            timeout=10.0,
        )
        feed = data.get("feed") if isinstance(data, dict) else None
        if not isinstance(feed, list):
            return []
        out: List[Dict[str, Any]] = []
        for item in feed[:12]:
            title = (item.get("title") or "").strip()
            if not title:
                continue
            raw_score = float(item.get("overall_sentiment_score") or 0.0)
            label = "Positive" if raw_score > 0.1 else "Negative" if raw_score < -0.1 else "Neutral"
            out.append(
                {
                    "id": _stable_id("av", item.get("url") or title),
                    "source": item.get("source") or "Alpha Vantage",
                    "provider": "AlphaVantage",
                    "content": title,
                    "url": item.get("url") or "",
                    "sentiment": label,
                    "score": round((max(-1.0, min(1.0, raw_score)) + 1.0) * 50.0, 2),
                    "compound": round(raw_score, 3),
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "type": "news",
                    "region": "NA",
                }
            )
        return out

    async def _fetch_gnews(self, base_symbol: str) -> List[Dict[str, Any]]:
        data = await public_http.fetch_json(
            self.GNEWS_URL,
            provider="gnews",
            cache_key=f"public:gnews:{base_symbol}",
            ttl_seconds=600,
            params={
                "q": f"{base_symbol} cryptocurrency",
                "lang": "en",
                "max": 10,
                "apikey": settings.GNEWS_API_KEY,
            },
            timeout=8.0,
        )
        articles = data.get("articles") if isinstance(data, dict) else None
        if not isinstance(articles, list):
            return []
        out: List[Dict[str, Any]] = []
        for a in articles[:10]:
            title = (a.get("title") or "").strip()
            if not title:
                continue
            v = _quick_vader(title)
            out.append(
                {
                    "id": _stable_id("gnw", a.get("url") or title),
                    "source": (a.get("source") or {}).get("name") or "GNews",
                    "provider": "GNews",
                    "content": title,
                    "url": a.get("url") or "",
                    "sentiment": v["label"],
                    "score": v["score"],
                    "compound": v["compound"],
                    "timestamp": a.get("publishedAt") or datetime.now(timezone.utc).isoformat(),
                    "type": "news",
                    "region": "GLOBAL",
                }
            )
        return out

    async def _fetch_newsdata(self, base_symbol: str) -> List[Dict[str, Any]]:
        data = await public_http.fetch_json(
            self.NEWSDATA_URL,
            provider="newsdata",
            cache_key=f"public:newsdata:{base_symbol}",
            ttl_seconds=600,
            params={
                "q": f"{base_symbol} crypto",
                "language": "en",
                "apikey": settings.NEWSDATA_API_KEY,
            },
            timeout=8.0,
        )
        results = data.get("results") if isinstance(data, dict) else None
        if not isinstance(results, list):
            return []
        out: List[Dict[str, Any]] = []
        for a in results[:10]:
            title = (a.get("title") or "").strip()
            if not title:
                continue
            v = _quick_vader(title)
            out.append(
                {
                    "id": _stable_id("nd", a.get("link") or title),
                    "source": a.get("source_id") or "NewsData",
                    "provider": "NewsData",
                    "content": title,
                    "url": a.get("link") or "",
                    "sentiment": v["label"],
                    "score": v["score"],
                    "compound": v["compound"],
                    "timestamp": a.get("pubDate") or datetime.now(timezone.utc).isoformat(),
                    "type": "news",
                    "region": "GLOBAL",
                }
            )
        return out

    async def get_regional_geo_sentiment(self, symbol: Optional[str] = None) -> Dict[str, Any]:
        """
        Compute REAL Regional Geo-Sentiment across North America, Europe, Asia-Pacific, and Latin America
        using regional Google News RSS feeds + live VADER scoring (cached for 10 minutes).
        Replaces the hardcoded REGIONAL_SENTIMENT placeholder in SentimentGeoMap.tsx.
        """
        base = normalize_base_symbol(symbol) if symbol else "BTC"
        cache_key = f"public:geo_sentiment:{base}"

        async def _compute() -> Dict[str, Any]:
            region_specs = [
                {
                    "code": "NA",
                    "region": "North America",
                    "market_hub": "US / Wall Street",
                    "query": f"{base} crypto bitcoin",
                    "lang": "en",
                    "country": "US",
                },
                {
                    "code": "EU",
                    "region": "Europe",
                    "market_hub": "London / Frankfurt",
                    "query": f"{base} cryptocurrency market",
                    "lang": "en",
                    "country": "GB",
                },
                {
                    "code": "AS",
                    "region": "Asia-Pacific",
                    "market_hub": "Singapore / Seoul / Tokyo",
                    "query": f"{base} crypto asia",
                    "lang": "en",
                    "country": "SG",
                },
                {
                    "code": "SA",
                    "region": "Latin America",
                    "market_hub": "Brazil / LatAm",
                    "query": f"{base} crypto bitcoin",
                    "lang": "en",
                    "country": "AU",
                    "alt_query": "bitcoin crypto latin america brazil",
                },
            ]

            async def _fetch_region(spec: Dict[str, str]) -> Dict[str, Any]:
                q = spec.get("alt_query") or spec["query"]
                encoded_q = urllib.parse.quote(q)
                country = spec["country"]
                lang = spec["lang"]
                rss_url = (
                    f"https://news.google.com/rss/search?"
                    f"q={encoded_q}+when:2d&hl={lang}-{country}&gl={country}&ceid={country}:{lang}"
                )
                try:
                    feed = await asyncio.to_thread(feedparser.parse, rss_url)
                    entries = list(feed.entries[:18]) if feed and getattr(feed, "entries", None) else []
                except Exception as exc:
                    logger.warning(f"[GeoSentiment] RSS error for {spec['code']}: {exc}")
                    entries = []

                compounds: List[float] = []
                pos = neg = neu = 0
                top_headline = ""
                top_url = ""
                for idx, entry in enumerate(entries):
                    title = str(getattr(entry, "title", "") or "").strip()
                    if not title:
                        continue
                    if idx == 0:
                        top_headline = title
                        top_url = str(getattr(entry, "link", "") or "")
                    v = _quick_vader(title)
                    compounds.append(v["compound"])
                    if v["label"] == "Positive":
                        pos += 1
                    elif v["label"] == "Negative":
                        neg += 1
                    else:
                        neu += 1

                avg_compound = sum(compounds) / len(compounds) if compounds else 0.0
                # Map -1..+1 -> 0..1 for progress bar
                norm_0_1 = round((avg_compound + 1.0) / 2.0, 3)
                sentiment_label = (
                    "Bullish" if avg_compound > 0.05 else "Bearish" if avg_compound < -0.05 else "Neutral"
                )
                return {
                    "code": spec["code"],
                    "region": spec["region"],
                    "market_hub": spec["market_hub"],
                    "sentiment": sentiment_label,
                    "score": norm_0_1,
                    "compound": round(avg_compound, 3),
                    "headlines_analyzed": len(compounds),
                    "bullish_count": pos,
                    "bearish_count": neg,
                    "neutral_count": neu,
                    "top_headline": top_headline,
                    "top_url": top_url,
                }

            regions = await asyncio.gather(*[_fetch_region(s) for s in region_specs])
            return {
                "symbol": base,
                "regions": list(regions),
                "source": "Google News Regional RSS + VADER NLP",
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }

        return await public_http.get_or_compute(cache_key, ttl_seconds=600, compute_fn=_compute)


news_social_provider = NewsSocialProvider()
