"""
Real-Time NLP Sentiment Service (100% Live Data — Zero Mock).
Aggregates real Social discussions (Reddit + Hacker News + CoinGecko Community)
and real News feeds (CryptoCompare + optional Finnhub/AlphaVantage/GNews/NewsData)
to produce live social_nlp_score, news_nlp_score, and composite_score (-1.0 to +1.0).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List

from app.services.public_apis.crypto_market_provider import (
    crypto_market_provider,
    normalize_base_symbol,
)
from app.services.public_apis.news_social_provider import news_social_provider


class NLPSentimentService:
    async def get_live_score(self, symbol: str = "BTC") -> Dict[str, Any]:
        """
        Fetch live NLP Sentiment scores (-1.0 to +1.0) for a given crypto asset
        from real public-apis providers (Reddit, Hacker News, CryptoCompare, CoinGecko).
        """
        base = normalize_base_symbol(symbol)

        reddit_res, hn_res, cc_news_res, premium_res, cg_comm_res = await asyncio.gather(
            news_social_provider.get_reddit_posts(base, limit=18),
            news_social_provider.get_hackernews_crypto(base, limit=10),
            news_social_provider.get_cryptocompare_news(base, limit=20),
            news_social_provider.get_optional_premium_news(base),
            crypto_market_provider.get_coin_community_sentiment(base),
            return_exceptions=True,
        )

        reddit_posts: List[Dict[str, Any]] = reddit_res if isinstance(reddit_res, list) else []
        hn_posts: List[Dict[str, Any]] = hn_res if isinstance(hn_res, list) else []
        cc_news: List[Dict[str, Any]] = cc_news_res if isinstance(cc_news_res, list) else []
        premium_news: List[Dict[str, Any]] = premium_res if isinstance(premium_res, list) else []
        cg_comm: Dict[str, Any] = cg_comm_res if isinstance(cg_comm_res, dict) else {}

        social_items = reddit_posts + hn_posts
        news_items = cc_news + premium_news

        # Engagement-weighted social NLP score (-1.0 to +1.0)
        social_score = 0.0
        if social_items:
            weighted_sum = 0.0
            weight_total = 0.0
            for item in social_items:
                w = 1.0 + min(5.0, float(item.get("engagement", 0)) / 100.0)
                weighted_sum += float(item.get("compound", 0.0)) * w
                weight_total += w
            social_score = weighted_sum / weight_total if weight_total > 0 else 0.0

        # Blend CoinGecko community sentiment if available
        if cg_comm.get("available") and cg_comm.get("normalized_sentiment") is not None:
            cg_norm = float(cg_comm["normalized_sentiment"])
            social_score = (social_score * 0.7 + cg_norm * 0.3) if social_items else cg_norm

        # News NLP score (-1.0 to +1.0)
        news_score = 0.0
        if news_items:
            news_score = sum(float(i.get("compound", 0.0)) for i in news_items) / len(news_items)

        # Combine dynamically depending on available streams
        if social_items and news_items:
            composite_score = (social_score * 0.45) + (news_score * 0.55)
        elif news_items:
            composite_score = news_score
        else:
            composite_score = social_score

        sources_used: List[str] = []
        if reddit_posts:
            sources_used.append("Reddit")
        if hn_posts:
            sources_used.append("Hacker News")
        if cc_news:
            sources_used.append("CryptoCompare")
        if premium_news:
            sources_used.extend(sorted({str(i.get("provider", "NewsAPI")) for i in premium_news}))
        if cg_comm.get("available"):
            sources_used.append("CoinGecko Community")

        return {
            "symbol": base,
            "social_nlp_score": round(max(-1.0, min(1.0, social_score)), 3),
            "news_nlp_score": round(max(-1.0, min(1.0, news_score)), 3),
            "composite_score": round(max(-1.0, min(1.0, composite_score)), 3),
            "social_sample_count": len(social_items),
            "news_sample_count": len(news_items),
            "total_engagement": sum(int(i.get("engagement", 0)) for i in social_items),
            "sources_used": sources_used,
            "is_mocked": False,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }


nlp_sentiment_service = NLPSentimentService()
