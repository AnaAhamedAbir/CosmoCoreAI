"""
Real Macroeconomic & Currency Liquidity Provider.
ZERO simulated/hardcoded fallback numbers.
Uses official public-apis sources:
- FRED (Federal Reserve Bank of St. Louis): Official US CPI, Fed Funds Rate, M2 Money Supply,
  10-Year Treasury Yield, Unemployment Rate, Nonfarm Payrolls.
  Supports FRED_API_KEY JSON API and automatically uses FRED's official public CSV feed
  (fredgraph.csv) when no key is configured!
- Frankfurter API (European Central Bank): Real FX rates to compute the live ICE DXY USD Index
  and 7-day USD strength trend (Crypto Headwind vs Tailwind).
- Live Economic Calendar: Finnhub Economic Calendar (if FINNHUB_API_KEY) + live ForexFactory feed.
"""

from __future__ import annotations

import asyncio
import csv
import io
import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import settings
from app.services.public_apis.http_cache import public_http

logger = logging.getLogger(__name__)


def _has_key(val: Optional[str]) -> bool:
    if not val:
        return False
    low = val.strip().lower()
    return bool(low) and not any(low.startswith(p) for p in ("your_", "placeholder", "<", "xxx"))


class MacroProvider:
    FRED_JSON_URL = "https://api.stlouisfed.org/fred/series/observations"
    FRED_CSV_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"
    FRANKFURTER_BASE = "https://api.frankfurter.app"
    MARKETSTACK_EOD_URL = "https://api.marketstack.com/v2/eod/latest"
    YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
    FINNHUB_CAL_URL = "https://finnhub.io/api/v1/calendar/economic"
    FF_CAL_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"

    async def _fetch_fred_series(
        self, series_id: str, limit: int = 15
    ) -> List[Tuple[str, float]]:
        """
        Fetch real FRED observations [(date_str, float_val), ...] ordered oldest -> newest.
        Uses official FRED JSON API when FRED_API_KEY is set, else official FRED public CSV.
        """
        if _has_key(settings.FRED_API_KEY):
            data = await public_http.fetch_json(
                self.FRED_JSON_URL,
                provider="fred",
                cache_key=f"public:fred:json:{series_id}",
                ttl_seconds=3600 * 6,
                params={
                    "series_id": series_id,
                    "api_key": settings.FRED_API_KEY,
                    "file_type": "json",
                    "sort_order": "desc",
                    "limit": limit,
                },
                timeout=10.0,
            )
            obs = data.get("observations") if isinstance(data, dict) else None
            if isinstance(obs, list) and obs:
                parsed: List[Tuple[str, float]] = []
                for row in reversed(obs):
                    val_str = str(row.get("value") or "").strip()
                    if val_str and val_str != ".":
                        try:
                            parsed.append((str(row.get("date")), float(val_str)))
                        except ValueError:
                            continue
                if parsed:
                    return parsed

        # Keyless official FRED CSV endpoint (fast 5s timeout so official govt backups run promptly if slow)
        cosd = (datetime.now(timezone.utc) - timedelta(days=560)).strftime("%Y-%m-%d")
        csv_text = await public_http.fetch_text(
            self.FRED_CSV_URL,
            provider="fred_csv",
            cache_key=f"public:fred:csv:{series_id}",
            ttl_seconds=3600 * 6,
            params={"id": series_id, "cosd": cosd},
            timeout=5.0,
        )
        if not csv_text:
            return []

        rows: List[Tuple[str, float]] = []
        reader = csv.reader(io.StringIO(csv_text))
        next(reader, None)  # skip header
        for r in reader:
            if len(r) < 2:
                continue
            d_str, v_str = r[0].strip(), r[1].strip()
            if not v_str or v_str == ".":
                continue
            try:
                rows.append((d_str, float(v_str)))
            except ValueError:
                continue
        return rows[-limit:]

    async def get_fred_benchmarks(self) -> Dict[str, Any]:
        """Fetch real Federal Reserve macro indicators and compute YoY / delta metrics."""
        series_ids = ("CPIAUCSL", "FEDFUNDS", "M2SL", "DGS10", "UNRATE", "PAYEMS")
        results = await asyncio.gather(
            *[self._fetch_fred_series(sid, limit=15) for sid in series_ids],
            return_exceptions=True,
        )
        data_map: Dict[str, List[Tuple[str, float]]] = {}
        for sid, res in zip(series_ids, results):
            if isinstance(res, list) and res:
                data_map[sid] = res

        indicators: List[Dict[str, Any]] = []
        summary: Dict[str, Any] = {}

        # 1. US CPI YoY (%)
        cpi = data_map.get("CPIAUCSL") or []
        if len(cpi) >= 13:
            latest_date, latest_val = cpi[-1]
            prev_month_date, prev_month_val = cpi[-2]
            yr_ago_val = cpi[-13][1]
            prev_yr_ago_val = cpi[-14][1] if len(cpi) >= 14 else yr_ago_val
            yoy = ((latest_val - yr_ago_val) / yr_ago_val) * 100.0
            prev_yoy = ((prev_month_val - prev_yr_ago_val) / prev_yr_ago_val) * 100.0
            mom = ((latest_val - prev_month_val) / prev_month_val) * 100.0
            summary["us_cpi_yoy"] = round(yoy, 2)
            summary["us_cpi_mom"] = round(mom, 2)
            indicators.append(
                {
                    "id": "CPIAUCSL",
                    "event": "USD Consumer Price Index (YoY)",
                    "actual": f"{yoy:.2f}%",
                    "forecast": f"{prev_yoy:.2f}%",
                    "previous": f"{prev_yoy:.2f}%",
                    "impact": "High",
                    "date": latest_date,
                    "status": "Published",
                    "source": "FRED (BLS)",
                    "value": round(yoy, 2),
                    "delta": round(yoy - prev_yoy, 2),
                }
            )
            indicators.append(
                {
                    "id": "CPIAUCSL_MOM",
                    "event": "USD Consumer Price Index (MoM)",
                    "actual": f"{mom:.2f}%",
                    "forecast": "--",
                    "previous": f"{((cpi[-2][1] - cpi[-3][1]) / cpi[-3][1] * 100.0):.2f}%"
                    if len(cpi) >= 3
                    else "--",
                    "impact": "High",
                    "date": latest_date,
                    "status": "Published",
                    "source": "FRED (BLS)",
                    "value": round(mom, 2),
                }
            )

        # 2. Federal Funds Rate (%)
        fed = data_map.get("FEDFUNDS") or []
        if fed:
            d, val = fed[-1]
            prev = fed[-2][1] if len(fed) >= 2 else val
            summary["fed_funds_rate"] = round(val, 2)
            indicators.append(
                {
                    "id": "FEDFUNDS",
                    "event": "USD Federal Funds Effective Rate",
                    "actual": f"{val:.2f}%",
                    "forecast": f"{prev:.2f}%",
                    "previous": f"{prev:.2f}%",
                    "impact": "High",
                    "date": d,
                    "status": "Published",
                    "source": "FRED (Federal Reserve)",
                    "value": round(val, 2),
                    "delta": round(val - prev, 2),
                }
            )

        # 3. US M2 Money Supply (Global Liquidity Proxy)
        m2 = data_map.get("M2SL") or []
        if len(m2) >= 2:
            d, val = m2[-1]
            prev = m2[-2][1]
            yoy_val = m2[-13][1] if len(m2) >= 13 else prev
            m2_yoy = ((val - yoy_val) / yoy_val) * 100.0 if yoy_val else 0.0
            summary["m2_supply_trillion"] = round(val / 1000.0, 2)
            summary["m2_yoy_pct"] = round(m2_yoy, 2)
            indicators.append(
                {
                    "id": "M2SL",
                    "event": "USD M2 Money Supply Liquidity (YoY)",
                    "actual": f"{m2_yoy:+.2f}%",
                    "forecast": f"${val / 1000.0:.2f}T",
                    "previous": f"${prev / 1000.0:.2f}T",
                    "impact": "High",
                    "date": d,
                    "status": "Published",
                    "source": "FRED (Federal Reserve)",
                    "value": round(m2_yoy, 2),
                    "raw_trillion": round(val / 1000.0, 2),
                }
            )

        # 4. 10-Year US Treasury Yield
        dgs10 = data_map.get("DGS10") or []
        if dgs10:
            d, val = dgs10[-1]
            prev = dgs10[-2][1] if len(dgs10) >= 2 else val
            summary["us_10y_yield"] = round(val, 2)
            indicators.append(
                {
                    "id": "DGS10",
                    "event": "USD 10-Year Treasury Yield",
                    "actual": f"{val:.2f}%",
                    "forecast": f"{prev:.2f}%",
                    "previous": f"{prev:.2f}%",
                    "impact": "High",
                    "date": d,
                    "status": "Published",
                    "source": "FRED (US Treasury)",
                    "value": round(val, 2),
                    "delta": round(val - prev, 2),
                }
            )

        # 5. US Unemployment Rate
        unrate = data_map.get("UNRATE") or []
        if unrate:
            d, val = unrate[-1]
            prev = unrate[-2][1] if len(unrate) >= 2 else val
            summary["us_unemployment"] = round(val, 2)
            indicators.append(
                {
                    "id": "UNRATE",
                    "event": "USD Unemployment Rate",
                    "actual": f"{val:.1f}%",
                    "forecast": f"{prev:.1f}%",
                    "previous": f"{prev:.1f}%",
                    "impact": "High",
                    "date": d,
                    "status": "Published",
                    "source": "FRED (BLS)",
                    "value": round(val, 1),
                    "delta": round(val - prev, 1),
                }
            )

        # 6. Nonfarm Payrolls (MoM Change in K)
        payems = data_map.get("PAYEMS") or []
        if len(payems) >= 3:
            d, latest = payems[-1]
            prev_m = payems[-2][1]
            prev_2m = payems[-3][1]
            nfp_curr = latest - prev_m
            nfp_prev = prev_m - prev_2m
            summary["us_nfp_k"] = round(nfp_curr, 0)
            indicators.append(
                {
                    "id": "PAYEMS",
                    "event": "USD Non-Farm Payrolls Change (NFP)",
                    "actual": f"{int(round(nfp_curr))}K",
                    "forecast": "--",
                    "previous": f"{int(round(nfp_prev))}K",
                    "impact": "High",
                    "date": d,
                    "status": "Published",
                    "source": "FRED (BLS)",
                    "value": round(nfp_curr, 0),
                }
            )

        # Keyless Official Government Backups (US Treasury Fiscal Data API + World Bank Open Data API)
        # Ensures 100% real government macro numbers even when FRED_API_KEY is unset and fredgraph.csv is slow.
        if not indicators:
            treasury_task = public_http.fetch_json(
                "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates",
                provider="us_treasury",
                cache_key="public:treasury:avg_interest_rates",
                ttl_seconds=3600 * 6,
                params={"sort": "-record_date", "page[size]": 25},
                timeout=8.0,
            )
            wb_cpi_task = public_http.fetch_json(
                "https://api.worldbank.org/v2/country/USA/indicator/FP.CPI.TOTL.ZG",
                provider="worldbank",
                cache_key="public:wb:usa_cpi",
                ttl_seconds=3600 * 12,
                params={"format": "json", "per_page": 5},
                timeout=8.0,
            )
            wb_unemp_task = public_http.fetch_json(
                "https://api.worldbank.org/v2/country/USA/indicator/SL.UEM.TOTL.ZS",
                provider="worldbank",
                cache_key="public:wb:usa_unemp",
                ttl_seconds=3600 * 12,
                params={"format": "json", "per_page": 5},
                timeout=8.0,
            )

            tr_res, wb_cpi, wb_unemp = await asyncio.gather(
                treasury_task, wb_cpi_task, wb_unemp_task, return_exceptions=True
            )

            if isinstance(tr_res, dict) and isinstance(tr_res.get("data"), list):
                by_sec: Dict[str, Dict[str, Any]] = {}
                for row in tr_res["data"]:
                    desc = str(row.get("security_desc") or "")
                    if desc and desc not in by_sec:
                        by_sec[desc] = row
                for sec_name, label, key_name in (
                    ("Treasury Notes", "USD Treasury Notes Avg Yield", "us_10y_yield"),
                    ("Treasury Bills", "USD Treasury Bills Rate (Fed Proxy)", "fed_funds_rate"),
                    ("Treasury Bonds", "USD Long-Term Treasury Bond Yield", None),
                ):
                    row = by_sec.get(sec_name)
                    if row and row.get("avg_interest_rate_amt"):
                        rate_val = float(row["avg_interest_rate_amt"])
                        if key_name:
                            summary[key_name] = round(rate_val, 2)
                        indicators.append(
                            {
                                "id": f"UST_{sec_name.replace(' ', '_')}",
                                "event": label,
                                "actual": f"{rate_val:.2f}%",
                                "forecast": "--",
                                "previous": "--",
                                "impact": "High",
                                "date": str(row.get("record_date") or ""),
                                "status": "Published",
                                "source": "US Treasury Fiscal Data API",
                                "value": round(rate_val, 2),
                            }
                        )

            if isinstance(wb_cpi, list) and len(wb_cpi) >= 2 and isinstance(wb_cpi[1], list):
                valid_cpi = [r for r in wb_cpi[1] if r.get("value") is not None]
                if valid_cpi:
                    latest_val = float(valid_cpi[0]["value"])
                    prev_val = float(valid_cpi[1]["value"]) if len(valid_cpi) > 1 else latest_val
                    summary["us_cpi_yoy"] = round(latest_val, 2)
                    indicators.append(
                        {
                            "id": "WB_US_CPI",
                            "event": "USD Consumer Price Inflation (Annual %)",
                            "actual": f"{latest_val:.2f}%",
                            "forecast": f"{prev_val:.2f}%",
                            "previous": f"{prev_val:.2f}%",
                            "impact": "High",
                            "date": str(valid_cpi[0].get("date") or ""),
                            "status": "Published",
                            "source": "World Bank Open Data",
                            "value": round(latest_val, 2),
                        }
                    )

            if isinstance(wb_unemp, list) and len(wb_unemp) >= 2 and isinstance(wb_unemp[1], list):
                valid_u = [r for r in wb_unemp[1] if r.get("value") is not None]
                if valid_u:
                    latest_val = float(valid_u[0]["value"])
                    prev_val = float(valid_u[1]["value"]) if len(valid_u) > 1 else latest_val
                    summary["us_unemployment"] = round(latest_val, 2)
                    indicators.append(
                        {
                            "id": "WB_US_UNEMP",
                            "event": "USD Unemployment Rate (%)",
                            "actual": f"{latest_val:.1f}%",
                            "forecast": f"{prev_val:.1f}%",
                            "previous": f"{prev_val:.1f}%",
                            "impact": "High",
                            "date": str(valid_u[0].get("date") or ""),
                            "status": "Published",
                            "source": "World Bank Open Data",
                            "value": round(latest_val, 1),
                        }
                    )

        return {
            "indicators": indicators,
            "summary": summary,
            "source": "FRED / US Treasury / World Bank Official Data",
        }

    async def get_dxy_fx_proxy(self) -> Dict[str, Any]:
        """
        Fetch real ECB FX rates via Frankfurter API (100% free, keyless) and compute
        the official ICE US Dollar Index (DXY) basket formula:
        DXY = 50.14348112 * EURUSD^-0.576 * USDJPY^0.136 * GBPUSD^-0.119 * USDCAD^0.091 * USDSEK^0.042 * USDCHF^0.036
        """
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        week_ago_str = (datetime.now(timezone.utc) - timedelta(days=10)).strftime("%Y-%m-%d")
        symbols = "EUR,JPY,GBP,CAD,SEK,CHF"

        data = await public_http.fetch_json(
            f"{self.FRANKFURTER_BASE}/{week_ago_str}..{today_str}",
            provider="frankfurter",
            cache_key="public:frankfurter:dxy_basket",
            ttl_seconds=1800,
            params={"from": "USD", "to": symbols},
            timeout=10.0,
        )
        if not isinstance(data, dict) or not isinstance(data.get("rates"), dict):
            return {"available": False, "source": "Frankfurter ECB"}

        rates_by_date = sorted(data["rates"].items(), key=lambda kv: kv[0])
        if not rates_by_date:
            return {"available": False, "source": "Frankfurter ECB"}

        def _calc_dxy(r: Dict[str, float]) -> Optional[float]:
            try:
                # Frankfurter base=USD gives USD->EUR, so EURUSD = 1 / r["EUR"], GBPUSD = 1 / r["GBP"]
                eur_usd = 1.0 / float(r["EUR"])
                gbp_usd = 1.0 / float(r["GBP"])
                usd_jpy = float(r["JPY"])
                usd_cad = float(r["CAD"])
                usd_sek = float(r["SEK"])
                usd_chf = float(r["CHF"])
                return (
                    50.14348112
                    * math.pow(eur_usd, -0.576)
                    * math.pow(usd_jpy, 0.136)
                    * math.pow(gbp_usd, -0.119)
                    * math.pow(usd_cad, 0.091)
                    * math.pow(usd_sek, 0.042)
                    * math.pow(usd_chf, 0.036)
                )
            except Exception:
                return None

        latest_date, latest_rates = rates_by_date[-1]
        prev_rates = rates_by_date[0][1]
        dxy_now = _calc_dxy(latest_rates)
        dxy_prev = _calc_dxy(prev_rates)
        if dxy_now is None:
            return {"available": False, "source": "Frankfurter ECB"}

        change_7d_pct = ((dxy_now - dxy_prev) / dxy_prev) * 100.0 if dxy_prev else 0.0
        # Weakening USD is historically a crypto tailwind; strengthening USD is a headwind
        crypto_impact = (
            "Crypto Tailwind (USD Weakening)"
            if change_7d_pct < -0.25
            else "Crypto Headwind (USD Strengthening)"
            if change_7d_pct > 0.25
            else "Neutral USD Regime"
        )

        return {
            "available": True,
            "dxy": round(dxy_now, 2),
            "change_7d_pct": round(change_7d_pct, 2),
            "eur_usd": round(1.0 / float(latest_rates["EUR"]), 4),
            "usd_jpy": round(float(latest_rates["JPY"]), 2),
            "gbp_usd": round(1.0 / float(latest_rates["GBP"]), 4),
            "crypto_impact": crypto_impact,
            "as_of": latest_date,
            "source": "Frankfurter (ECB Official FX)",
        }

    async def get_live_calendar_events(self) -> List[Dict[str, Any]]:
        """
        Fetch live upcoming/recent economic calendar events:
        1. Finnhub Economic Calendar (if FINNHUB_API_KEY configured)
        2. Live weekly calendar feed (nfs.faireconomy.media) with Redis caching + cooldown
        Returns empty list if both unavailable (never fake hardcoded events).
        """
        events: List[Dict[str, Any]] = []

        if _has_key(settings.FINNHUB_API_KEY):
            now = datetime.now(timezone.utc)
            frm = (now - timedelta(days=2)).strftime("%Y-%m-%d")
            to = (now + timedelta(days=7)).strftime("%Y-%m-%d")
            fh = await public_http.fetch_json(
                self.FINNHUB_CAL_URL,
                provider="finnhub_cal",
                cache_key=f"public:finnhub:cal:{frm}:{to}",
                ttl_seconds=1800,
                params={"from": frm, "to": to, "token": settings.FINNHUB_API_KEY},
                timeout=8.0,
            )
            cal_list = fh.get("economicCalendar") if isinstance(fh, dict) else None
            if isinstance(cal_list, list):
                for item in cal_list:
                    country = str(item.get("country") or "").upper()
                    impact_raw = str(item.get("impact") or "").lower()
                    if country not in {"US", "EU", "GB", "JP", "CN"}:
                        continue
                    if impact_raw not in {"high", "medium", "3", "2"}:
                        continue
                    impact = "High" if impact_raw in {"high", "3"} else "Medium"
                    actual = item.get("actual")
                    events.append(
                        {
                            "event": f"{country} {item.get('event') or 'Macro Release'}",
                            "actual": f"{actual}{item.get('unit') or ''}" if actual is not None else None,
                            "forecast": f"{item.get('estimate')}{item.get('unit') or ''}"
                            if item.get("estimate") is not None
                            else "--",
                            "previous": f"{item.get('prev')}{item.get('unit') or ''}"
                            if item.get("prev") is not None
                            else "--",
                            "impact": impact,
                            "date": str(item.get("time") or ""),
                            "status": "Published" if actual is not None else "Upcoming",
                            "source": "Finnhub Economic Calendar",
                        }
                    )
                if events:
                    return events[:12]

        # Live weekly public feed (cached 30 min, 10 min backoff on 429)
        ff = await public_http.fetch_json(
            self.FF_CAL_URL,
            provider="faireconomy",
            cache_key="public:ff:weekly_calendar",
            ttl_seconds=1800,
            timeout=6.0,
            cooldown_on_429=600,
        )
        if isinstance(ff, list):
            relevant_fiat = {"USD", "EUR", "GBP", "JPY", "CNY"}
            now_utc = datetime.now(timezone.utc)
            for item in ff:
                if item.get("country") in relevant_fiat and item.get("impact") in ("High", "Medium"):
                    date_str = item.get("date", "")
                    status = "Upcoming"
                    formatted_date = date_str
                    if date_str:
                        try:
                            dt = datetime.fromisoformat(date_str)
                            if dt.tzinfo is None:
                                dt = dt.replace(tzinfo=timezone.utc)
                            formatted_date = dt.strftime("%Y-%m-%d %H:%M UTC")
                            if dt < now_utc:
                                status = "Published"
                        except Exception:
                            pass
                    country_code = item.get("country", "")
                    raw_title = item.get("title", "Macro Event")
                    title = (
                        f"{country_code} {raw_title}"
                        if country_code and not raw_title.startswith(country_code)
                        else raw_title
                    )
                    events.append(
                        {
                            "event": title,
                            "actual": item.get("actual") or None,
                            "forecast": item.get("forecast") or "--",
                            "previous": item.get("previous") or "--",
                            "impact": item.get("impact", "Medium"),
                            "date": formatted_date,
                            "status": status,
                            "source": "Weekly Economic Calendar",
                        }
                    )
            return events[:12]

        return []

    async def _fetch_tradfi_yahoo_fallback(
        self, label_map: Dict[str, str]
    ) -> Dict[str, Any]:
        """
        Real live/EOD fallback via Yahoo Finance v8 public chart API (cached 15m in Redis)
        when Marketstack is unconfigured or hits its monthly usage quota.
        """
        symbols = list(label_map.keys())

        async def _fetch_one(sym: str) -> Optional[Dict[str, Any]]:
            data = await public_http.fetch_json(
                self.YAHOO_CHART_URL.format(symbol=sym),
                provider="yahoo_finance",
                cache_key=f"public:yahoo:tradfi:{sym}",
                ttl_seconds=900,
                params={"interval": "1d", "range": "5d"},
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
                timeout=10.0,
            )
            try:
                result = (data or {}).get("chart", {}).get("result", [])[0]
                timestamps = result.get("timestamp") or []
                quote = (result.get("indicators", {}).get("quote") or [{}])[0]
                closes = quote.get("close") or []
                opens = quote.get("open") or []
                highs = quote.get("high") or []
                lows = quote.get("low") or []
                vols = quote.get("volume") or []
                # Pick latest non-null close entry
                idx = None
                for i in range(len(closes) - 1, -1, -1):
                    if closes[i] is not None and float(closes[i]) > 0:
                        idx = i
                        break
                if idx is None:
                    return None
                close_p = float(closes[idx])
                open_p = float(opens[idx]) if idx < len(opens) and opens[idx] is not None else close_p
                high_p = float(highs[idx]) if idx < len(highs) and highs[idx] is not None else close_p
                low_p = float(lows[idx]) if idx < len(lows) and lows[idx] is not None else close_p
                vol = int(float(vols[idx])) if idx < len(vols) and vols[idx] is not None else 0
                ts = timestamps[idx] if idx < len(timestamps) else None
                date_str = (
                    datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")
                    if ts
                    else datetime.now(timezone.utc).strftime("%Y-%m-%d")
                )
                day_chg_pct = ((close_p - open_p) / open_p) * 100.0 if open_p > 0 else 0.0
                return {
                    "symbol": sym,
                    "name": label_map.get(sym, sym),
                    "close": round(close_p, 2),
                    "open": round(open_p, 2),
                    "high": round(high_p, 2),
                    "low": round(low_p, 2),
                    "change_pct": round(day_chg_pct, 2),
                    "volume": vol,
                    "date": date_str,
                }
            except Exception:
                return None

        results = await asyncio.gather(*(_fetch_one(s) for s in symbols), return_exceptions=True)
        tickers = [r for r in results if isinstance(r, dict)]
        return {
            "available": bool(tickers),
            "tickers": tickers,
            "source": "Yahoo Finance EOD",
        }

    async def get_tradfi_equities(self) -> Dict[str, Any]:
        """
        Fetch real TradFi Risk-On / Crypto-Proxy Equity Benchmarks (SPY, QQQ, GLD, COIN)
        via Marketstack v2 HTTPS API (cached 6h in Redis to preserve monthly quota),
        with automatic Yahoo Finance EOD fallback if Marketstack quota is exhausted.
        """
        label_map = {
            "SPY": "S&P 500 ETF",
            "QQQ": "NASDAQ-100 ETF",
            "GLD": "Gold ETF",
            "COIN": "Coinbase (Crypto Proxy)",
        }

        rows = None
        if _has_key(settings.MARKETSTACK_API_KEY):
            data = await public_http.fetch_json(
                self.MARKETSTACK_EOD_URL,
                provider="marketstack",
                cache_key="public:marketstack:tradfi_eod",
                ttl_seconds=3600 * 6,
                params={
                    "access_key": settings.MARKETSTACK_API_KEY,
                    "symbols": "SPY,QQQ,GLD,COIN",
                },
                timeout=10.0,
            )
            rows = data.get("data") if isinstance(data, dict) else None

        if not isinstance(rows, list) or not rows:
            return await self._fetch_tradfi_yahoo_fallback(label_map)

        tickers: List[Dict[str, Any]] = []
        for row in rows:
            sym = str(row.get("symbol") or "").upper()
            open_p = float(row.get("open") or 0)
            close_p = float(row.get("close") or 0)
            if not sym or close_p <= 0:
                continue
            day_chg_pct = ((close_p - open_p) / open_p) * 100.0 if open_p > 0 else 0.0
            tickers.append(
                {
                    "symbol": sym,
                    "name": label_map.get(sym, sym),
                    "close": round(close_p, 2),
                    "open": round(open_p, 2),
                    "high": round(float(row.get("high") or close_p), 2),
                    "low": round(float(row.get("low") or close_p), 2),
                    "change_pct": round(day_chg_pct, 2),
                    "volume": int(float(row.get("volume") or 0)),
                    "date": str(row.get("date") or "")[:10],
                }
            )

        # Preserve display order SPY -> QQQ -> GLD -> COIN
        order = {"SPY": 0, "QQQ": 1, "GLD": 2, "COIN": 3}
        tickers.sort(key=lambda x: order.get(x["symbol"], 99))

        return {
            "available": bool(tickers),
            "tickers": tickers,
            "source": "Marketstack v2 EOD",
        }

    async def get_macro_intelligence(self) -> Dict[str, Any]:
        """
        Full institutional macro payload combining:
        - FRED Official Benchmarks (CPI, Fed Funds, M2 Liquidity, 10Y Yield, Unemployment, NFP)
        - Frankfurter ECB DXY Index & Crypto Liquidity Impact
        - Marketstack TradFi Benchmarks (SPY, QQQ, GLD, COIN)
        - Live Economic Calendar Events
        - Computed Crypto Macro Regime (Risk-On / Neutral / Risk-Off)
        """
        fred_res, dxy_res, cal_res, tradfi_res = await asyncio.gather(
            self.get_fred_benchmarks(),
            self.get_dxy_fx_proxy(),
            self.get_live_calendar_events(),
            self.get_tradfi_equities(),
            return_exceptions=True,
        )

        fred_data = fred_res if isinstance(fred_res, dict) else {"indicators": [], "summary": {}}
        dxy_data = dxy_res if isinstance(dxy_res, dict) else {"available": False}
        cal_events = cal_res if isinstance(cal_res, list) else []
        tradfi_data = tradfi_res if isinstance(tradfi_res, dict) else {"available": False, "tickers": []}

        # Compute Risk-On / Risk-Off score from real macro drivers
        score = 0
        summary = fred_data.get("summary") or {}
        m2_yoy = summary.get("m2_yoy_pct")
        if m2_yoy is not None:
            score += 1 if m2_yoy > 1.5 else (-1 if m2_yoy < -0.5 else 0)
        dxy_chg = dxy_data.get("change_7d_pct") if dxy_data.get("available") else None
        if dxy_chg is not None:
            score += 1 if dxy_chg < -0.25 else (-1 if dxy_chg > 0.25 else 0)
        cpi_yoy = summary.get("us_cpi_yoy")
        if cpi_yoy is not None:
            score += 1 if cpi_yoy <= 2.7 else (-1 if cpi_yoy >= 3.4 else 0)
        yield_10y = summary.get("us_10y_yield")
        if yield_10y is not None:
            score += 1 if yield_10y < 4.1 else (-1 if yield_10y > 4.65 else 0)

        if score >= 2:
            regime = "RISK-ON (LIQUIDITY TAILWIND)"
            regime_tone = "emerald"
        elif score <= -2:
            regime = "RISK-OFF (TIGHTENING HEADWIND)"
            regime_tone = "rose"
        else:
            regime = "BALANCED MACRO REGIME"
            regime_tone = "amber"

        # Merge upcoming live calendar events first, then official FRED benchmarks
        combined_events = list(cal_events)
        existing_titles = {e["event"].lower() for e in combined_events}
        for ind in fred_data.get("indicators") or []:
            if ind["event"].lower() not in existing_titles:
                combined_events.append(ind)

        sources_used = []
        if fred_data.get("indicators"):
            sources_used.append("FRED (Federal Reserve)")
        if dxy_data.get("available"):
            sources_used.append("Frankfurter (ECB FX / DXY)")
        if tradfi_data.get("available"):
            tradfi_src = tradfi_data.get("source") or "Marketstack"
            sources_used.append(f"{tradfi_src} (SPY/QQQ/GLD/COIN)")
        if cal_events:
            sources_used.append(cal_events[0].get("source", "Live Calendar"))

        return {
            "regime": regime,
            "regime_tone": regime_tone,
            "regime_score": score,
            "fred_summary": summary,
            "dxy": dxy_data,
            "tradfi_equities": tradfi_data,
            "events": combined_events[:18],
            "sources": sources_used,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }


macro_provider = MacroProvider()
