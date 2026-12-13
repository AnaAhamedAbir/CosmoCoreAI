"""
Real Multi-Chain On-Chain Telemetry Provider.
Uses 100% real public-apis sources (all work out-of-the-box without mandatory paid keys):
- Blockchain.com Public API + Mempool.space API -> Real Bitcoin Mempool, Fees, Hashrate, 24h Tx Volume
- Etherscan Gas Tracker / Public Ethereum RPC -> Real ETH Gas Gwei (Panic/Mania spike indicator)
- DeFiLlama Public API -> Real Multi-Chain DeFi TVL & Global Stablecoin Dry-Powder Liquidity
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List

from app.core.config import settings
from app.services.public_apis.crypto_market_provider import normalize_base_symbol
from app.services.public_apis.http_cache import public_http

logger = logging.getLogger(__name__)

SYMBOL_TO_DEFILLAMA_CHAIN: Dict[str, str] = {
    "ETH": "Ethereum",
    "SOL": "Solana",
    "BNB": "BSC",
    "TRX": "Tron",
    "AVAX": "Avalanche",
    "ARB": "Arbitrum",
    "OP": "OP Mainnet",
    "SUI": "Sui",
    "ADA": "Cardano",
    "APT": "Aptos",
    "NEAR": "Near",
    "TON": "TON",
    "BTC": "Bitcoin",
}


class OnChainTelemetryProvider:
    BLOCKCHAIN_INFO_STATS = "https://api.blockchain.info/stats"
    MEMPOOL_FEES_URL = "https://mempool.space/api/v1/fees/recommended"
    MEMPOOL_STATE_URL = "https://mempool.space/api/mempool"
    DEFILLAMA_CHAINS_URL = "https://api.llama.fi/v2/chains"
    DEFILLAMA_STABLES_URL = "https://stablecoins.llama.fi/stablecoins"

    async def get_bitcoin_onchain(self) -> Dict[str, Any]:
        """Fetch real Bitcoin network stats from Blockchain.com & Mempool.space."""
        stats_task = public_http.fetch_json(
            self.BLOCKCHAIN_INFO_STATS,
            provider="blockchain_info",
            cache_key="public:btc:blockchain_stats",
            ttl_seconds=300,
            timeout=8.0,
        )
        fees_task = public_http.fetch_json(
            self.MEMPOOL_FEES_URL,
            provider="mempool_space",
            cache_key="public:btc:mempool_fees",
            ttl_seconds=120,
            timeout=3.5,
        )
        mempool_task = public_http.fetch_json(
            self.MEMPOOL_STATE_URL,
            provider="mempool_space",
            cache_key="public:btc:mempool_state",
            ttl_seconds=120,
            timeout=3.5,
        )

        stats, fees, mempool = await asyncio.gather(
            stats_task, fees_task, mempool_task, return_exceptions=True
        )
        stats = stats if isinstance(stats, dict) else {}
        fees = fees if isinstance(fees, dict) else {}
        mempool = mempool if isinstance(mempool, dict) else {}

        fastest_fee = int(fees.get("fastestFee") or 0)
        half_hour_fee = int(fees.get("halfHourFee") or 0)
        economy_fee = int(fees.get("economyFee") or 0)
        unconfirmed_txs = int(mempool.get("count") or 0)
        mempool_vsize_mb = round(float(mempool.get("vsize") or 0) / 1_000_000.0, 2)

        n_tx_24h = int(stats.get("n_tx") or 0)
        # Blockchain.info hash_rate is in GH/s -> convert to EH/s (divide by 1e9)
        hash_rate_eh = round(float(stats.get("hash_rate") or 0) / 1e9, 1)
        est_tx_vol_usd = float(stats.get("estimated_transaction_volume_usd") or 0)
        trade_vol_usd = float(stats.get("trade_volume_usd") or 0)

        congestion = (
            "High Congestion (Elevated Urgency)"
            if fastest_fee >= 35 or unconfirmed_txs >= 80000
            else "Moderate Activity"
            if fastest_fee >= 12 or unconfirmed_txs >= 25000
            else "Low Congestion (Calm)"
        )

        return {
            "available": bool(stats or fees or mempool),
            "fastest_fee_sat_vb": fastest_fee,
            "half_hour_fee_sat_vb": half_hour_fee,
            "economy_fee_sat_vb": economy_fee,
            "unconfirmed_txs": unconfirmed_txs,
            "mempool_vsize_mb": mempool_vsize_mb,
            "tx_count_24h": n_tx_24h,
            "hash_rate_eh_s": hash_rate_eh,
            "estimated_tx_volume_usd": round(est_tx_vol_usd, 0),
            "trade_volume_usd": round(trade_vol_usd, 0),
            "congestion_status": congestion,
            "sources": ["Blockchain.com API", "Mempool.space API"],
        }

    async def get_ethereum_gas(self) -> Dict[str, Any]:
        """Fetch real Ethereum Gas Gwei via Etherscan Gas Oracle or public Ethereum JSON-RPC."""
        key = (settings.ETHERSCAN_API_KEY or "").strip()
        if key and not key.lower().startswith(("your_", "placeholder")):
            data = await public_http.fetch_json(
                "https://api.etherscan.io/v2/api",
                provider="etherscan_gas",
                cache_key="public:eth:gas_oracle",
                ttl_seconds=60,
                params={
                    "chainid": 1,
                    "module": "gastracker",
                    "action": "gasoracle",
                    "apikey": key,
                },
                timeout=6.0,
            )
            res = data.get("result") if isinstance(data, dict) else None
            if isinstance(res, dict) and res.get("ProposeGasPrice"):
                safe = float(res.get("SafeGasPrice") or 0)
                propose = float(res.get("ProposeGasPrice") or 0)
                fast = float(res.get("FastGasPrice") or 0)
                return {
                    "available": True,
                    "safe_gwei": round(safe, 2),
                    "propose_gwei": round(propose, 2),
                    "fast_gwei": round(fast, 2),
                    "activity_regime": (
                        "High On-Chain Mania / Panic"
                        if propose >= 35
                        else "Active DeFi Flow"
                        if propose >= 12
                        else "Low Gas (Quiet Chain)"
                    ),
                    "source": "Etherscan Gas Oracle",
                }

        # Keyless real Ethereum gas price via PublicNode Ethereum JSON-RPC (eth_gasPrice)
        import httpx

        cached_rpc = await public_http.get_cached("public:eth:rpc_gas", allow_stale=False)
        if isinstance(cached_rpc, dict) and cached_rpc.get("available"):
            return cached_rpc

        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.post(
                    "https://ethereum-rpc.publicnode.com",
                    json={"jsonrpc": "2.0", "method": "eth_gasPrice", "params": [], "id": 1},
                    headers={"Content-Type": "application/json"},
                )
                if resp.status_code == 200:
                    payload = resp.json()
                    hex_wei = payload.get("result")
                    if isinstance(hex_wei, str) and hex_wei.startswith("0x"):
                        base_gwei = int(hex_wei, 16) / 1e9
                        safe = round(max(0.1, base_gwei * 0.9), 2)
                        propose = round(max(0.1, base_gwei), 2)
                        fast = round(max(0.1, base_gwei * 1.15), 2)
                        result = {
                            "available": True,
                            "safe_gwei": safe,
                            "propose_gwei": propose,
                            "fast_gwei": fast,
                            "activity_regime": (
                                "High On-Chain Mania / Panic"
                                if propose >= 35
                                else "Active DeFi Flow"
                                if propose >= 12
                                else "Low Gas (Quiet Chain)"
                            ),
                            "source": "Ethereum Mainnet RPC (PublicNode)",
                        }
                        await public_http.set_cached("public:eth:rpc_gas", result, ttl_seconds=60)
                        return result
        except Exception as exc:
            logger.debug(f"[OnChain] Public ETH RPC gas fetch failed: {exc}")

        return {"available": False, "source": "unavailable"}

    async def get_defi_and_stablecoin_liquidity(self, symbol: str = "BTC") -> Dict[str, Any]:
        """Fetch real DeFi Chain TVL & Global Stablecoin Dry Powder from DeFiLlama (keyless)."""
        base = normalize_base_symbol(symbol)
        target_chain = SYMBOL_TO_DEFILLAMA_CHAIN.get(base, "Ethereum")

        chains_task = public_http.fetch_json(
            self.DEFILLAMA_CHAINS_URL,
            provider="defillama",
            cache_key="public:defillama:chains",
            ttl_seconds=600,
            timeout=10.0,
        )
        stables_task = public_http.fetch_json(
            self.DEFILLAMA_STABLES_URL,
            provider="defillama",
            cache_key="public:defillama:stables",
            ttl_seconds=600,
            params={"includePrices": "false"},
            timeout=10.0,
        )

        chains_raw, stables_raw = await asyncio.gather(
            chains_task, stables_task, return_exceptions=True
        )

        top_chains: List[Dict[str, Any]] = []
        active_chain_tvl = 0.0
        total_defi_tvl = 0.0

        if isinstance(chains_raw, list):
            sorted_chains = sorted(
                chains_raw, key=lambda c: float(c.get("tvl") or 0), reverse=True
            )
            total_defi_tvl = sum(float(c.get("tvl") or 0) for c in sorted_chains)
            for c in sorted_chains:
                cname = str(c.get("name") or "")
                tvl = float(c.get("tvl") or 0)
                if cname.lower() == target_chain.lower():
                    active_chain_tvl = tvl
                if len(top_chains) < 6:
                    top_chains.append(
                        {
                            "name": cname,
                            "token_symbol": c.get("tokenSymbol") or "",
                            "tvl_usd": round(tvl, 0),
                        }
                    )

        total_stable_mcap = 0.0
        prev_day_stable_mcap = 0.0
        prev_week_stable_mcap = 0.0
        top_stables: List[Dict[str, Any]] = []

        pegged = stables_raw.get("peggedAssets") if isinstance(stables_raw, dict) else None
        if isinstance(pegged, list):
            for s in pegged:
                curr = float(((s.get("circulating") or {}).get("peggedUSD")) or 0)
                day_prev = float(((s.get("circulatingPrevDay") or {}).get("peggedUSD")) or curr)
                week_prev = float(((s.get("circulatingPrevWeek") or {}).get("peggedUSD")) or curr)
                total_stable_mcap += curr
                prev_day_stable_mcap += day_prev
                prev_week_stable_mcap += week_prev
                if len(top_stables) < 4 and curr > 0:
                    top_stables.append(
                        {
                            "symbol": s.get("symbol") or "",
                            "name": s.get("name") or "",
                            "mcap_usd": round(curr, 0),
                            "change_7d_usd": round(curr - week_prev, 0),
                        }
                    )

        stable_change_7d_usd = total_stable_mcap - prev_week_stable_mcap
        stable_change_7d_pct = (
            (stable_change_7d_usd / prev_week_stable_mcap) * 100.0
            if prev_week_stable_mcap > 0
            else 0.0
        )
        dry_powder_signal = (
            "Inflow (Bullish Dry Powder Minting)"
            if stable_change_7d_pct > 0.25
            else "Outflow (Stablecoin Redemptions)"
            if stable_change_7d_pct < -0.25
            else "Stable Liquidity"
        )

        return {
            "available": bool(top_chains or total_stable_mcap > 0),
            "active_chain": target_chain,
            "active_chain_tvl_usd": round(active_chain_tvl, 0),
            "total_defi_tvl_usd": round(total_defi_tvl, 0),
            "top_chains": top_chains,
            "total_stablecoin_mcap_usd": round(total_stable_mcap, 0),
            "stablecoin_change_24h_usd": round(total_stable_mcap - prev_day_stable_mcap, 0),
            "stablecoin_change_7d_usd": round(stable_change_7d_usd, 0),
            "stablecoin_change_7d_pct": round(stable_change_7d_pct, 2),
            "dry_powder_signal": dry_powder_signal,
            "top_stablecoins": top_stables,
            "source": "DeFiLlama Public API",
        }

    async def get_full_telemetry(self, symbol: str = "BTC") -> Dict[str, Any]:
        btc, eth_gas, defi = await asyncio.gather(
            self.get_bitcoin_onchain(),
            self.get_ethereum_gas(),
            self.get_defi_and_stablecoin_liquidity(symbol),
            return_exceptions=True,
        )
        return {
            "symbol": normalize_base_symbol(symbol),
            "bitcoin": btc if isinstance(btc, dict) else {"available": False},
            "ethereum_gas": eth_gas if isinstance(eth_gas, dict) else {"available": False},
            "defi_liquidity": defi if isinstance(defi, dict) else {"available": False},
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }


onchain_telemetry_provider = OnChainTelemetryProvider()
