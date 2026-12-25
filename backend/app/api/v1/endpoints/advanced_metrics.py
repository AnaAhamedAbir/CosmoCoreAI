from fastapi import APIRouter, Depends, HTTPException, Query
from typing import List, Dict, Any, Optional
import json
import logging
from app import models
from app.api.deps import get_optional_current_user
from app.core.plans import PLAN_CATALOG, resolve_user_plan_tier
from app.core.rate_limiter import rate_limit_by_ip
from app.core.redis import redis_manager
from app.services.advanced_metrics_service import advanced_metrics_service
from app.services.smart_sr_service import detect_smart_sr_with_meta
from app.services.trading_zone_service import detect_trading_zone_with_meta
from app.services.market_depth_service import market_depth_service

router = APIRouter()
logger = logging.getLogger(__name__)

@router.get(
    "/tpo",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_tpo", max_requests=90, window_seconds=60))],
)
async def get_tpo_profile(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    interval: str = Query("5m", description="Chart interval"),
    limit: int = Query(200, ge=20, le=1500, description="Candle lookback limit"),
    scope: str = Query("rolling", description="Profile scope: rolling | session"),
    tick_mult: float = Query(0.0, ge=0.0, le=25.0, description="Adaptive tick multiplier (0 = auto)"),
    mode: str = Query("composite", description="Display mode: composite | sessions"),
    session_tz: str = Query("utc", description="Session anchor: utc | ny | london | asia"),
    sessions_count: int = Query(4, ge=2, le=5, description="Number of split sessions"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get institutional TPO Market Profile (Split Sessions, nPOC, VA Migration) with SaaS tier enforcement."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "tpo_profile_pro_enabled", False))

        req_scope = str(scope or "rolling").strip().lower()
        req_mode = str(mode or "composite").strip().lower()
        req_tz = str(session_tz or "utc").strip().lower()

        eff_scope = req_scope if (pro_unlocked and req_scope in ("rolling", "session")) else "rolling"
        eff_mode = req_mode if (pro_unlocked and req_mode in ("composite", "sessions")) else "composite"
        eff_tz = req_tz if (pro_unlocked and req_tz in ("utc", "ny", "london", "asia")) else "utc"
        eff_tick_mult = tick_mult if pro_unlocked else 0.0
        eff_sessions_count = sessions_count if pro_unlocked else 2

        entitlement_notice = None
        if not pro_unlocked and (
            req_mode == "sessions"
            or req_scope == "session"
            or req_tz != "utc"
            or tick_mult > 0
        ):
            entitlement_notice = (
                "Pro plan required for Multi-Session Split TPO, Session Anchors, Custom Tick & Naked POCs."
            )

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)

        cache_key = (
            f"adv_tpo:{internal_ex}:{norm_sym}:{interval}:{limit}:"
            f"{eff_scope}:{eff_mode}:{eff_tz}:{eff_sessions_count}:{eff_tick_mult:.4g}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await advanced_metrics_service.calculate_tpo_profile_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            interval=interval,
            limit=limit,
            scope=eff_scope,
            tick_mult=eff_tick_mult,
            mode=eff_mode,
            session_tz=eff_tz,
            sessions_count=eff_sessions_count,
            include_sessions=pro_unlocked,
            include_naked_pocs=pro_unlocked,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": {
                "tick_size": result.get("tick_size", 0.0),
                "tpo": result.get("tpo", []),
                "sessions": result.get("sessions", []) if pro_unlocked else [],
            },
            "meta": meta,
        }
        if redis:
            try:
                await redis.setex(cache_key, 2, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to calculate TPO for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get(
    "/delta-profile",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_delta_profile", max_requests=90, window_seconds=60))],
)
async def get_delta_profile(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    interval: str = Query("5m", description="Chart interval"),
    limit: int = Query(1000, ge=50, le=5000, description="Fallback trade limit"),
    candles: int = Query(120, ge=10, le=300, description="Recorded footprint candles window"),
    tick_step: float = Query(0.0, ge=0.0, description="Custom tick cluster size (0 = auto)"),
    tick_mult: float = Query(0.0, ge=0.0, le=25.0, description="Adaptive tick multiplier (0 = auto)"),
    scope: str = Query("rolling", description="Profile scope: rolling | session | visible"),
    from_ts: Optional[int] = Query(None, description="Visible range start Unix timestamp (seconds)"),
    until_ts: Optional[int] = Query(None, description="Visible range end Unix timestamp (seconds)"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get Delta Profile (Bid-Ask volume per price level) with SaaS tier entitlement enforcement."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "delta_profile_pro_enabled", False))

        eff_scope = scope if (pro_unlocked and scope in ("rolling", "session", "visible")) else "rolling"
        eff_tick_step = tick_step if pro_unlocked else 0.0
        eff_tick_mult = tick_mult if pro_unlocked else 0.0
        eff_from = from_ts if (pro_unlocked and eff_scope == "visible") else None
        eff_until = until_ts if (pro_unlocked and eff_scope == "visible") else None
        entitlement_notice = None
        if not pro_unlocked and (scope in ("session", "visible") or tick_step > 0 or tick_mult > 0):
            entitlement_notice = "Pro plan required for Visible/Session Delta Profile & Custom Tick Grouping. Showing Rolling Auto view."

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)
        from_bucket = (int(eff_from) // 30) * 30 if eff_from else 0
        until_bucket = (int(eff_until) // 30) * 30 if eff_until else 0
        cache_key = (
            f"adv_delta_profile:{internal_ex}:{norm_sym}:{interval}:{candles}:"
            f"{eff_scope}:{from_bucket}:{until_bucket}:{eff_tick_step:.8g}:{eff_tick_mult:.4g}:{limit}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await advanced_metrics_service.calculate_delta_profile_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            interval=interval,
            limit=limit,
            candles=candles,
            tick_step=eff_tick_step,
            tick_mult=eff_tick_mult,
            scope=eff_scope,
            from_ts=eff_from,
            until_ts=eff_until,
            include_developing_dpoc=pro_unlocked,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": result.get("rows", []),
            "meta": meta,
        }
        if redis:
            try:
                await redis.setex(cache_key, 2, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to calculate Delta Profile for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get(
    "/trade-bubbles",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_trade_bubbles", max_requests=90, window_seconds=60))],
)
async def get_trade_bubbles(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    interval: str = Query("5m", description="Chart interval"),
    limit: int = Query(1000, ge=50, le=5000, description="Trade lookback limit"),
    percentile: float = Query(95.0, ge=80.0, le=99.5, description="Block trade percentile threshold"),
    min_notional_usd: float = Query(0.0, ge=0.0, description="Minimum USD notional filter (0 = percentile only)"),
    cluster_sweeps: bool = Query(True, description="Cluster simultaneous same-level whale fills"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get institutional Block Trades & Whale Sweeps with SaaS tier enforcement."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "trade_bubbles_pro_enabled", False))

        eff_pct = percentile if pro_unlocked else 95.0
        eff_min_notional = min_notional_usd if pro_unlocked else 0.0
        eff_cluster = bool(cluster_sweeps) if pro_unlocked else True
        eff_max_bubbles = 80 if pro_unlocked else 20
        entitlement_notice = None
        if not pro_unlocked and (abs(percentile - 95.0) > 0.2 or min_notional_usd > 0 or not cluster_sweeps):
            entitlement_notice = "Pro plan required for custom Percentile, Min $USD Notional & Sweep Controls."

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)
        cache_key = (
            f"adv_trade_bubbles:{internal_ex}:{norm_sym}:{interval}:{limit}:"
            f"{eff_pct:.1f}:{eff_min_notional:.0f}:{int(eff_cluster)}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await advanced_metrics_service.calculate_trade_bubbles_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            interval=interval,
            limit=limit,
            percentile=eff_pct,
            min_notional_usd=eff_min_notional,
            cluster_sweeps=eff_cluster,
            max_bubbles=eff_max_bubbles,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": result.get("rows", []),
            "meta": meta,
        }
        if redis:
            try:
                await redis.setex(cache_key, 2, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to calculate Trade Bubbles for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get(
    "/oib-oscillator",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_oib_oscillator", max_requests=120, window_seconds=60))],
)
async def get_oib_oscillator(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    depth_band: str = Query("top10", description="Depth band: top10 | top25 | full"),
    weighted: bool = Query(True, description="Apply exponential bps-distance weighting"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get multi-band Order Book Imbalance (OIB) Oscillator with SaaS tier enforcement."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "oib_oscillator_pro_enabled", False))

        req_band = str(depth_band or "top10").strip().lower()
        eff_band = req_band if (pro_unlocked and req_band in ("top10", "top25", "full")) else "top25"
        eff_weighted = bool(weighted) if pro_unlocked else False
        entitlement_notice = None
        if not pro_unlocked and (req_band != "top25" or weighted):
            entitlement_notice = "Pro plan required for Top-10 BBO / Full-Book Distance-Weighted OIB, EMA & Bot Sync."

        result = await advanced_metrics_service.calculate_oib_oscillator_with_meta(
            symbol=symbol,
            exchange_id=exchange,
            depth_band=eff_band,
            weighted=eff_weighted,
        )
        data = dict(result.get("data") or {})
        meta = dict(result.get("meta") or {})
        if not pro_unlocked and isinstance(data.get("history"), list):
            data["history"] = data["history"][-40:]
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        return {"status": "success", "data": data, "meta": meta}
    except Exception as e:
        logger.error(f"Failed to calculate OIB for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))
@router.get(
    "/spoofing",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_spoofing", max_requests=90, window_seconds=60))],
)
async def get_spoofing(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    depth_limit: int = Query(200, ge=20, le=500, description="Orderbook depth levels to scan"),
    min_notional_usd: float = Query(0.0, ge=0.0, description="Minimum USD notional floor (0 = adaptive)"),
    max_lifetime_sec: float = Query(8.0, ge=1.0, le=60.0, description="Max lifetime threshold (seconds) for fast-pull spoofs"),
    detect_layering: bool = Query(True, description="Detect staircase layering spoofs"),
    mode: str = Query("all", description="Filter mode: all | pulled | active"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "spoofing_detection_pro_enabled", False))

        eff_min_notional = min_notional_usd if pro_unlocked else 0.0
        eff_max_lifetime = max_lifetime_sec if pro_unlocked else 8.0
        eff_layering = bool(detect_layering) if pro_unlocked else False
        eff_mode = mode if (pro_unlocked and mode in ("all", "pulled", "active")) else "all"
        eff_max_rows = 35 if pro_unlocked else 8

        entitlement_notice = None
        if not pro_unlocked and (
            min_notional_usd > 0
            or abs(max_lifetime_sec - 8.0) > 0.2
            or mode in ("pulled", "active")
            or detect_layering
        ):
            entitlement_notice = "Pro plan required for custom $USD Notional, Pull Window, Layering & Bot Sync."

        result = await advanced_metrics_service.detect_spoofing_with_meta(
            symbol=symbol,
            exchange_id=exchange,
            depth_limit=depth_limit,
            min_notional_usd=eff_min_notional,
            max_lifetime_sec=eff_max_lifetime,
            detect_layering=eff_layering,
            view_mode=eff_mode,
            max_rows=eff_max_rows,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        return {
            "status": "success",
            "data": result.get("rows", []),
            "meta": meta,
        }
    except Exception as e:
        logger.error(f"Failed to detect spoofing for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get(
    "/anchored-vwap",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_anchored_vwap", max_requests=90, window_seconds=60))],
)
async def get_anchored_vwap(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    interval: str = Query("5m", description="Chart interval"),
    limit: int = Query(300, ge=30, le=1500, description="Candle lookback"),
    anchor_mode: str = Query("daily", description="Anchor mode: daily | weekly | swing_high | swing_low | volume_spike | custom"),
    anchor_time: Optional[int] = Query(None, description="Custom anchor Unix timestamp (seconds)"),
    sd_mult1: float = Query(1.0, ge=0.2, le=4.0, description="Inner standard deviation band multiplier"),
    sd_mult2: float = Query(2.0, ge=0.5, le=6.0, description="Outer standard deviation band multiplier"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get institutional Anchored VWAP + SD Bands + Z-Score with SaaS tier enforcement."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "anchored_vwap_pro_enabled", False))

        req_mode = str(anchor_mode or "daily").strip().lower()
        eff_mode = req_mode if (pro_unlocked and req_mode in ("daily", "weekly", "swing_high", "swing_low", "volume_spike", "custom")) else "daily"
        eff_anchor_time = anchor_time if (pro_unlocked and eff_mode == "custom") else None
        eff_sd1 = sd_mult1 if pro_unlocked else 1.0
        eff_sd2 = sd_mult2 if pro_unlocked else 2.0

        entitlement_notice = None
        if not pro_unlocked and req_mode != "daily":
            entitlement_notice = "Pro plan required for Weekly, Swing High/Low, Volume Spike & Click-to-Pin Anchored VWAP."

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)
        cache_key = (
            f"adv_avwap:{internal_ex}:{norm_sym}:{interval}:{limit}:"
            f"{eff_mode}:{eff_anchor_time or 0}:{eff_sd1:.2f}:{eff_sd2:.2f}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await advanced_metrics_service.calculate_anchored_vwap_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            anchor_timeframe=interval,
            limit=limit,
            anchor_mode=eff_mode,
            anchor_time=eff_anchor_time,
            sd_mult1=eff_sd1,
            sd_mult2=eff_sd2,
            include_bands=pro_unlocked,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": result.get("rows", []),
            "meta": meta,
        }
        if redis:
            try:
                await redis.setex(cache_key, 2, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to calculate VWAP for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get(
    "/footprint-imbalances",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_footprint_imbalances", max_requests=90, window_seconds=60))],
)
async def get_footprint_imbalances(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    interval: str = Query("5m", description="Chart interval"),
    limit: int = Query(1000, ge=50, le=5000, description="Fallback trade limit"),
    candles: int = Query(120, ge=10, le=300, description="Footprint candle lookback"),
    imbalance_ratio: float = Query(3.0, ge=1.5, le=10.0, description="Diagonal imbalance multiplier"),
    stacked_count: int = Query(3, ge=2, le=8, description="Consecutive imbalances for stacked S/R zone"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get institutional diagonal Footprint Imbalances & Stacked S/R Zones with SaaS tier enforcement."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "footprint_imbalance_pro_enabled", False))

        eff_ratio = imbalance_ratio if pro_unlocked else 3.0
        eff_stacked = stacked_count if pro_unlocked else 3
        eff_max_rows = 30 if pro_unlocked else 8
        entitlement_notice = None
        if not pro_unlocked and (abs(imbalance_ratio - 3.0) > 0.05 or stacked_count != 3):
            entitlement_notice = "Pro plan required for custom Imbalance Ratio, Stacked Zones & Live Sync."

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)
        cache_key = (
            f"adv_fp_imb:{internal_ex}:{norm_sym}:{interval}:{candles}:"
            f"{eff_ratio:.2f}:{eff_stacked}:{limit}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await advanced_metrics_service.detect_footprint_imbalances_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            interval=interval,
            limit=limit,
            candles=candles,
            imbalance_ratio=eff_ratio,
            stacked_count=eff_stacked,
            include_stacked_zones=pro_unlocked,
            max_rows=eff_max_rows,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": result.get("rows", []),
            "stacked_zones": result.get("stacked_zones", []) if pro_unlocked else [],
            "meta": meta,
        }
        if redis:
            try:
                await redis.setex(cache_key, 2, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to calculate footprint imbalances for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get(
    "/delta-divergence",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_delta_divergence", max_requests=90, window_seconds=60))],
)
async def get_delta_divergence(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    interval: str = Query("5m", description="Chart interval"),
    candles: int = Query(160, ge=20, le=500, description="Candle lookback"),
    mode: str = Query("both", description="Detection mode: swing | candle | both"),
    pivot_len: int = Query(5, ge=2, le=12, description="Swing pivot lookback"),
    include_hidden: bool = Query(True, description="Include hidden continuation divergences"),
    min_strength: int = Query(0, ge=0, le=95, description="Minimum confidence strength (0-95)"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get institutional Price vs Delta/CVD Divergences with SaaS tier enforcement."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "delta_divergence_pro_enabled", False))

        req_mode = str(mode or "both").strip().lower()
        eff_mode = req_mode if (pro_unlocked and req_mode in ("swing", "candle", "both")) else "swing"
        eff_pivot = pivot_len if pro_unlocked else 5
        eff_hidden = bool(include_hidden) if pro_unlocked else False
        eff_min_strength = min_strength if pro_unlocked else 0
        eff_candles = candles if pro_unlocked else min(120, candles)
        eff_max_signals = 28 if pro_unlocked else 6

        entitlement_notice = None
        if not pro_unlocked and (
            req_mode in ("candle", "both")
            or pivot_len != 5
            or include_hidden
            or min_strength > 0
        ):
            entitlement_notice = (
                "Pro plan required for Hidden Divergences, Candle Absorption, Custom Pivots & Bot Sync."
            )

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)
        cache_key = (
            f"adv_delta_div:{internal_ex}:{norm_sym}:{interval}:{eff_candles}:"
            f"{eff_mode}:{eff_pivot}:{int(eff_hidden)}:{eff_min_strength}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await advanced_metrics_service.detect_delta_divergence_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            interval=interval,
            candles=eff_candles,
            mode=eff_mode,
            pivot_len=eff_pivot,
            include_hidden=eff_hidden,
            min_strength=eff_min_strength,
            max_signals=eff_max_signals,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": result.get("rows", []),
            "meta": meta,
        }
        if redis:
            try:
                await redis.setex(cache_key, 2, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to detect delta divergence for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/smart-sr",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_smart_sr", max_requests=90, window_seconds=60))],
)
async def get_smart_support_resistance(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    timeframe: str = Query("15m", description="Primary S&R timeframe"),
    lookback: int = Query(300, ge=50, le=1000, description="Candle lookback"),
    min_touches: int = Query(3, ge=2, le=50, description="Minimum distinct wick rejections"),
    atr_period: int = Query(14, ge=2, le=100, description="ATR period"),
    atr_multiplier: float = Query(0.5, ge=0.1, le=3.0, description="ATR band multiplier"),
    mtf_timeframes: Optional[str] = Query(None, description="Comma-separated MTF overlay timeframes (Pro)"),
    include_orderbook: bool = Query(True, description="Include L2 Orderbook wall confluence (Pro)"),
    include_flipped: bool = Query(True, description="Include polarity-flipped R->S / S->R levels (Pro)"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get institutional Smart Support & Resistance zones with MTF & L2 Orderbook Confluence."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "smart_sr_pro_enabled", False))

        eff_tf = timeframe if pro_unlocked else "15m"
        eff_lookback = lookback if pro_unlocked else min(300, lookback)
        eff_min_touches = min_touches if pro_unlocked else max(3, min_touches)
        eff_atr_period = atr_period if pro_unlocked else 14
        eff_atr_mult = atr_multiplier if pro_unlocked else 0.5
        eff_mtf: List[str] = []
        if pro_unlocked and mtf_timeframes:
            allowed_tfs = {"1m", "5m", "15m", "1h", "4h", "1d"}
            eff_mtf = [t.strip() for t in mtf_timeframes.split(",") if t.strip() in allowed_tfs][:3]
        eff_ob = bool(include_orderbook) if pro_unlocked else False
        eff_flipped = bool(include_flipped) if pro_unlocked else False
        eff_max_levels = 14 if pro_unlocked else 4

        entitlement_notice = None
        if not pro_unlocked and (
            timeframe != "15m"
            or lookback > 300
            or mtf_timeframes
            or include_orderbook
            or include_flipped
        ):
            entitlement_notice = (
                "Pro plan required for MTF Confluence Overlay, L2 Orderbook Wall Scoring, Polarity Flips & Bot Sync."
            )

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)
        mtf_tag = ",".join(eff_mtf) or "none"
        cache_key = (
            f"adv_smart_sr:{internal_ex}:{norm_sym}:{eff_tf}:{eff_lookback}:"
            f"{eff_min_touches}:{eff_atr_period}:{eff_atr_mult:.2f}:{mtf_tag}:"
            f"{int(eff_ob)}:{int(eff_flipped)}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await detect_smart_sr_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            timeframe=eff_tf,
            lookback=eff_lookback,
            min_touches=eff_min_touches,
            atr_period=eff_atr_period,
            atr_multiplier=eff_atr_mult,
            mtf_timeframes=eff_mtf,
            include_orderbook=eff_ob,
            include_flipped=eff_flipped,
            max_levels=eff_max_levels,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": result.get("rows", []),
            "meta": meta,
        }
        if redis:
            try:
                await redis.setex(cache_key, 3, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to calculate Smart S&R for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/trading-zone",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_trading_zone", max_requests=90, window_seconds=60))],
)
async def get_auto_trading_zone(
    symbol: str = Query(..., description="Trading pair"),
    exchange: str = Query("binance", description="Exchange ID"),
    timeframe: str = Query("15m", description="Chart timeframe"),
    lookback: int = Query(80, ge=20, le=500, description="Lookback candle window"),
    sensitivity: str = Query("balanced", description="Zone sensitivity: tight | balanced | wide"),
    atr_multiplier: float = Query(0.45, ge=0.15, le=2.0, description="ATR band & trigger corridor multiplier"),
    mtf_timeframe: Optional[str] = Query("auto", description="HTF confluence timeframe (auto | 15m | 1h | 4h | 1d | none)"),
    include_orderbook: bool = Query(True, description="Include L2 Orderbook wall pressure boost (Pro)"),
    include_historical: bool = Query(False, description="Include up to 3 prior broken zones"),
    confirm_on_close: bool = Query(True, description="Evaluate confirmed breakout/fakeout state on closed bars"),
    enable_live_force: bool = Query(True, description="Include Real-Time Limit + Aggressive Flow Force boost (Pro)"),
    enable_sl_clusters: bool = Query(True, description="Include Hybrid Estimated Stop-Loss Clusters (Pro)"),
    enable_footprint_confirm: bool = Query(True, description="Include Footprint X-Ray Breakout Confirmation & Trap Veto (Pro)"),
    enable_spike_hazard: bool = Query(True, description="Include Spike Hazard & News/Macro No-Trade Shield (Pro)"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get Auto Trading Zone, Volatility Squeeze, Breakout/Breakdown Corridors & Fakeout Trap intelligence."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "smart_sr_pro_enabled", False)) or bool(
            getattr(current_user, "is_superuser", False) if current_user is not None else False
        )

        raw_tf = str(timeframe or "15m").strip()
        clean_tf = raw_tf if raw_tf == "1M" else raw_tf.lower()
        clean_sens = sensitivity if sensitivity in ("tight", "balanced", "wide") else "balanced"
        eff_lookback = lookback if pro_unlocked else min(120, lookback)
        eff_ob = bool(include_orderbook) if pro_unlocked else False
        eff_live_force = bool(enable_live_force) if pro_unlocked else False
        eff_sl_clusters = bool(enable_sl_clusters) if pro_unlocked else False
        eff_fp_confirm = bool(enable_footprint_confirm) if pro_unlocked else False
        eff_spike_hazard = bool(enable_spike_hazard) if pro_unlocked else False
        raw_mtf = str(mtf_timeframe).strip() if (pro_unlocked and mtf_timeframe) else None
        eff_mtf = (raw_mtf if raw_mtf == "1M" else raw_mtf.lower()) if raw_mtf else None

        entitlement_notice = None
        if not pro_unlocked and (include_orderbook or enable_live_force or enable_sl_clusters or enable_footprint_confirm or (mtf_timeframe and str(mtf_timeframe).strip().lower() != "none") or lookback > 120):
            entitlement_notice = (
                "Pro plan required for L2 Orderbook Wall Boost, Live Flow Force, Est. SL Clusters, Footprint X-Ray, MTF Zone Confluence, extended lookback & Bot Sync."
            )

        norm_sym = str(symbol or "").strip().upper()
        _, internal_ex = market_depth_service.normalize_exchange_id(exchange, norm_sym)
        cache_key = (
            f"adv_trading_zone:{internal_ex}:{norm_sym}:{clean_tf}:{eff_lookback}:"
            f"{clean_sens}:{atr_multiplier:.4f}:{eff_mtf or 'none'}:"
            f"{int(eff_ob)}:{int(include_historical)}:{int(confirm_on_close)}:{int(eff_live_force)}:{int(eff_sl_clusters)}:{int(eff_fp_confirm)}:{int(eff_spike_hazard)}:{int(pro_unlocked)}"
        )
        redis = redis_manager.get_redis()
        if redis:
            try:
                cached = await redis.get(cache_key)
                if cached:
                    raw_s = cached.decode("utf-8", errors="ignore") if isinstance(cached, (bytes, bytearray)) else str(cached)
                    return json.loads(raw_s)
            except Exception:
                pass

        result = await detect_trading_zone_with_meta(
            symbol=norm_sym,
            exchange_id=exchange,
            timeframe=clean_tf,
            lookback=eff_lookback,
            sensitivity=clean_sens,
            atr_multiplier=atr_multiplier,
            mtf_timeframe=eff_mtf,
            include_orderbook=eff_ob,
            include_historical=include_historical,
            confirm_on_close=confirm_on_close,
            enable_live_force=eff_live_force,
            enable_sl_clusters=eff_sl_clusters,
            enable_footprint_confirm=eff_fp_confirm,
            enable_spike_hazard=eff_spike_hazard,
        )
        meta = dict(result.get("meta") or {})
        meta["plan_tier"] = plan_tier
        meta["pro_unlocked"] = pro_unlocked
        if entitlement_notice:
            meta["entitlement_notice"] = entitlement_notice

        payload = {
            "status": "success",
            "data": result.get("data"),
            "mtf": result.get("mtf"),
            "meta": meta,
        }
        # Never cache null/failed payloads so transient upstream errors recover immediately
        if redis and payload["data"] is not None:
            try:
                await redis.setex(cache_key, 3, json.dumps(payload, separators=(",", ":")))
            except Exception:
                pass
        return payload
    except Exception as e:
        logger.error(f"Failed to calculate Trading Zone for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/spike-news-context",
    response_model=Dict[str, Any],
    dependencies=[Depends(rate_limit_by_ip("advanced_metrics_spike_news", max_requests=60, window_seconds=60))],
)
async def get_spike_news_context(
    symbol: str = Query("BTC/USDT", description="Trading pair"),
    current_user: Optional[models.User] = Depends(get_optional_current_user),
):
    """Get cached Macroeconomic Calendar + timestamped Crypto News for Spike Candle Attribution (Pro)."""
    try:
        plan_tier = resolve_user_plan_tier(current_user) if current_user is not None else "free"
        plan_limits = PLAN_CATALOG.get(plan_tier, PLAN_CATALOG["free"])
        pro_unlocked = bool(getattr(plan_limits, "smart_sr_pro_enabled", False)) or bool(
            getattr(current_user, "is_superuser", False) if current_user is not None else False
        )
        if not pro_unlocked:
            return {
                "status": "success",
                "pro_unlocked": False,
                "data": {"symbol": symbol, "macro_events": [], "news_items": [], "fetched_at": 0},
                "meta": {
                    "plan_tier": plan_tier,
                    "pro_unlocked": False,
                    "entitlement_notice": "Pro plan required for Spike Hazard Shield & News Candle Attribution.",
                },
            }

        from app.services.spike_hazard_service import spike_hazard_service

        ctx = await spike_hazard_service.fetch_news_macro_context(symbol)
        return {
            "status": "success",
            "pro_unlocked": True,
            "data": ctx,
            "meta": {"plan_tier": plan_tier, "pro_unlocked": True},
        }
    except Exception as e:
        logger.warning(f"Failed to fetch spike news context for {symbol}: {e}")
        raise HTTPException(status_code=500, detail=str(e))
