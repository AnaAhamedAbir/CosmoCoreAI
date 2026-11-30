import asyncio
import logging
import os
import time
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import and_, delete, select

from app.db.session import SessionLocal, engine
from app.models.orderflow_history import FootprintBarHistory, L2HeatmapSnapshotHistory
from app.services.clickhouse_orderflow_store import clickhouse_orderflow_store

logger = logging.getLogger(__name__)


def _env_int(name: str, default: int) -> int:
    try:
        val = int(os.getenv(name, str(default)))
        return val if val > 0 else default
    except Exception:
        return default


class OrderFlowPersistenceService:
    """
    Modular Asynchronous Batch Persistence Engine for Real Footprint & L2 Heatmap History.

    Design goals:
      - Zero impact on hot streaming latency: callers enqueue dicts in O(1) memory;
        a background task bulk-upserts off-loop via `asyncio.to_thread` every 15s.
      - Safe upsert semantics on PostgreSQL (`ON CONFLICT DO UPDATE`) with automatic
        portable fallback for SQLite/other dialects in unit tests.
      - Automatic retention pruning (default: 48h Footprint 1m bars, 24h L2 snapshots)
        so database size remains tightly bounded.
    """

    FLUSH_INTERVAL_SEC: float = 15.0
    PRUNE_INTERVAL_SEC: float = 1800.0   # Prune every 30 minutes
    L2_DB_SAMPLE_INTERVAL_SEC: float = 15.0  # Persist L2 snapshots every 15s per pair
    MAX_PENDING_ITEMS: int = 4000

    def __init__(self) -> None:
        self.footprint_retention_hours: int = _env_int("ORDERFLOW_FOOTPRINT_RETENTION_HOURS", 48)
        self.heatmap_retention_hours: int = _env_int("ORDERFLOW_HEATMAP_RETENTION_HOURS", 24)

        # Deduplicated pending maps so multiple updates to the same 1m bar coalesce to 1 DB write
        # (exchange, symbol, bar_time) -> payload dict
        self._pending_footprints: Dict[Tuple[str, str, int], Dict[str, Any]] = {}
        # (exchange, symbol, snap_time) -> payload dict
        self._pending_snapshots: Dict[Tuple[str, str, int], Dict[str, Any]] = {}
        self._last_l2_enqueued: Dict[Tuple[str, str], float] = {}

        self._running: bool = False
        self._flush_task: Optional[asyncio.Task] = None
        self._last_prune_mono: float = 0.0
        self._tables_ensured: bool = False

    def ensure_tables_sync(self) -> None:
        if self._tables_ensured:
            return
        try:
            FootprintBarHistory.__table__.create(bind=engine, checkfirst=True)
            L2HeatmapSnapshotHistory.__table__.create(bind=engine, checkfirst=True)
            self._tables_ensured = True
        except Exception as e:
            logger.debug(f"[OrderFlowPersistence] ensure_tables skipped/failed: {e}")

    def enqueue_footprint_bar(self, exchange_id: str, symbol: str, bar: Dict[str, Any]) -> None:
        """O(1) non-blocking enqueue of a 1-minute real footprint bar."""
        try:
            ex = str(exchange_id or "").strip().lower()
            sym = str(symbol or "").strip().upper()
            bar_time = int(bar.get("time") or 0)
            levels = bar.get("levels")
            if not ex or not sym or bar_time <= 0 or not isinstance(levels, dict) or not levels:
                return
            key = (ex, sym, bar_time)
            if len(self._pending_footprints) >= self.MAX_PENDING_ITEMS and key not in self._pending_footprints:
                oldest_key = next(iter(self._pending_footprints))
                self._pending_footprints.pop(oldest_key, None)
            self._pending_footprints[key] = {
                "exchange": ex,
                "symbol": sym,
                "bar_time": bar_time,
                "open": float(bar["open"]),
                "high": float(bar["high"]),
                "low": float(bar["low"]),
                "close": float(bar["close"]),
                "step": float(bar.get("step") or 0.5),
                "levels": dict(levels),
            }
        except Exception as e:
            logger.debug(f"[OrderFlowPersistence] enqueue_footprint_bar err: {e}")

    def enqueue_l2_snapshot(self, exchange_id: str, symbol: str, snapshot: Dict[str, Any]) -> None:
        """O(1) throttled enqueue of an aggregated L2 heatmap snapshot (15s cadence per pair)."""
        try:
            ex = str(exchange_id or "").strip().lower()
            sym = str(symbol or "").strip().upper()
            levels = snapshot.get("levels")
            if not ex or not sym or not isinstance(levels, list) or not levels:
                return
            now = time.monotonic()
            pair_key = (ex, sym)
            if (now - self._last_l2_enqueued.get(pair_key, 0.0)) < self.L2_DB_SAMPLE_INTERVAL_SEC:
                return
            self._last_l2_enqueued[pair_key] = now

            snap_time = int(snapshot.get("time") or int(time.time()))
            if snap_time <= 0:
                return
            key = (ex, sym, snap_time)
            if len(self._pending_snapshots) >= self.MAX_PENDING_ITEMS and key not in self._pending_snapshots:
                oldest_key = next(iter(self._pending_snapshots))
                self._pending_snapshots.pop(oldest_key, None)
            self._pending_snapshots[key] = {
                "exchange": ex,
                "symbol": sym,
                "snap_time": snap_time,
                "mid_price": float(snapshot.get("mid_price") or 0.0),
                "bucket_size": float(snapshot.get("bucket_size") or 0.0),
                "levels": list(levels),
            }
        except Exception as e:
            logger.debug(f"[OrderFlowPersistence] enqueue_l2_snapshot err: {e}")

    async def start(self) -> None:
        if self._running:
            return
        self._running = True
        await asyncio.to_thread(self.ensure_tables_sync)
        self._flush_task = asyncio.create_task(self._background_loop())
        logger.info(
            f"✅ OrderFlowPersistenceService started "
            f"(Footprint TTL={self.footprint_retention_hours}h, L2 Heatmap TTL={self.heatmap_retention_hours}h)"
        )

    async def stop(self) -> None:
        self._running = False
        if self._flush_task and not self._flush_task.done():
            self._flush_task.cancel()
            try:
                await self._flush_task
            except asyncio.CancelledError:
                pass
        self._flush_task = None
        # Final best-effort flush on graceful shutdown (including quiet dirty footprint tails)
        try:
            from app.services.footprint_recorder import footprint_recorder
            await footprint_recorder.flush_all_dirty()
        except Exception:
            pass
        try:
            await self.flush_now()
        except Exception as e:
            logger.debug(f"[OrderFlowPersistence] final shutdown flush skipped: {e}")
        try:
            await clickhouse_orderflow_store.close()
        except Exception:
            pass

    async def _background_loop(self) -> None:
        while self._running:
            try:
                await asyncio.sleep(self.FLUSH_INTERVAL_SEC)
                try:
                    from app.services.footprint_recorder import footprint_recorder
                    await footprint_recorder.flush_all_dirty()
                except Exception:
                    pass
                await self.flush_now()
                now_mono = time.monotonic()
                if (now_mono - self._last_prune_mono) >= self.PRUNE_INTERVAL_SEC:
                    self._last_prune_mono = now_mono
                    await asyncio.to_thread(self._prune_expired_sync)
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.debug(f"[OrderFlowPersistence] loop err: {e}")

    async def flush_now(self) -> Tuple[int, int]:
        """Swaps pending queues and bulk-upserts them off-loop. Returns (fp_count, l2_count)."""
        fp_rows = list(self._pending_footprints.values())
        l2_rows = list(self._pending_snapshots.values())
        self._pending_footprints.clear()
        self._pending_snapshots.clear()

        if not fp_rows and not l2_rows:
            return 0, 0

        try:
            if clickhouse_orderflow_store.enabled:
                await clickhouse_orderflow_store.write_batch(fp_rows, l2_rows)
            await asyncio.to_thread(self._upsert_batch_sync, fp_rows, l2_rows)
            return len(fp_rows), len(l2_rows)
        except Exception as e:
            logger.debug(f"[OrderFlowPersistence] batch upsert err: {e}")
            return 0, 0

    def _upsert_batch_sync(
        self,
        fp_rows: List[Dict[str, Any]],
        l2_rows: List[Dict[str, Any]],
    ) -> None:
        self.ensure_tables_sync()
        db = SessionLocal()
        try:
            dialect_name = db.bind.dialect.name if db.bind is not None else ""
            if dialect_name == "postgresql":
                from sqlalchemy.dialects.postgresql import insert as pg_insert

                if fp_rows:
                    stmt = pg_insert(FootprintBarHistory).values(fp_rows)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=["exchange", "symbol", "bar_time"],
                        set_={
                            "open": stmt.excluded.open,
                            "high": stmt.excluded.high,
                            "low": stmt.excluded.low,
                            "close": stmt.excluded.close,
                            "step": stmt.excluded.step,
                            "levels": stmt.excluded.levels,
                        },
                    )
                    db.execute(stmt)

                if l2_rows:
                    stmt = pg_insert(L2HeatmapSnapshotHistory).values(l2_rows)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=["exchange", "symbol", "snap_time"],
                        set_={
                            "mid_price": stmt.excluded.mid_price,
                            "bucket_size": stmt.excluded.bucket_size,
                            "levels": stmt.excluded.levels,
                        },
                    )
                    db.execute(stmt)
            else:
                # Portable upsert fallback (SQLite/test engines)
                for row in fp_rows:
                    existing = (
                        db.execute(
                            select(FootprintBarHistory).where(
                                and_(
                                    FootprintBarHistory.exchange == row["exchange"],
                                    FootprintBarHistory.symbol == row["symbol"],
                                    FootprintBarHistory.bar_time == row["bar_time"],
                                )
                            )
                        )
                        .scalars()
                        .first()
                    )
                    if existing:
                        existing.open = row["open"]
                        existing.high = row["high"]
                        existing.low = row["low"]
                        existing.close = row["close"]
                        existing.step = row["step"]
                        existing.levels = row["levels"]
                    else:
                        db.add(FootprintBarHistory(**row))

                for row in l2_rows:
                    existing = (
                        db.execute(
                            select(L2HeatmapSnapshotHistory).where(
                                and_(
                                    L2HeatmapSnapshotHistory.exchange == row["exchange"],
                                    L2HeatmapSnapshotHistory.symbol == row["symbol"],
                                    L2HeatmapSnapshotHistory.snap_time == row["snap_time"],
                                )
                            )
                        )
                        .scalars()
                        .first()
                    )
                    if existing:
                        existing.mid_price = row["mid_price"]
                        existing.bucket_size = row["bucket_size"]
                        existing.levels = row["levels"]
                    else:
                        db.add(L2HeatmapSnapshotHistory(**row))

            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def _prune_expired_sync(self) -> None:
        self.ensure_tables_sync()
        now_sec = int(time.time())
        fp_cutoff = now_sec - (self.footprint_retention_hours * 3600)
        l2_cutoff = now_sec - (self.heatmap_retention_hours * 3600)
        db = SessionLocal()
        try:
            db.execute(delete(FootprintBarHistory).where(FootprintBarHistory.bar_time < fp_cutoff))
            db.execute(delete(L2HeatmapSnapshotHistory).where(L2HeatmapSnapshotHistory.snap_time < l2_cutoff))
            db.commit()
        except Exception as e:
            db.rollback()
            logger.debug(f"[OrderFlowPersistence] prune err: {e}")
        finally:
            db.close()

    async def load_footprint_bars(
        self,
        exchange_id: str,
        symbol: str,
        lookback_hours: Optional[int] = None,
        limit: int = 2880,
    ) -> List[Dict[str, Any]]:
        """Loads persisted 1-minute real footprint bars (prefers ClickHouse when enabled, else PostgreSQL)."""
        if clickhouse_orderflow_store.enabled:
            ch_rows = await clickhouse_orderflow_store.load_footprint_bars(
                exchange_id=exchange_id,
                symbol=symbol,
                lookback_hours=lookback_hours or 168,
                limit=max(limit, 10080),
            )
            if ch_rows:
                return ch_rows

        ex = str(exchange_id or "").strip().lower()
        sym = str(symbol or "").strip().upper()
        hours = lookback_hours or self.footprint_retention_hours
        cutoff = int(time.time()) - (hours * 3600)

        def _query() -> List[Dict[str, Any]]:
            self.ensure_tables_sync()
            db = SessionLocal()
            try:
                stmt = (
                    select(FootprintBarHistory)
                    .where(
                        and_(
                            FootprintBarHistory.exchange == ex,
                            FootprintBarHistory.symbol == sym,
                            FootprintBarHistory.bar_time >= cutoff,
                        )
                    )
                    .order_by(FootprintBarHistory.bar_time.desc())
                    .limit(limit)
                )
                rows = list(reversed(db.execute(stmt).scalars().all()))
                return [
                    {
                        "time": int(r.bar_time),
                        "open": float(r.open),
                        "high": float(r.high),
                        "low": float(r.low),
                        "close": float(r.close),
                        "step": float(r.step),
                        "levels": dict(r.levels) if isinstance(r.levels, dict) else {},
                    }
                    for r in rows
                    if r.levels
                ]
            finally:
                db.close()

        try:
            return await asyncio.to_thread(_query)
        except Exception as e:
            logger.debug(f"[OrderFlowPersistence] load_footprint_bars err for {ex}:{sym}: {e}")
            return []

    async def load_l2_snapshots(
        self,
        exchange_id: str,
        symbol: str,
        lookback_hours: Optional[int] = None,
        limit: int = 5760,
    ) -> List[Dict[str, Any]]:
        """Loads persisted bucketed L2 heatmap snapshots (prefers ClickHouse when enabled, else PostgreSQL)."""
        if clickhouse_orderflow_store.enabled:
            ch_rows = await clickhouse_orderflow_store.load_l2_snapshots(
                exchange_id=exchange_id,
                symbol=symbol,
                lookback_hours=lookback_hours or 72,
                limit=max(limit, 17280),
            )
            if ch_rows:
                return ch_rows

        ex = str(exchange_id or "").strip().lower()
        sym = str(symbol or "").strip().upper()
        hours = lookback_hours or self.heatmap_retention_hours
        cutoff = int(time.time()) - (hours * 3600)

        def _query() -> List[Dict[str, Any]]:
            self.ensure_tables_sync()
            db = SessionLocal()
            try:
                stmt = (
                    select(L2HeatmapSnapshotHistory)
                    .where(
                        and_(
                            L2HeatmapSnapshotHistory.exchange == ex,
                            L2HeatmapSnapshotHistory.symbol == sym,
                            L2HeatmapSnapshotHistory.snap_time >= cutoff,
                        )
                    )
                    .order_by(L2HeatmapSnapshotHistory.snap_time.desc())
                    .limit(limit)
                )
                rows = list(reversed(db.execute(stmt).scalars().all()))
                return [
                    {
                        "time": int(r.snap_time),
                        "mid_price": float(r.mid_price),
                        "bucket_size": float(r.bucket_size),
                        "levels": list(r.levels) if isinstance(r.levels, list) else [],
                    }
                    for r in rows
                    if r.levels
                ]
            finally:
                db.close()

        try:
            return await asyncio.to_thread(_query)
        except Exception as e:
            logger.debug(f"[OrderFlowPersistence] load_l2_snapshots err for {ex}:{sym}: {e}")
            return []


orderflow_persistence_service = OrderFlowPersistenceService()
