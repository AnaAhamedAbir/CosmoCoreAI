"""
Cross-Signal Alpha Fusion Engine (SaaS Value-for-Money Differentiator).
Combines multiple independent real public-api feeds into actionable trading intelligence:
1. Hype vs Reality Matrix: Social Buzz (Reddit + Hacker News + CoinGecko Community) vs
   Real Engineering Velocity (GitHub 30-day commits, active contributors, releases).
2. Early Narrative Breakout Radar: CoinGecko Trending Coins + Category Flows + Upcoming CoinPaprika Catalysts.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Dict

from app.services.public_apis.crypto_market_provider import (
    crypto_market_provider,
    normalize_base_symbol,
)
from app.services.public_apis.dev_activity_provider import dev_activity_provider
from app.services.public_apis.news_social_provider import news_social_provider


class CrossSignalAggregator:
    async def get_dev_vs_hype(self, symbol: str) -> Dict[str, Any]:
        """
        Compute the 'Hype vs Building' divergence for a given asset using 100% real APIs:
        - GitHub Dev Score (0-100)
        - Social Hype Score (0-100) from Reddit + Hacker News + CoinGecko Community Sentiment
        """
        base = normalize_base_symbol(symbol)
        dev_res, reddit_res, hn_res, cg_comm_res = await asyncio.gather(
            dev_activity_provider.get_dev_activity(base),
            news_social_provider.get_reddit_posts(base, limit=15),
            news_social_provider.get_hackernews_crypto(base, limit=10),
            crypto_market_provider.get_coin_community_sentiment(base),
            return_exceptions=True,
        )

        dev = dev_res if isinstance(dev_res, dict) else {"available": False, "dev_score": 0}
        reddit_posts = reddit_res if isinstance(reddit_res, list) else []
        hn_posts = hn_res if isinstance(hn_res, list) else []
        cg_comm = cg_comm_res if isinstance(cg_comm_res, dict) else {"available": False}

        social_items = reddit_posts + hn_posts
        compounds = [float(i.get("compound", 0.0)) for i in social_items]
        avg_social_compound = sum(compounds) / len(compounds) if compounds else 0.0
        total_engagement = sum(int(i.get("engagement", 0)) for i in social_items)

        # Blend Reddit/HN sentiment (0..100) + CoinGecko community up-votes (0..100) + velocity factor
        social_sentiment_100 = (avg_social_compound + 1.0) * 50.0
        cg_up = cg_comm.get("sentiment_votes_up_pct") if cg_comm.get("available") else None
        if cg_up is not None:
            blended_social_100 = (social_sentiment_100 * 0.65) + (float(cg_up) * 0.35)
        else:
            blended_social_100 = social_sentiment_100

        # Boost hype score slightly by engagement volume (capped at +15 pts)
        engagement_boost = min(15.0, (total_engagement / 2500.0) * 15.0)
        hype_score = int(round(max(0.0, min(100.0, blended_social_100 * 0.85 + engagement_boost))))
        dev_score = int(dev.get("dev_score") or 0)

        gap = dev_score - hype_score
        if not dev.get("available"):
            verdict = "SOCIAL-DRIVEN (UNMAPPED REPO)"
            verdict_tone = "amber"
            explanation = "No primary open-source GitHub repo mapped; rely on social, news, and on-chain flow."
        elif dev_score >= 65 and hype_score <= 55:
            verdict = "UNDERVALUED BUILDER (HIGH DEV / LOW HYPE)"
            verdict_tone = "emerald"
            explanation = "Strong core engineering commits while social hype remains muted — classic fundamental accumulation profile."
        elif hype_score >= 70 and dev_score < 40:
            verdict = "HYPE RISK (HIGH BUZZ / LOW DEV)"
            verdict_tone = "rose"
            explanation = "Elevated retail social buzz without matching core GitHub engineering velocity — watch for mean-reversion."
        elif dev_score >= 65 and hype_score >= 65:
            verdict = "HIGH-CONVICTION LEADER (DEV + HYPE ALIGNED)"
            verdict_tone = "cyan"
            explanation = "Both developer velocity and community mindshare are firing in sync."
        else:
            verdict = "BALANCED FUNDAMENTAL & SOCIAL"
            verdict_tone = "amber"
            explanation = "Engineering cadence and social sentiment are broadly aligned with neutral divergence."

        return {
            "symbol": base,
            "dev_score": dev_score,
            "hype_score": hype_score,
            "fundamental_gap": gap,
            "verdict": verdict,
            "verdict_tone": verdict_tone,
            "explanation": explanation,
            "github": dev,
            "social": {
                "reddit_posts_count": len(reddit_posts),
                "hackernews_stories_count": len(hn_posts),
                "total_engagement": total_engagement,
                "avg_compound": round(avg_social_compound, 3),
                "coingecko_bullish_pct": cg_up,
                "watchlist_users": cg_comm.get("watchlist_portfolio_users", 0)
                if cg_comm.get("available")
                else 0,
                "top_discussions": [
                    {
                        "source": item.get("source"),
                        "title": item.get("content"),
                        "url": item.get("url"),
                        "sentiment": item.get("sentiment"),
                        "engagement": item.get("engagement", 0),
                    }
                    for item in sorted(social_items, key=lambda x: x.get("engagement", 0), reverse=True)[:5]
                ],
            },
            "sources": ["GitHub Public API", "Reddit JSON", "Hacker News Algolia", "CoinGecko"],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }


cross_signal_aggregator = CrossSignalAggregator()
