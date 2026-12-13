import httpx
import html
import requests
import asyncio
import feedparser
import time
from datetime import datetime, timedelta, timezone
from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer
import pandas as pd
import random
from deep_translator import GoogleTranslator
from app.services.translation_service import translation_service
from app.services.impact_service import impact_analysis_service
# from transformers import pipeline # Moved to inside get_pipeline to save memory on import
from app.core.config import settings
import logging
import urllib.parse
import hashlib
from app.core.redis import redis_manager

logger = logging.getLogger(__name__)

# Global Singleton for FinBERT
_sentiment_pipeline = None

def get_pipeline():
    """Singleton Accessor for FinBERT Pipeline (Lazy Loading)"""
    global _sentiment_pipeline
    if _sentiment_pipeline is None:
        if settings.ENABLE_FINBERT:
            try:
                # Suppress noisy 404 warnings from huggingface_hub checking for optional files
                logging.getLogger("transformers").setLevel(logging.ERROR)
                logging.getLogger("huggingface_hub").setLevel(logging.ERROR)

                print("🧠 Loading FinBERT model... (This may take a moment)")
                from transformers import pipeline
                _sentiment_pipeline = pipeline("sentiment-analysis", model="ProsusAI/finbert")
                print("✅ FinBERT model loaded and cached globally.")
            except Exception as e:
                print(f"⚠️ FinBERT Load Failed (Memory/Network): {e}. Falling back to VADER.")
                _sentiment_pipeline = False # Mark as failed so we don't retry forever
        else:
            _sentiment_pipeline = False
    return _sentiment_pipeline if _sentiment_pipeline else None

