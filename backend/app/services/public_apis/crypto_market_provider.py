"""
Cryptocurrency Market, Dominance, Trending & Event Catalyst Provider.
Uses public-apis catalog sources:
- CoinGecko API (real market caps, 24h volume, trending search narratives, global dominance)
- CoinPaprika API (free keyless real tickers fallback + upcoming coin catalysts/events)
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.services.public_apis.http_cache import public_http

logger = logging.getLogger(__name__)

SYMBOL_TO_COINGECKO_ID: Dict[str, str] = {
    "BTC": "bitcoin",
    "ETH": "ethereum",
    "SOL": "solana",
    "BNB": "binancecoin",
    "XRP": "ripple",
    "ADA": "cardano",
    "DOGE": "dogecoin",
    "TRX": "tron",
    "AVAX": "avalanche-2",
    "LINK": "chainlink",
    "DOT": "polkadot",
    "TON": "the-open-network",
    "SUI": "sui",
    "SHIB": "shiba-inu",
    "LTC": "litecoin",
    "BCH": "bitcoin-cash",
    "UNI": "uniswap",
    "NEAR": "near",
    "APT": "aptos",
    "ARB": "arbitrum",
    "OP": "optimism",
    "AAVE": "aave",
    "MATIC": "matic-network",
    "POL": "matic-network",
    "ATOM": "cosmos",
    "FIL": "filecoin",
    "INJ": "injective-protocol",
    "RENDER": "render-token",
    "FET": "fetch-ai",
    "PEPE": "pepe",
}

SYMBOL_TO_COINPAPRIKA_ID: Dict[str, str] = {
    "BTC": "btc-bitcoin",
    "ETH": "eth-ethereum",
    "SOL": "sol-solana",
    "BNB": "bnb-binance-coin",
    "XRP": "xrp-xrp",
    "ADA": "ada-cardano",
    "DOGE": "doge-dogecoin",
    "TRX": "trx-tron",
    "AVAX": "avax-avalanche",
    "LINK": "link-chainlink",
    "DOT": "dot-polkadot",
    "SUI": "sui-sui",
    "LTC": "ltc-litecoin",
    "UNI": "uni-uniswap",
    "NEAR": "near-near-protocol",
    "ARB": "arb-arbitrum",
    "OP": "op-optimism",
    "AAVE": "aave-new",
    "ATOM": "atom-cosmos",
}

STABLECOIN_SYMBOLS = {"USDT", "USDC", "DAI", "FDUSD", "TUSD", "USDE", "USDD", "PYUSD", "BUSD"}


def normalize_base_symbol(symbol: str) -> str:
    if not symbol:
        return "BTC"
    clean = symbol.strip().upper()
    if "/" in clean:
        clean = clean.split("/")[0]
    for suffix in ("USDT", "USD", "BUSD", "USDC"):
        if clean.endswith(suffix) and len(clean) > len(suffix) + 1:
            clean = clean[: -len(suffix)]
            break
    return clean


class CryptoMarketProvider:
    COINGECKO_BASE = "https://api.coingecko.com/api/v3"
    COINPAPRIKA_BASE = "https://api.coinpaprika.com/v1"

    def _cg_headers(self) -> Dict[str, str]:
        headers: Dict[str, str] = {}
        key = (settings.COINGECKO_API_KEY or "").strip()
        if key and not key.lower().startswith(("your_", "placeholder")):
            headers["x-cg-demo-api-key"] = key
        return headers

    async def get_top_markets(self, limit: int = 25, exclude_stablecoins: bool = True) -> List[Dict[str, Any]]:
        """
        Fetch real Market Cap, 24h/7d change, volume, and rank from CoinGecko.
        Automatically falls back to CoinPaprika (100% real data, keyless) if CoinGecko rate-limits.
        """
        fetch_count = limit + 8 if exclude_stablecoins else limit
        data = await public_http.fetch_json(
            f"{self.COINGECKO_BASE}/coins/markets",
            provider="coingecko",
            cache_key=f"public:cg:markets:{fetch_count}",
            ttl_seconds=240,
            params={
                "vs_currency": "usd",
                "order": "market_cap_desc",
                "per_page": min(fetch_count, 50),
                "page": 1,
                "sparkline": "false",
                "price_change_percentage": "24h,7d",
            },
            headers=self._cg_headers(),
            timeout=10.0,
            cooldown_on_429=300,
        )

        if isinstance(data, list) and data:
            results: List[Dict[str, Any]] = []
            for item in data:
                sym = str(item.get("symbol") or "").upper()
                if exclude_stablecoins and sym in STABLECOIN_SYMBOLS:
                    continue
                mcap = float(item.get("market_cap") or 0)
                if mcap <= 0:
                    continue
                results.append(
                    {
                        "id": item.get("id") or sym.lower(),
                        "symbol": sym,
                        "name": item.get("name") or sym,
                        "price": float(item.get("current_price") or 0),
                        "market_cap": mcap,
                        "volume_24h": float(item.get("total_volume") or 0),
                        "price_change_24h": round(float(item.get("price_change_percentage_24h") or 0), 2),
                        "price_change_7d": round(
                            float(item.get("price_change_percentage_7d_in_currency") or 0), 2
                        ),
                        "rank": int(item.get("market_cap_rank") or 0),
                        "image": item.get("image") or "",
                        "source": "CoinGecko",
                    }
                )
                if len(results) >= limit:
                    break
            if results:
                return results

        # Fallback: CoinPaprika real market cap & volume API (no key required)
        paprika = await public_http.fetch_json(
            f"{self.COINPAPRIKA_BASE}/tickers",
            provider="coinpaprika",
            cache_key="public:cp:tickers:top",
            ttl_seconds=300,
            params={"limit": 50},
            timeout=10.0,
        )
        if isinstance(paprika, list) and paprika:
            results = []
            for item in paprika:
                sym = str(item.get("symbol") or "").upper()
                if exclude_stablecoins and sym in STABLECOIN_SYMBOLS:
                    continue
                usd = (item.get("quotes") or {}).get("USD") or {}
                mcap = float(usd.get("market_cap") or 0)
                if mcap <= 0:
                    continue
                results.append(
                    {
                        "id": item.get("id") or sym.lower(),
                        "symbol": sym,
                        "name": item.get("name") or sym,
                        "price": float(usd.get("price") or 0),
                        "market_cap": mcap,
                        "volume_24h": float(usd.get("volume_24h") or 0),
                        "price_change_24h": round(float(usd.get("percent_change_24h") or 0), 2),
                        "price_change_7d": round(float(usd.get("percent_change_7d") or 0), 2),
                        "rank": int(item.get("rank") or 0),
                        "image": "",
                        "source": "CoinPaprika",
                    }
                )
                if len(results) >= limit:
                    break
            return results

        return []

    async def get_trending_coins(self) -> Dict[str, Any]:
        """Fetch real CoinGecko Trending search coins & categories."""
        data = await public_http.fetch_json(
            f"{self.COINGECKO_BASE}/search/trending",
            provider="coingecko",
            cache_key="public:cg:trending",
            ttl_seconds=600,
            headers=self._cg_headers(),
            timeout=10.0,
        )
        coins: List[Dict[str, Any]] = []
        categories: List[Dict[str, Any]] = []

        if isinstance(data, dict):
            for entry in (data.get("coins") or [])[:12]:
                item = entry.get("item") or {}
                item_data = item.get("data") or {}
                pct_obj = item_data.get("price_change_percentage_24h") or {}
                pct_24h = pct_obj.get("usd") if isinstance(pct_obj, dict) else 0.0
                coins.append(
                    {
                        "id": item.get("id"),
                        "symbol": str(item.get("symbol") or "").upper(),
                        "name": item.get("name") or "",
                        "market_cap_rank": item.get("market_cap_rank"),
                        "score": item.get("score", 0),
                        "thumb": item.get("thumb") or "",
                        "price": item_data.get("price"),
                        "price_change_24h": round(float(pct_24h or 0.0), 2),
                        "market_cap": item_data.get("market_cap"),
                        "total_volume": item_data.get("total_volume"),
                        "source": "CoinGecko Trending",
                    }
                )
            for cat in (data.get("categories") or [])[:6]:
                cat_data = cat.get("data") or {}
                pct_obj = cat_data.get("market_cap_change_percentage_24h") or {}
                cat_change = pct_obj.get("usd") if isinstance(pct_obj, dict) else 0.0
                categories.append(
                    {
                        "id": cat.get("id"),
                        "name": cat.get("name"),
                        "market_cap_change_24h": round(float(cat_change or 0.0), 2),
                        "coins_count": cat.get("coins_count"),
                    }
                )

        return {
            "coins": coins,
            "categories": categories,
            "source": "CoinGecko",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

    async def get_global_dominance(self) -> Dict[str, Any]:
        """Fetch real Global Market Cap, Volume, and Dominance percentages from CoinGecko / CoinPaprika."""
        data = await public_http.fetch_json(
            f"{self.COINGECKO_BASE}/global",
            provider="coingecko",
            cache_key="public:cg:global",
            ttl_seconds=300,
            headers=self._cg_headers(),
            timeout=10.0,
        )
        if isinstance(data, dict) and isinstance(data.get("data"), dict):
            g = data["data"]
            pct_map = g.get("market_cap_percentage") or {}
            dominance_list = [
                {
                    "asset": sym.upper(),
                    "symbol": sym.upper(),
                    "dominance_percentage": round(float(val), 2),
                    "source": "CoinGecko Global",
                }
                for sym, val in sorted(pct_map.items(), key=lambda kv: float(kv[1] or 0), reverse=True)[:10]
            ]
            return {
                "total_market_cap_usd": float((g.get("total_market_cap") or {}).get("usd") or 0),
                "total_volume_24h_usd": float((g.get("total_volume") or {}).get("usd") or 0),
                "market_cap_change_24h_pct": round(
                    float(g.get("market_cap_change_percentage_24h_usd") or 0), 2
                ),
                "active_cryptocurrencies": int(g.get("active_cryptocurrencies") or 0),
                "dominance": dominance_list,
                "source": "CoinGecko",
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }

        # Fallback: CoinPaprika /global (keyless real data)
        cp = await public_http.fetch_json(
            f"{self.COINPAPRIKA_BASE}/global",
            provider="coinpaprika",
            cache_key="public:cp:global",
            ttl_seconds=300,
            timeout=10.0,
        )
        if isinstance(cp, dict) and cp.get("market_cap_usd"):
            btc_dom = round(float(cp.get("bitcoin_dominance_percentage") or 0), 2)
            return {
                "total_market_cap_usd": float(cp.get("market_cap_usd") or 0),
                "total_volume_24h_usd": float(cp.get("volume_24h_usd") or 0),
                "market_cap_change_24h_pct": round(float(cp.get("market_cap_change_24h") or 0), 2),
                "active_cryptocurrencies": int(cp.get("cryptocurrencies_number") or 0),
                "dominance": [
                    {"asset": "BTC", "symbol": "BTC", "dominance_percentage": btc_dom, "source": "CoinPaprika Global"}
                ],
                "source": "CoinPaprika",
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }

        return {
            "total_market_cap_usd": 0.0,
            "total_volume_24h_usd": 0.0,
            "market_cap_change_24h_pct": 0.0,
            "active_cryptocurrencies": 0,
            "dominance": [],
            "source": "unavailable",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

    async def get_coin_community_sentiment(self, symbol: str) -> Dict[str, Any]:
        """Fetch CoinGecko community bullish/bearish votes and market stats for a specific coin."""
        base = normalize_base_symbol(symbol)
        cg_id = SYMBOL_TO_COINGECKO_ID.get(base)
        if not cg_id:
            return {"symbol": base, "available": False}

        data = await public_http.fetch_json(
            f"{self.COINGECKO_BASE}/coins/{cg_id}",
            provider="coingecko",
            cache_key=f"public:cg:coin:{cg_id}",
            ttl_seconds=900,
            params={
                "localization": "false",
                "tickers": "false",
                "market_data": "true",
                "community_data": "true",
                "developer_data": "false",
                "sparkline": "false",
            },
            headers=self._cg_headers(),
            timeout=10.0,
        )
        if not isinstance(data, dict):
            return {"symbol": base, "available": False}

        up_pct = data.get("sentiment_votes_up_percentage")
        down_pct = data.get("sentiment_votes_down_percentage")
        community = data.get("community_data") or {}
        market_data = data.get("market_data") or {}

        # Normalize up_pct (0..100) to (-1..+1)
        normalized_score = None
        if up_pct is not None:
            normalized_score = round((float(up_pct) - 50.0) / 50.0, 3)

        return {
            "symbol": base,
            "available": True,
            "sentiment_votes_up_pct": float(up_pct) if up_pct is not None else None,
            "sentiment_votes_down_pct": float(down_pct) if down_pct is not None else None,
            "normalized_sentiment": normalized_score,
            "watchlist_portfolio_users": int(data.get("watchlist_portfolio_users") or 0),
            "reddit_subscribers": int(community.get("reddit_subscribers") or 0),
            "reddit_active_48h": float(community.get("reddit_accounts_active_48h") or 0),
            "telegram_users": int(community.get("telegram_channel_user_count") or 0),
            "market_cap_usd": float(((market_data.get("market_cap") or {}).get("usd")) or 0),
            "price_change_24h": float(market_data.get("price_change_percentage_24h") or 0),
            "source": "CoinGecko",
        }

    async def get_coin_catalysts(self, symbol: Optional[str] = None, limit: int = 12) -> List[Dict[str, Any]]:
        """
        Fetch real upcoming & recent crypto events/catalysts from CoinPaprika (free, keyless).
        Covers hard forks, mainnet launches, listings, conferences, and token upgrades.
        """
        targets: List[str] = []
        if symbol:
            base = normalize_base_symbol(symbol)
            if base in SYMBOL_TO_COINPAPRIKA_ID:
                targets.append(base)
        for fallback_sym in ("BTC", "ETH", "SOL", "BNB", "XRP", "ADA"):
            if fallback_sym not in targets:
                targets.append(fallback_sym)
            if len(targets) >= 5:
                break

        async def _fetch_one(sym: str) -> List[Dict[str, Any]]:
            cp_id = SYMBOL_TO_COINPAPRIKA_ID.get(sym)
            if not cp_id:
                return []
            raw = await public_http.fetch_json(
                f"{self.COINPAPRIKA_BASE}/coins/{cp_id}/events",
                provider="coinpaprika",
                cache_key=f"public:cp:events:{cp_id}",
                ttl_seconds=1800,
                timeout=8.0,
            )
            if not isinstance(raw, list):
                return []
            events: List[Dict[str, Any]] = []
            now_utc = datetime.now(timezone.utc)
            for ev in raw:
                date_str = str(ev.get("date") or "")
                parsed_dt: Optional[datetime] = None
                try:
                    parsed_dt = datetime.fromisoformat(date_str.replace("Z", "+00:00"))
                    if parsed_dt.tzinfo is None:
                        parsed_dt = parsed_dt.replace(tzinfo=timezone.utc)
                except Exception:
                    pass

                is_upcoming = bool(parsed_dt and parsed_dt >= now_utc)
                events.append(
                    {
                        "id": ev.get("id") or f"{sym}-{date_str}",
                        "symbol": sym,
                        "name": ev.get("name") or "Ecosystem Event",
                        "description": (ev.get("description") or "")[:240],
                        "date": date_str,
                        "date_to": ev.get("date_to"),
                        "is_conference": bool(ev.get("is_conference", False)),
                        "status": "Upcoming" if is_upcoming else "Recent",
                        "link": ev.get("link") or "",
                        "proof_image": ev.get("proof_image_link") or "",
                        "source": "CoinPaprika",
                        "_sort_ts": parsed_dt.timestamp() if parsed_dt else 0.0,
                    }
                )
            # Prioritize upcoming events first, then most recent
            upcoming = sorted([e for e in events if e["status"] == "Upcoming"], key=lambda x: x["_sort_ts"])
            recent = sorted(
                [e for e in events if e["status"] != "Upcoming"],
                key=lambda x: x["_sort_ts"],
                reverse=True,
            )
            return (upcoming[:4] + recent[:3])

        batches = await asyncio.gather(*[_fetch_one(sym) for sym in targets], return_exceptions=True)
        merged: List[Dict[str, Any]] = []
        for batch in batches:
            if isinstance(batch, list):
                merged.extend(batch)

        # Put upcoming first, then newest recent; strip internal sort key
        upcoming_all = sorted([e for e in merged if e["status"] == "Upcoming"], key=lambda x: x["_sort_ts"])
        recent_all = sorted(
            [e for e in merged if e["status"] != "Upcoming"],
            key=lambda x: x["_sort_ts"],
            reverse=True,
        )
        final = (upcoming_all + recent_all)[:limit]
        for item in final:
            item.pop("_sort_ts", None)
        return final


crypto_market_provider = CryptoMarketProvider()
