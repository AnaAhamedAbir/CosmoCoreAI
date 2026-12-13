"""
Multi-Chain On-Chain Telemetry & Exchange Depth Service.
Combines:
1. Real CEX Orderbook Resting Liquidity Depth (Binance Spot/USDT Bids vs Asks)
2. Real Multi-Chain On-Chain Telemetry via public-apis providers:
   - Bitcoin Mempool, Fees, Hashrate & 24h Volume (Blockchain.com + Mempool.space)
   - Ethereum Gas Oracle (Etherscan / Beaconcha.in)
   - Multi-Chain DeFi TVL & Global Stablecoin Dry Powder (DeFiLlama)
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Dict

from app.services.public_apis.crypto_market_provider import normalize_base_symbol
from app.services.public_apis.onchain_provider import onchain_telemetry_provider


class OnChainService:
    def calculate_pressure(self, inflow: float, outflow: float) -> str:
        """Determines orderbook/liquidity pressure based on sell-side vs buy-side resting depth."""
        if inflow > outflow * 1.05:
            return "High Sell Pressure"
        elif outflow > inflow * 1.05:
            return "Strong Buying Pressure"
        return "Balanced Flow"

    async def _fetch_cex_depth(self, symbol: str) -> Dict[str, Any]:
        import ccxt.async_support as ccxt

        ccxt_symbol = symbol if "/" in symbol else f"{symbol}/USDT"
        exchange = None
        try:
            exchange = ccxt.binance()
            orderbook = await exchange.fetch_order_book(ccxt_symbol, limit=100)
            total_bids_base = sum(amount for _, amount in orderbook["bids"])
            total_asks_base = sum(amount for _, amount in orderbook["asks"])
            best_bid = orderbook["bids"][0][0] if orderbook["bids"] else 0

            # Resting asks = sell-side wall (inflow/sell pressure); resting bids = buy-side support (outflow/buy pressure)
            sell_wall_m = (total_asks_base * best_bid) / 1_000_000
            buy_wall_m = (total_bids_base * best_bid) / 1_000_000
            status = self.calculate_pressure(sell_wall_m, buy_wall_m)

            return {
                "symbol": normalize_base_symbol(ccxt_symbol),
                "exchange_inflow_volume": round(sell_wall_m, 2),
                "exchange_outflow_volume": round(buy_wall_m, 2),
                "net_flow_status": status,
                "depth_source": "Binance L2 Orderbook Depth (100 Levels)",
            }
        except Exception as e:
            print(f"Error fetching real liquidity orderbook: {e}")
            return {
                "symbol": normalize_base_symbol(symbol),
                "exchange_inflow_volume": 0.0,
                "exchange_outflow_volume": 0.0,
                "net_flow_status": "Balanced Flow",
                "depth_source": "Unavailable",
            }
        finally:
            if exchange:
                await exchange.close()

    async def get_latest_metrics(self, symbol: str) -> Dict[str, Any]:
        """
        Return combined CEX liquidity depth + REAL multi-chain on-chain telemetry
        (Bitcoin Blockchain.com/Mempool.space, ETH Gas, DeFiLlama Chain TVL & Stablecoin Flows).
        """
        base = normalize_base_symbol(symbol)
        depth_res, telemetry_res = await asyncio.gather(
            self._fetch_cex_depth(symbol),
            onchain_telemetry_provider.get_full_telemetry(base),
            return_exceptions=True,
        )

        depth = (
            depth_res
            if isinstance(depth_res, dict)
            else {
                "symbol": base,
                "exchange_inflow_volume": 0.0,
                "exchange_outflow_volume": 0.0,
                "net_flow_status": "Balanced Flow",
            }
        )
        telemetry = telemetry_res if isinstance(telemetry_res, dict) else {}

        return {
            **depth,
            "telemetry": telemetry,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    async def get_telemetry_only(self, symbol: str) -> Dict[str, Any]:
        return await onchain_telemetry_provider.get_full_telemetry(symbol)


on_chain_service = OnChainService()