class NewsService:
    def __init__(self):
        # We are using RSS now, so GNews init is removed.
        self.vader = SentimentIntensityAnalyzer()
        # FinBERT is now accessed via get_pipeline() global singleton

    def _generate_news_hash(self, url: str) -> str:
        """Generate SHA256 hash for news URL to use as Redis key"""
        return hashlib.sha256(url.encode('utf-8')).hexdigest()

    async def _get_processed_news(self, news_hash: str):
        """Get processed news data from Redis if exists"""
        redis = redis_manager.get_redis()
        if not redis: return None
        try:
            data = await redis.get(f"news:processed:{news_hash}")
            if data:
                import json
                parsed = json.loads(data)
                if isinstance(parsed, dict):
                    return parsed
                # If it's valid JSON but not a dict (e.g. "1" from old version), return None to re-process
                return None
            return None
        except Exception:
            return None

    async def _mark_news_as_processed(self, news_hash: str, data: dict):
        """Mark news as processed for 24h and store data"""
        redis = redis_manager.get_redis()
        if not redis: return
        try:
            import json
            # TTL = 24 hours (86400 seconds)
            await redis.setex(f"news:processed:{news_hash}", 86400, json.dumps(data))
        except Exception as e:
            print(f"⚠️ Redis Write Failed: {e}")

    def _chunk_list(self, data, size):
        """Yield successive n-sized chunks from data."""
        for i in range(0, len(data), size):
            yield data[i:i + size]

    def analyze_batch(self, texts: list[str]) -> list[dict]:
        """
        Analyze a batch of texts using FinBERT pipeline.
        Returns a list of dicts: [{'label': '..', 'score': ..}, ...]
        """
        model = get_pipeline()
        results = []
        if not model:
            # Fallback to VADER for batch? VADER is fast enough to loop.
            # But let's return a consistent format.
            for text in texts:
                vs = self.vader.polarity_scores(str(text))
                # Map VADER to FinBERT format roughly
                compound = vs['compound']
                label = 'positive' if compound > 0.05 else 'negative' if compound < -0.05 else 'neutral'
                results.append({'label': label, 'score': abs(compound)})
            return results

        try:
            # pipeline call with list
            # Truncate texts to avoid token length issues (512 is standard BERT limit)
            truncated_texts = [str(t)[:512] for t in texts]
            results = model(truncated_texts)
            return results
        except Exception as e:
            print(f"⚠️ Batch Analysis Failed: {e}")
            # Fallback/Empty or retry individually?
            # Requirement: "catches it, logs the error, and tries to process the rest or skips"
            # Skipping the batch or returning nulls
            return [{'label': 'neutral', 'score': 0.0} for _ in texts]

    async def fetch_and_process_latest_news(self):
        """
        Orchestrator method to be called by Celery Task.
        Fetches news using the scraper logic and updates DB.
        """
        try:
            print("📰 Starting Market News Fetch Job...")
            from app.db.session import SessionLocal
            from app.services.news_scraper import NewsScraper
            from app.models.education import EducationResource
            
            db = SessionLocal()
            count = 0
            new_resources = []
            
            try:
                # Initialize Scraper
                scraper = NewsScraper()
                
                # Fetch News (Unified)
                news_items = await scraper.get_crypto_news()
                
                # 1. Filter duplicates and prepare for batching
                # Skip items with empty/missing URLs (they would violate the unique constraint)
                new_items_to_process = []
                seen_urls = set()
                for item in news_items:
                    item_url = item.get('url', '').strip()
                    if not item_url:  # Skip empty URLs - they can't be uniquely identified
                        continue
                        
                    if item_url in seen_urls:
                        continue
                        
                    existing = db.query(EducationResource).filter(EducationResource.link == item_url).first()
                    if not existing:
                        item['url'] = item_url  # Use stripped URL
                        new_items_to_process.append(item)
                        seen_urls.add(item_url)
                
                if not new_items_to_process:
                     logger.info("✅ Market News Fetch Completed. No new items.")
                     return 0

                # 2. Batch Sentiment Analysis
                # Collect titles
                titles = [item['title'] for item in new_items_to_process]
                
                # Process in chunks
                batch_size = 10
                all_sentiments = []
                
                for chunk_titles in self._chunk_list(titles, batch_size):
                    try:
                        # Offload heavy model inference to thread
                        batch_results = await asyncio.to_thread(self.analyze_batch, chunk_titles)
                        all_sentiments.extend(batch_results)
                    except Exception as e:
                        print(f"❌ Batch Chunk Failed: {e}")
                        # Append defaults to keep alignment
                        all_sentiments.extend([{'label': 'neutral', 'score': 0.0}] * len(chunk_titles))

                # 3. Map results back and Save (one-by-one to avoid entire batch failure on duplicate)
                total_sentiment_score = 0
                score = 0
                
                for i, item in enumerate(new_items_to_process):
                    # Safety check for index
                    if i < len(all_sentiments):
                        sent_res = all_sentiments[i]
                        # Calculate a simple score for averaging
                        if sent_res['label'].lower() == 'positive':
                            score = sent_res['score']
                        elif sent_res['label'].lower() == 'negative':
                            score = -sent_res['score']
                        else:
                            score = 0
                        total_sentiment_score += score
                        item['sentiment_score'] = score # Attach to dict if needed temporarily
                    
                    # Impact Analysis
                    impact_data = impact_analysis_service.calculate_impact(item['title'], score)
                    
                    # Calculate simple category
                    title_lower = item['title'].lower()
                    cat = "General"
                    if "bitcoin" in title_lower: cat = "Bitcoin"
                    elif "ethereum" in title_lower: cat = "Ethereum"
                    elif "defi" in title_lower: cat = "DeFi"
                    
                    from sqlalchemy.dialects.postgresql import insert as pg_insert
                    
                    stmt = pg_insert(EducationResource).values(
                        title=item['title'],
                        description=f"Source: {item['source']}", # Summary often missing in simple RSS
                        type="News",
                        category=cat,
                        source=item['source'],
                        link=item['url'],
                        image_url="",
                        published_at=item.get('published_at', datetime.now(timezone.utc)),
                        impact_level=impact_data['level'],
                        impact_score=impact_data['score']
                    ).on_conflict_do_nothing(index_elements=['link'])
                    
                    # Save each item safely using on_conflict_do_nothing
                    try:
                        with db.begin_nested():
                            result = db.execute(stmt)
                        
                        if result.rowcount > 0:
                            resource = db.query(EducationResource).filter(EducationResource.link == item['url']).first()
                            new_resources.append(resource)
                            count += 1
                    except Exception as insert_err:
                        logger.debug(f"Skipping invalid news item '{item['title']}': {insert_err}")
                        continue  # Continue saving remaining items
                
                db.commit()

                if count > 0:
                    avg_score = total_sentiment_score / count
                    logger.info(f"📊 Average Batch Sentiment Score: {avg_score:.2f}")

                if new_resources:
                    logger.info(f"✅ Market News Fetch Completed. {count} new items. Sending notifications...")
                    from app.services.notification import NotificationService
                    from app.models.notification import NotificationSettings
                    
                    # Fetch all users with enabled notifications for market news
                    active_notifications = db.query(NotificationSettings).filter(
                        NotificationSettings.is_enabled == True,
                        NotificationSettings.alert_market_news == True
                    ).all()
                    has_telegram_subscribers = any(
                        bool(getattr(s, 'telegram_chat_id', None)) for s in active_notifications
                    )
                    
                    # Batch translate titles to Bengali to avoid rate limits
                    bn_titles_map = {}
                    if new_resources:
                        try:
                            translator = GoogleTranslator(source='auto', target='bn')
                            titles_to_translate = [r.title for r in new_resources]
                            
                            # Chunk requests to avoid Google 429 TooManyRequests
                            chunk_size = 8
                            for i in range(0, len(titles_to_translate), chunk_size):
                                chunk = titles_to_translate[i:i + chunk_size]
                                chunk_res = await asyncio.to_thread(translator.translate_batch, chunk)
                                if chunk_res and len(chunk_res) == len(chunk):
                                    for orig, trans in zip(chunk, chunk_res):
                                        bn_titles_map[orig] = trans
                                if i + chunk_size < len(titles_to_translate):
                                    await asyncio.sleep(0.3)
                        except Exception as e:
                            err_msg = type(e).__name__
                            logger.warning(f"⚠️ Batch translation skipped (network error: {err_msg}) — will use original titles.")

                    for r in new_resources:
                        # Translate title to Bengali
                        bn_title = bn_titles_map.get(r.title)
                        if bn_title:
                            safe_title = html.escape(bn_title)
                        else:
                            safe_title = html.escape(r.title)
                            
                        voice_path = None
                        hashtags = f"#HighImpact #{r.category.replace(' ', '')}"
                        insights = ""
                        trading_verdict = ""
                        
                        if r.impact_level == 'HIGH':
                            from app.services.telegram_ai_agent import telegram_ai_agent
                            import os
                            
                            ai_data = await telegram_ai_agent.get_ai_insights(r.title, r.link)
                            
                            raw_summary = ai_data.get("bengali_summary", "")
                            if isinstance(raw_summary, list):
                                raw_summary = "\n".join([str(x) for x in raw_summary])
                            summary = html.escape(str(raw_summary))
                            # The <br> or \n might be escaped depending on how Gemini formatted it. 
                            # We will assume summary text formatting is clean.
                            if summary:
                                insights = f"\n{summary}"

                            verdict = html.escape(ai_data.get("trading_verdict", ""))

                            raw_hashtags = ai_data.get("hashtags", "")
                            if isinstance(raw_hashtags, list):
                                raw_hashtags = " ".join([str(x) for x in raw_hashtags])
                            ai_hashtags = html.escape(str(raw_hashtags))

                            if ai_hashtags and ai_hashtags != "#CryptoNews":
                                hashtags = ai_hashtags

                            if summary and has_telegram_subscribers:
                                voice_path = await telegram_ai_agent.generate_voice_note(ai_data.get("bengali_summary", ""))
                                if voice_path:
                                    await asyncio.sleep(0.5)

                            # ── Score icon ──
                            score = r.impact_score
                            score_icon = "🔴" if score >= 80 else "🟠" if score >= 60 else "🟡"

                            msg = (
                                f"╔━━━━━━━━━━━━━━━━━━━━━━╗\n"
                                f"🚨 <b>ব্রেকিং ক্রিপ্টো নিউজ</b>\n"
                                f"╚━━━━━━━━━━━━━━━━━━━━━━╝\n"
                                f"📌 <a href='{r.link}'><b>{safe_title}</b></a>\n\n"
                                f"📝 <b>বিশ্লেষণ:</b>\n{insights}\n\n"
                                f"💡 <b>সিগন্যাল:</b> {verdict}\n\n"
                                f"{score_icon} স্কোর: <b>{score}/100</b>  •  🏷 {hashtags}\n"
                                f"━━━━━━━━━━━━━━━━━━━━━━━━"
                            )
                        else:
                            msg = (
                                f"📰 <b>ক্রিপ্টো আপডেট</b>\n\n"
                                f"<a href='{r.link}'><b>{safe_title}</b></a>\n\n"
                                f"🏦 উৎস: <i>{r.source}</i>"
                            )
                        
                        # ── Fetch OG image from article URL ──
                        og_image_url = None
                        try:
                            import httpx
                            from bs4 import BeautifulSoup
                            async with httpx.AsyncClient(timeout=8, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"}) as hclient:
                                resp = await hclient.get(r.link)
                                if resp.status_code == 200:
                                    soup = BeautifulSoup(resp.text, "html.parser")
                                    og = soup.find("meta", property="og:image") or soup.find("meta", attrs={"name": "twitter:image"})
                                    if og and og.get("content"):
                                        og_image_url = og["content"]
                        except Exception:
                            pass  # No image, that's fine

                        # Emit global in-app sentiment_news notification once per article
                        try:
                            from app.services.system_notification_service import SystemNotificationService
                            news_dedup = f"news:{hashlib.sha256(r.link.encode('utf-8')).hexdigest()[:24]}"
                            if r.impact_level == 'HIGH':
                                clean_verdict = html.unescape(str(ai_data.get("trading_verdict", "") or "")).strip()
                                msg_parts = [f"Source: {r.source} | Category: {r.category} | Impact: {r.impact_level} ({r.impact_score}/100)"]
                                if clean_verdict:
                                    msg_parts.append(f"Signal: {clean_verdict}")
                                in_app_msg = "\n".join(msg_parts)
                                in_app_sev = "warning"
                            else:
                                in_app_msg = f"Source: {r.source} | Category: {r.category} | Impact: {r.impact_level} ({r.impact_score}/100)"
                                in_app_sev = "info"

                            await SystemNotificationService.emit(
                                user_id=None,
                                category="sentiment_news",
                                title=r.title,
                                message=in_app_msg,
                                event_type="market_news",
                                severity=in_app_sev,
                                dedup_key=news_dedup,
                                meta={
                                    "url": r.link,
                                    "source": r.source,
                                    "category": r.category,
                                    "impact_level": r.impact_level,
                                    "impact_score": r.impact_score,
                                    "image_url": og_image_url,
                                },
                            )
                        except Exception as in_app_news_err:
                            logger.debug(f"[SysNotif] Background news emit skipped (non-fatal): {in_app_news_err}")

                        for setting in active_notifications:
                            if voice_path:
                                await NotificationService.send_voice(db, setting.user_id, voice_path, caption=msg, parse_mode="HTML", skip_in_app=True)
                            else:
                                await NotificationService.send_message(db, setting.user_id, msg, parse_mode="HTML", skip_in_app=True)

                            # Send article image if found, else send plain URL for Telegram preview
                            if og_image_url:
                                try:
                                    await NotificationService.send_photo(db, setting.user_id, og_image_url)
                                except Exception:
                                    pass  # silently ignore if photo fails

                                
                        # Cleanup temp audio
                        if voice_path:
                            try:
                                import os
                                if os.path.exists(voice_path): os.remove(voice_path)
                            except:
                                pass
                
                logger.info(f"✅ Market News Fetch Completed. {count} new items.")
                return count
            finally:
                db.close()
                
        except Exception as e:
            print(f"❌ Market News Fetch Failed: {e}")
            raise e

        
    def analyze_with_vader(self, text: str) -> dict:
        """
        Analyze text using VADER and return normalized score (0-100).
        """
        vs = self.vader.polarity_scores(text)
        compound = vs['compound']
        normalized_score = (compound + 1) * 50
        label = 'Positive' if compound > 0.05 else 'Negative' if compound < -0.05 else 'Neutral'
        return {'label': label, 'score': normalized_score}

    async def analyze_sentiment(self, text, keyword_weights=None, model: str = "vader"):
        """
        Analyze text and return a result dict.
        Supports keyword boosting for specific terms (e.g., 'Moon', 'Rekt').
        CPU-bound tasks (FinBERT/VADER) are offloaded to a thread.
        """
        if not text: return {'label': 'Neutral', 'score': 50.0}
        
        # Define the synchronous prediction logic
        def _predict_sync(text_input, curr_model):
            if curr_model == "finbert":
                result_model = get_pipeline()
                if result_model:
                    try:
                        # FinBERT returns [{'label': 'positive', 'score': 0.9}]
                        # Truncate to 512 tokens to avoid errors
                        result = result_model(str(text_input)[:512])[0]
                        label = result['label'].lower() # 'positive', 'negative', 'neutral'
                        confidence = result['score']
                        
                        # Normalize FinBERT score to 0-100
                        # FinBERT gives confidence 0-1.
                        # We map: Positive -> 50 + (conf * 50)
                        #         Negative -> 50 - (conf * 50)
                        #         Neutral  -> 50
                        # Wait, this is a bit heuristic. Prompt says explicitly for VADER.
                        # For FinBERT, let's keep it consistent 0-100.
                        
                        score_val = 50.0
                        if label == 'positive':
                            score_val = 50 + (confidence * 50)
                        elif label == 'negative':
                            score_val = 50 - (confidence * 50)
                        else: 
                            score_val = 50.0 # Neutral is 50
                            
                        # Capitalize label for consistency
                        final_label = label.capitalize()
                        return {'label': final_label, 'score': score_val}
                    except Exception as e:
                        print(f"FinBERT Error: {e}. Falling back to VADER.")
                        # Fallback
                        return self.analyze_with_vader(text_input)
                else:
                    return self.analyze_with_vader(text_input)
            else:
                return self.analyze_with_vader(text_input)

        # Offload to thread
        result = await asyncio.to_thread(_predict_sync, text, model)
        
        # Keyword Boosting Logic (affects score only)
        # We process this on the 0-100 scale now?
        # Original logic was on -1 to 1.
        # Let's adjust boosting to working on 0-100 scale (e.g. +10, -10)
        
        final_score = result['score']
        
        if keyword_weights:
            lower_text = str(text).lower()
            for word, weight in keyword_weights.items():
                if word.lower() in lower_text:
                    # Weight was likely for -1 to 1 scale (e.g. 0.1). 
                    # Multiply by 50 to match 0-100 scale approximately.
                    final_score += (weight * 50)
                    
            # Clamp result between 0 and 100
            final_score = max(0.0, min(100.0, final_score))
            result['score'] = final_score
            
            # Recalculate label if score shifted significantly? 
            # Let's keep label simple based on score
            if final_score > 60: result['label'] = 'Positive'
            elif final_score < 40: result['label'] = 'Negative'
            else: result['label'] = 'Neutral'
            
        return result

    async def fetch_news(self, model: str = "vader", symbol: str | None = None):
        """
        Fetch real multi-source crypto news & social intelligence (ZERO mock data).
        Combines CryptoCompare News + Asset-Targeted Google News RSS + Reddit + Hacker News
        + optional Finnhub/AlphaVantage/GNews/NewsData, scored with VADER or FinBERT.
        """
        from app.services.public_apis.crypto_market_provider import normalize_base_symbol
        from app.services.public_apis.news_social_provider import news_social_provider

        base = normalize_base_symbol(symbol) if symbol else None
        google_query = f"{base} cryptocurrency market" if base else "Cryptocurrency Bitcoin market"

        cc_task = news_social_provider.get_cryptocompare_news(symbol=base, limit=25)
        google_task = self.fetch_google_news_data(query=google_query, period='1d', model=model)
        reddit_task = news_social_provider.get_reddit_posts(symbol=base, limit=12)
        hn_task = news_social_provider.get_hackernews_crypto(symbol=base, limit=8)
        premium_task = news_social_provider.get_optional_premium_news(symbol=base)

        cc_res, google_res, reddit_res, hn_res, premium_res = await asyncio.gather(
            cc_task, google_task, reddit_task, hn_task, premium_task, return_exceptions=True
        )

        combined = []
        seen_keys = set()

        def _append_items(items, needs_finbert: bool = False):
            if not isinstance(items, list):
                return
            for item in items:
                title = str(item.get("content") or "").strip()
                url = str(item.get("url") or "").strip()
                dedup = (url or title).lower()
                if not title or dedup in seen_keys:
                    continue
                seen_keys.add(dedup)
                entry = dict(item)
                # Ensure impact_level / impact_score exist on every item
                if "impact_level" not in entry or "impact_score" not in entry:
                    imp = impact_analysis_service.calculate_impact(title, float(entry.get("score", 50.0)))
                    entry["impact_level"] = imp["level"]
                    entry["impact_score"] = imp["score"]
                combined.append((entry, needs_finbert))

        _append_items(cc_res, needs_finbert=(model.lower() == "finbert"))
        _append_items(premium_res, needs_finbert=(model.lower() == "finbert"))
        _append_items(google_res, needs_finbert=False)  # Already analyzed with requested model
        _append_items(reddit_res, needs_finbert=(model.lower() == "finbert"))
        _append_items(hn_res, needs_finbert=(model.lower() == "finbert"))

        # Optional FinBERT re-scoring for non-Google items when user selects FinBERT
        final_items = []
        finbert_batch_indices = []
        finbert_texts = []
        for idx, (entry, needs_fb) in enumerate(combined):
            final_items.append(entry)
            if needs_fb:
                finbert_batch_indices.append(idx)
                finbert_texts.append(entry["content"])

        if finbert_texts and model.lower() == "finbert":
            try:
                fb_results = await asyncio.to_thread(self.analyze_batch, finbert_texts[:30])
                for idx, fb in zip(finbert_batch_indices[:30], fb_results):
                    lbl = str(fb.get("label", "neutral")).lower()
                    conf = float(fb.get("score", 0.0))
                    score_val = 50.0 + (conf * 50.0) if lbl == "positive" else (50.0 - conf * 50.0) if lbl == "negative" else 50.0
                    final_items[idx]["sentiment"] = lbl.capitalize()
                    final_items[idx]["score"] = round(score_val, 2)
                    imp = impact_analysis_service.calculate_impact(final_items[idx]["content"], score_val)
                    final_items[idx]["impact_level"] = imp["level"]
                    final_items[idx]["impact_score"] = imp["score"]
            except Exception as exc:
                logger.warning(f"FinBERT batch rescore skipped: {exc}")

        # Sort newest first (best effort on ISO / RFC timestamps)
        def _sort_key(it):
            ts = str(it.get("timestamp") or "")
            try:
                from dateutil import parser as dt_parser
                dt = dt_parser.parse(ts)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.timestamp()
            except Exception:
                return 0.0

        final_items.sort(key=_sort_key, reverse=True)
        return final_items[:60]


    async def fetch_historical_sentiment(self, days=7):
        try:
            # Fetching real historical sentiment using Alternative.me Crypto Fear & Greed Index
            # This replaces the need for expensive historical RSS parsing or database accumulation.
            return self._get_real_historical_data(days)

        except Exception as e:
            print(f"Historical Sentiment Error: {e}")
            # Fallback will be handled inside _get_real_historical_data gracefully
            return self._get_real_historical_data(days)

    async def _fetch_rss_news(self, query, language='en', country='US', period='1d', model="vader"):
        """Fetch news using Google News RSS Feed (More reliable than GNews lib)"""
        
        # Encode query
        encoded_query = urllib.parse.quote(query)
        
        # Construct RSS URL
        # ceid logic: country:US -> US:en
        # usually ceid={country}:{language}
        ceid = f"{country}:{language}"
        url = f"https://news.google.com/rss/search?q={encoded_query}+when:{period}&hl={language}-{country}&gl={country}&ceid={ceid}"
        
        def parse_feed():
            return feedparser.parse(url)

        feed = await asyncio.to_thread(parse_feed)
        
        results = []

        for entry in feed.entries[:50]: # Limit to 50 items
            title = entry.title
            link = entry.link
            published = entry.published
            source = entry.source.title if hasattr(entry, 'source') else 'Google News'

            # --- DEDUPLICATION CHECK (BEFORE translation to avoid wasting Google Translate quota) ---
            unique_id = link if link else title
            news_hash = self._generate_news_hash(unique_id + model)

            cached_item = await self._get_processed_news(news_hash)
            if cached_item:
                # HOTFIX: If cached item lacks impact data (from old code), add it now
                if 'impact_level' not in cached_item:
                    text_for_impact = cached_item.get('translated_content') or cached_item.get('content')
                    existing_score = cached_item.get('score', 0)

                    impact_data = impact_analysis_service.calculate_impact(text_for_impact, existing_score)
                    cached_item['impact_level'] = impact_data['level']
                    cached_item['impact_score'] = impact_data['score']

                results.append(cached_item)
                continue

            # Translate off the event loop only for uncached items containing CJK characters
            title_en = await asyncio.to_thread(translation_service.detect_and_translate, title)
            is_translated = title_en != title
                
            analysis_result = await self.analyze_sentiment(title_en, model=model)
            score = analysis_result['score']
            label = analysis_result['label']
            
            # --- NEW STABLE ID ---
            # abs(hash(title)) is unstable in Python 3.3+ (hash randomization)
            # Using SHA256 of the link or title for persistence.
            item_id_source = link if link else title
            stable_id = hashlib.sha256(item_id_source.encode('utf-8')).hexdigest()[:12]
            
            news_item = {
                "id": f"gn_{stable_id}",
                "source": source,
                "content": title, 
                "translated_content": title_en if is_translated else None,
                "is_translated": is_translated,
                "url": link,
                "sentiment": label,
                "score": score, # Storing the numeric score too
                "timestamp": published,
                "type": "news",
                "region": country
            }

            # --- ONE-SHOT IMPACT ANALYSIS (Added for Frontend Widget) ---
            # Calculate impact immediately so frontend gets it even without background job
            impact_data = impact_analysis_service.calculate_impact(title_en, score)
            news_item['impact_level'] = impact_data['level']
            news_item['impact_score'] = impact_data['score']
            
            # Cache the result
            await self._mark_news_as_processed(news_hash, news_item)

            # Emit global in-app sentiment_news notification (deduplicated across RSS + background scraper)
            try:
                from app.services.system_notification_service import SystemNotificationService
                rss_dedup = f"news:{hashlib.sha256((link or title).encode('utf-8')).hexdigest()[:24]}"
                await SystemNotificationService.emit(
                    user_id=None,
                    category="sentiment_news",
                    title=title_en or title,
                    message=f"Source: {source} | Sentiment: {label} ({score:.1f}/100) | Impact: {impact_data['level']} ({impact_data['score']}/100)",
                    event_type="market_news",
                    severity="warning" if impact_data['level'] == 'HIGH' else "info",
                    dedup_key=rss_dedup,
                    meta={
                        "url": link,
                        "source": source,
                        "sentiment": label,
                        "score": score,
                        "impact_level": impact_data['level'],
                        "impact_score": impact_data['score'],
                    },
                )
            except Exception as rss_notif_err:
                logger.debug(f"[SysNotif] RSS news emit skipped (non-fatal): {rss_notif_err}")
            
            results.append(news_item)
            
        return results

    async def fetch_google_news_data(self, query='Cryptocurrency Bitcoin', period='1d', language='en', country='US', model="vader"):
        try:
            return await self._fetch_rss_news(query, language, country, period, model)
        except Exception as e:
            print(f"Google News RSS Fetch Failed ({language}-{country}): {e}")
            return []

    async def fetch_global_sentiment(self):
        """Fetch news from key crypto markets: US, China, Korea"""
        regions = [
            {'lang': 'en', 'country': 'US'},
            {'lang': 'zh-CN', 'country': 'CN'},
            {'lang': 'ko', 'country': 'KR'}
        ]
        
        all_news = []
        for reg in regions:
            # We add 'crypto' to query to ensure relevance in other languages
            q = 'Cryptocurrency' if reg['lang'] == 'en' else '加密货币' if reg['lang'] == 'zh-CN' else '암호화폐'
            news = await self.fetch_google_news_data(query=q, period='1d', language=reg['lang'], country=reg['country'])
            all_news.extend(news)
            
        random.shuffle(all_news)
        return all_news[:50]

    async def fetch_fear_greed_index(self):
        try:
            async with httpx.AsyncClient() as client:
                timeout = getattr(settings, "DEFAULT_HTTP_TIMEOUT", 15.0)
                response = await client.get("https://api.alternative.me/fng/", params={"limit": 1}, timeout=timeout)
                if response.status_code == 200:
                    return response.json()['data'][0]
                return {"value": "50", "value_classification": "Neutral"}
        except:
            return {"value": "50", "value_classification": "Neutral"}

    async def fetch_social_sentiment(self, asset: str):
        """
        Fetch real social sentiment from Reddit (public JSON) and Hacker News (Algolia).
        100% live data — zero mocked placeholders.
        """
        from app.services.public_apis.news_social_provider import news_social_provider
        try:
            reddit_posts, hn_posts = await asyncio.gather(
                news_social_provider.get_reddit_posts(symbol=asset, limit=15),
                news_social_provider.get_hackernews_crypto(symbol=asset, limit=10),
                return_exceptions=True,
            )
            results = []
            for batch in (reddit_posts, hn_posts):
                if not isinstance(batch, list):
                    continue
                for post in batch:
                    results.append({
                        'source': post.get('source', 'Social'),
                        'text': post.get('content', ''),
                        'url': post.get('url', ''),
                        'sentiment': post.get('sentiment', 'Neutral'),
                        'sentiment_score': float(post.get('compound', 0.0)),
                        'engagement': int(post.get('engagement', 0)),
                        'timestamp': post.get('timestamp', ''),
                    })
            results.sort(key=lambda x: x.get('engagement', 0), reverse=True)
            return results
        except Exception as e:
            logger.warning(f"Social Sentiment Fetch Error: {e}")
            return []
            
    # Fetch real historical sentiment using Fear & Greed Index
    def _get_real_historical_data(self, days):
        """Returns authentic historical sentiment for charts via alternative.me"""
        try:
            url = f"https://api.alternative.me/fng/?limit={days}"
            response = requests.get(url, timeout=5)
            response.raise_for_status()
            data = response.json().get('data', [])
            
            # Map alternative.me (0-100) back to our (-1 to 1) score
            dates = []
            scores = []
            
            for item in data:
                # Convert string timestamp to proper datetime
                ts = int(item['timestamp'])
                dt = pd.to_datetime(ts, unit='s', utc=True)
                dates.append(dt)
                
                # Convert 0-100 to -1.0 to 1.0 logic
                val = float(item['value'])
                normalized_score = (val / 50.0) - 1.0
                scores.append(normalized_score)
                
            # Reverse so it's chronologically ascending for the chart
            df = pd.DataFrame(scores, index=dates, columns=['score'])
            df = df.sort_index()
            
            # If the index doesn't have enough data points (e.g., API glitch), forward fill it to be safe
            if df.empty:
                raise ValueError("Empty data from API")
                
            return df
            
        except Exception as e:
            print(f"Error fetching historical sentiment: {e}")
            # Ultimate fallback if Alternative.me completely dies
            dates = pd.date_range(end=datetime.now(timezone.utc), periods=days, freq='D')
            data = [0.0 for _ in range(len(dates))]
            return pd.DataFrame(data, index=dates, columns=['score'])

news_service = NewsService()
