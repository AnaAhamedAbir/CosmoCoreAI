"""
Real Macroeconomic Data Service (ZERO Simulated / Hardcoded Fallbacks).
Powered by modular public-apis providers:
- FRED (Federal Reserve Bank of St. Louis) — CPI, Fed Funds Rate, M2 Money Supply, 10Y Treasury, Unemployment, NFP
- Frankfurter (ECB Official FX) — Real ICE DXY USD Strength Index & 7d trend
- Live Economic Calendar — Finnhub (if keyed) + Live Weekly Calendar Feed
"""

from __future__ import annotations

import asyncio
from typing import Any, Dict, List

from app.services.public_apis.macro_provider import macro_provider


class EconomicDataService:
    async def get_latest_indicators_async(self) -> List[Dict[str, Any]]:
        """Return merged list of real upcoming calendar releases + official FRED macro benchmarks."""
        intel = await macro_provider.get_macro_intelligence()
        return intel.get("events", [])

    def get_latest_indicators(self) -> List[Dict[str, Any]]:
        """
        Backward-compatible synchronous wrapper for legacy sync callers
        (e.g., alternative_data_fetcher, forex_ml_training_engine).
        """
        try:
            loop = asyncio.get_running_loop()
            # If called from inside an active loop, run in a separate thread
            import concurrent.futures

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                return pool.submit(asyncio.run, self.get_latest_indicators_async()).result(timeout=15)
        except RuntimeError:
            return asyncio.run(self.get_latest_indicators_async())

    async def get_macro_intelligence(self) -> Dict[str, Any]:
        """Return full institutional macro intelligence payload (FRED + DXY + Regime + Events)."""
        return await macro_provider.get_macro_intelligence()


economic_service = EconomicDataService()
