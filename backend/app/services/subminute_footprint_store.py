import asyncio
import json
import logging
import math
import time
from collections import OrderedDict
from typing import Any, Dict, List

from app.core.redis import redis_manager
from app.helpers.candle_time import align_candle_bucket_sec, parse_timestamp_ms

logger = logging.getLogger(__name__)


class SubminuteFootprintStore:
    """
    Modular 1-Second Real Trade-Clustered Footprint Store (In-Memory + Redis Hash).

    - Records genuine Bid x Ask volume clusters at 1-second base resolution
      (`footprint_1s:{internal_ex}:{SYMBOL}`, last 1800 seconds = 30 minutes).
    - Aggregates cleanly on read to any sub-minute chart interval (`1s`, `5s`, `15s`, `30s`)
      so reloading or switching scalping timeframes preserves real institutional footprint clusters.
    """

    MAX_BASE_SECONDS: int = 1800      # 30 minutes of 1s real footprint clusters
    MAX_TRACKED_SYMBOLS: int = 32
    REDIS_TTL_SECONDS: int = 2100     # 35 minutes TTL
    FLUSH_INTERVAL_SEC: float = 1.5
    PRUNE_INTERVAL_SEC: float = 60.0

    def __init__(self) -> None:
        # key -> OrderedDict[sec: int, bar_dict]
        self._bars: Dict[str, "OrderedDict[int, Dict[str, Any]]"] = {}
        self._dirty: Dict[str, set[int]] = {}
        self._last_flush: Dict[str, float] = {}
        self._last_prune: Dict[str, float] = {}
        self._last_access: Dict[str, float] = {}
        self._hydrated: set[str] = set()
        self._hydrate_locks: Dict[str, asyncio.Lock] = {}

    @staticmethod
    def _make_key(exchange_id: str, symbol: str) -> str:
        return f"{str(exchange_id or '').strip().lower()}:{str(symbol or '').strip().upper()}"

    @staticmethod
    def _redis_key(key: str) -> str:
        return f"footprint_1s:{key}"

    def _evict_if_over_cap(self, keep_key: str) -> None:
        if len(self._bars) <= self.MAX_TRACKED_SYMBOLS:
            return
        candidates = sorted(
            ((self._last_access.get(k, 0.0), k) for k in self._bars if k != keep_key),
            key=lambda item: item[0],
        )
        while len(self._bars) > self.MAX_TRACKED_SYMBOLS and candidates:
            _, victim = candidates.pop(0)
            self._bars.pop(victim, None)
            self._dirty.pop(victim, None)
            self._last_flush.pop(victim, None)
            self._last_prune.pop(victim, None)
            self._last_access.pop(victim, None)
            self._hydrated.discard(victim)
            self._hydrate_locks.pop(victim, None)

    async def record_trades(
        self,
        exchange_id: str,
        symbol: str,
        trades: List[Dict[str, Any]],
        compute_step_fn,
    ) -> None:
        if not trades:
            return
        key = self._make_key(exchange_id, symbol)
        series = self._bars.setdefault(key, OrderedDict())
        dirty = self._dirty.setdefault(key, set())

        for t in trades:
            if not isinstance(t, dict):
                continue
            raw_ts = t.get("timestamp")
            raw_px = t.get("price")
            raw_amt = t.get("amount") or t.get("qty")
            if raw_ts is None or raw_px is None or raw_amt is None:
                continue
            try:
                ts_ms = parse_timestamp_ms(raw_ts)
                if ts_ms <= 0:
                    continue
                px = float(raw_px)
                amt = float(raw_amt)
            except (TypeError, ValueError):
                continue
            if px <= 0 or amt <= 0:
                continue

            side = str(t.get("side") or "").lower()
            is_buy = side == "buy"

            sec_bucket = ts_ms // 1000
            bar = series.get(sec_bucket)
            if bar is None:
                prev_last_k = next(reversed(series)) if series else None
                step = compute_step_fn(px)
                bar = {
                    "time": sec_bucket,
                    "open": px,
                    "high": px,
                    "low": px,
                    "close": px,
                    "step": step,
                    "levels": {},
                }
                series[sec_bucket] = bar
                if prev_last_k is not None and sec_bucket < prev_last_k:
                    ordered = OrderedDict(sorted(series.items(), key=lambda kv: kv[0]))
                    self._bars[key] = ordered
                    series = ordered
            else:
                if px > bar["high"]:
                    bar["high"] = px
                if px < bar["low"]:
                    bar["low"] = px
                bar["close"] = px

            step = float(bar["step"])
            decimals = max(2, min(10, -math.floor(math.log10(step)) + 2)) if step < 1 else 4
            b_px = round(math.floor((px / step) + 1e-9) * step, decimals)
            lv_key = str(b_px)
            lv = bar["levels"].get(lv_key)
            if lv is None:
                lv = [0.0, 0.0]
                bar["levels"][lv_key] = lv
            if is_buy:
                lv[1] += amt
            else:
                lv[0] += amt

            dirty.add(sec_bucket)

        while len(series) > self.MAX_BASE_SECONDS:
            series.popitem(last=False)
        self._last_access[key] = time.time()
        self._evict_if_over_cap(key)

        now_mono = time.monotonic()
        if (now_mono - self._last_flush.get(key, 0.0)) >= self.FLUSH_INTERVAL_SEC:
            await self._flush_key(key)

    async def flush_all_dirty(self) -> None:
        """Flushes any remaining dirty 1s bars on periodic sweep or shutdown."""
        for key in list(self._dirty.keys()):
            if self._dirty.get(key):
                await self._flush_key(key)

    async def _flush_key(self, key: str) -> None:
        dirty = self._dirty.get(key)
        if not dirty:
            return
        self._last_flush[key] = time.monotonic()
        redis = redis_manager.get_redis()
        if not redis:
            return
        series = self._bars.get(key)
        if not series:
            dirty.clear()
            return

        flushed_secs = [s for s in dirty if s in series]
        dirty.clear()

        mapping: Dict[str, str] = {}
        for sec in flushed_secs:
            bar = series.get(sec)
            if bar is not None:
                mapping[str(sec)] = json.dumps(bar, separators=(",", ":"))
        if not mapping:
            return

        rkey = self._redis_key(key)
        try:
            async with redis.pipeline(transaction=False) as pipe:
                pipe.hset(rkey, mapping=mapping)
                pipe.expire(rkey, self.REDIS_TTL_SECONDS)
                await pipe.execute()

            now = time.time()
            if (now - self._last_prune.get(key, 0.0)) >= self.PRUNE_INTERVAL_SEC:
                self._last_prune[key] = now
                cutoff = int(now) - self.MAX_BASE_SECONDS
                fields = await redis.hkeys(rkey)
                stale = []
                for fld in fields or []:
                    f_str = fld.decode() if isinstance(fld, (bytes, bytearray)) else str(fld)
                    try:
                        if int(f_str) < cutoff:
                            stale.append(f_str)
                    except ValueError:
                        stale.append(f_str)
                if stale:
                    await redis.hdel(rkey, *stale)
        except Exception as e:
            cur_series = self._bars.get(key)
            if cur_series:
                dirty.update(s for s in flushed_secs if s in cur_series)
            logger.debug(f"[SubminuteFootprintStore] Redis flush err for {key}: {e}")

    async def get_subminute_candles(
        self,
        internal_ex: str,
        base_ex: str,
        norm_sym: str,
        interval: str,
        limit: int,
        enrich_fn,
        tick_step: float = 0.0,
        imbalance_ratio: float = 3.0,
        stacked_count: int = 3,
    ) -> Dict[str, Any]:
        key = self._make_key(internal_ex, norm_sym)
        self._last_access[key] = time.time()

        if key not in self._hydrated:
            lock = self._hydrate_locks.setdefault(key, asyncio.Lock())
            async with lock:
                if key not in self._hydrated:
                    redis = redis_manager.get_redis()
                    if redis:
                        try:
                            raw_map = await redis.hgetall(self._redis_key(key))
                            if raw_map:
                                series = self._bars.setdefault(key, OrderedDict())
                                for raw_k, raw_v in raw_map.items():
                                    try:
                                        sec_k = int(raw_k.decode() if isinstance(raw_k, (bytes, bytearray)) else str(raw_k))
                                        if sec_k in series:
                                            continue
                                        val_s = raw_v.decode() if isinstance(raw_v, (bytes, bytearray)) else str(raw_v)
                                        parsed = json.loads(val_s)
                                        if isinstance(parsed, dict) and parsed.get("levels"):
                                            series[sec_k] = parsed
                                    except Exception:
                                        continue
                                if series:
                                    ordered = OrderedDict(sorted(series.items(), key=lambda kv: kv[0]))
                                    while len(ordered) > self.MAX_BASE_SECONDS:
                                        ordered.popitem(last=False)
                                    self._bars[key] = ordered
                            self._hydrated.add(key)
                        except Exception as e:
                            logger.debug(f"[SubminuteFootprintStore] Redis hydrate err for {key}: {e}")

        series = self._bars.get(key)
        base_bars = list(series.values()) if series else []
        if not base_bars:
            return {
                "symbol": norm_sym,
                "exchange": base_ex,
                "interval": interval,
                "tick_step": 0.0,
                "candles": [],
            }

        sorted_bars = sorted(base_bars, key=lambda x: int(x["time"]))
        auto_step = float(sorted_bars[-1].get("step") or 0.5)
        if tick_step and tick_step > 0 and math.isfinite(tick_step):
            latest_step = max(auto_step * 0.25, min(auto_step * 25.0, float(tick_step)))
        else:
            latest_step = auto_step
        exp_val = math.floor(math.log10(latest_step)) if latest_step > 0 else 0
        decimals = max(2, min(10, -exp_val + 2)) if latest_step < 1 else 4

        agg: Dict[int, Dict[str, Any]] = {}
        for b in sorted_bars:
            t_sec = int(b["time"])
            bucket_t = align_candle_bucket_sec(t_sec, interval)
            cur = agg.get(bucket_t)
            if cur is None:
                cur = {
                    "time": bucket_t,
                    "open": float(b["open"]),
                    "high": float(b["high"]),
                    "low": float(b["low"]),
                    "close": float(b["close"]),
                    "levels": {},
                }
                agg[bucket_t] = cur
            else:
                if float(b["high"]) > cur["high"]:
                    cur["high"] = float(b["high"])
                if float(b["low"]) < cur["low"]:
                    cur["low"] = float(b["low"])
                cur["close"] = float(b["close"])

            for px_str, pair_vol in (b.get("levels") or {}).items():
                try:
                    raw_p = float(px_str)
                    snapped_p = round(math.floor((raw_p / latest_step) + 1e-9) * latest_step, decimals)
                    bv, av = float(pair_vol[0]), float(pair_vol[1])
                except (TypeError, ValueError, IndexError):
                    continue
                lv = cur["levels"].get(snapped_p)
                if lv is None:
                    cur["levels"][snapped_p] = [bv, av]
                else:
                    lv[0] += bv
                    lv[1] += av

        enriched_candles: List[Dict[str, Any]] = []
        for t_key in sorted(agg.keys())[-limit:]:
            c = agg[t_key]
            ticks = [
                {
                    "price": float(p),
                    "bidVolume": round(float(v[0]), 6),
                    "askVolume": round(float(v[1]), 6),
                }
                for p, v in c["levels"].items()
                if (v[0] + v[1]) > 0
            ]
            enriched = enrich_fn(
                {
                    "time": c["time"],
                    "open": c["open"],
                    "high": c["high"],
                    "low": c["low"],
                    "close": c["close"],
                    "isRealCluster": True,
                    "ticks": ticks,
                },
                tick_step=latest_step,
                imbalance_ratio=imbalance_ratio,
                stacked_count=stacked_count,
            )
            enriched_candles.append(enriched)

        return {
            "symbol": norm_sym,
            "exchange": base_ex,
            "interval": interval,
            "tick_step": latest_step,
            "candles": enriched_candles,
        }


subminute_footprint_store = SubminuteFootprintStore()
