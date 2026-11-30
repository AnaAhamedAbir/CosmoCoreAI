import asyncio
import json
import logging
import os
import time
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import aiohttp

logger = logging.getLogger(__name__)


class ClickHouseOrderFlowStore:
    """
    Optional High-Scale ClickHouse Backend for Multi-Coin SaaS OrderFlow Retention (7-30 Days).

    - Uses ClickHouse's native HTTP interface (port 8123) via `aiohttp` so ZERO extra
      Python driver packages are required.
    - Dormant (zero overhead) unless `CLICKHOUSE_URL` is set in the environment
      (e.g. `http://clickhouse:8123` via `docker compose --profile scale up -d`).
    - Auto-creates `ReplacingMergeTree` tables with automatic TTL pruning (30d Footprint, 14d L2).
    """

    def __init__(self) -> None:
        self.base_url: str = os.getenv("CLICKHOUSE_URL", "").strip().rstrip("/")
        self.database: str = os.getenv("CLICKHOUSE_DATABASE", "cosmo_orderflow").strip() or "cosmo_orderflow"
        self.user: str = os.getenv("CLICKHOUSE_USER", "default").strip()
        self.password: str = os.getenv("CLICKHOUSE_PASSWORD", "").strip()
        self.footprint_ttl_days: int = int(os.getenv("CLICKHOUSE_FOOTPRINT_TTL_DAYS", "30") or 30)
        self.heatmap_ttl_days: int = int(os.getenv("CLICKHOUSE_HEATMAP_TTL_DAYS", "14") or 14)

        self._session: Optional[aiohttp.ClientSession] = None
        self._session_lock = asyncio.Lock()
        self._schema_ready: bool = False

    @property
    def enabled(self) -> bool:
        return bool(self.base_url)

    def _auth_headers(self) -> Dict[str, str]:
        headers: Dict[str, str] = {}
        if self.user:
            headers["X-ClickHouse-User"] = self.user
        if self.password:
            headers["X-ClickHouse-Key"] = self.password
        return headers

    async def _get_session(self) -> aiohttp.ClientSession:
        async with self._session_lock:
            if self._session is None or self._session.closed:
                timeout = aiohttp.ClientTimeout(total=12, sock_connect=5)
                self._session = aiohttp.ClientSession(timeout=timeout)
            return self._session

    async def _exec(self, sql: str, body: Optional[str] = None) -> str:
        if not self.enabled:
            return ""
        session = await self._get_session()
        url = f"{self.base_url}/?query={quote(sql)}"
        async with session.post(
            url,
            data=(body.encode("utf-8") if body is not None else b""),
            headers=self._auth_headers(),
        ) as resp:
            txt = await resp.text()
            if resp.status >= 400:
                raise RuntimeError(f"ClickHouse HTTP {resp.status}: {txt[:300]}")
            return txt

    async def ensure_schema(self) -> bool:
        if not self.enabled:
            return False
        if self._schema_ready:
            return True
        try:
            await self._exec(f"CREATE DATABASE IF NOT EXISTS {self.database}")
            await self._exec(
                f"""
                CREATE TABLE IF NOT EXISTS {self.database}.footprint_bar_history (
                    exchange LowCardinality(String),
                    symbol LowCardinality(String),
                    bar_time UInt32,
                    open Float64,
                    high Float64,
                    low Float64,
                    close Float64,
                    step Float64,
                    levels_json String,
                    updated_at DateTime DEFAULT now()
                ) ENGINE = ReplacingMergeTree(updated_at)
                ORDER BY (exchange, symbol, bar_time)
                TTL toDateTime(bar_time) + INTERVAL {self.footprint_ttl_days} DAY
                """.strip()
            )
            await self._exec(
                f"""
                CREATE TABLE IF NOT EXISTS {self.database}.l2_heatmap_snapshot_history (
                    exchange LowCardinality(String),
                    symbol LowCardinality(String),
                    snap_time UInt32,
                    mid_price Float64,
                    bucket_size Float64,
                    levels_json String,
                    created_at DateTime DEFAULT now()
                ) ENGINE = ReplacingMergeTree(created_at)
                ORDER BY (exchange, symbol, snap_time)
                TTL toDateTime(snap_time) + INTERVAL {self.heatmap_ttl_days} DAY
                """.strip()
            )
            self._schema_ready = True
            logger.info(f"✅ [ClickHouseStore] Schema ready at {self.base_url}/{self.database}")
            return True
        except Exception as e:
            logger.warning(f"[ClickHouseStore] Schema init failed (falling back to Postgres): {e}")
            return False

    async def write_batch(
        self,
        fp_rows: List[Dict[str, Any]],
        l2_rows: List[Dict[str, Any]],
    ) -> None:
        if not self.enabled or (not fp_rows and not l2_rows):
            return
        if not await self.ensure_schema():
            return

        try:
            if fp_rows:
                ndjson = "\n".join(
                    json.dumps(
                        {
                            "exchange": r["exchange"],
                            "symbol": r["symbol"],
                            "bar_time": int(r["bar_time"]),
                            "open": float(r["open"]),
                            "high": float(r["high"]),
                            "low": float(r["low"]),
                            "close": float(r["close"]),
                            "step": float(r["step"]),
                            "levels_json": json.dumps(r["levels"], separators=(",", ":")),
                        },
                        separators=(",", ":"),
                    )
                    for r in fp_rows
                )
                await self._exec(
                    f"INSERT INTO {self.database}.footprint_bar_history "
                    f"(exchange, symbol, bar_time, open, high, low, close, step, levels_json) FORMAT JSONEachRow",
                    body=ndjson,
                )

            if l2_rows:
                ndjson = "\n".join(
                    json.dumps(
                        {
                            "exchange": r["exchange"],
                            "symbol": r["symbol"],
                            "snap_time": int(r["snap_time"]),
                            "mid_price": float(r["mid_price"]),
                            "bucket_size": float(r["bucket_size"]),
                            "levels_json": json.dumps(r["levels"], separators=(",", ":")),
                        },
                        separators=(",", ":"),
                    )
                    for r in l2_rows
                )
                await self._exec(
                    f"INSERT INTO {self.database}.l2_heatmap_snapshot_history "
                    f"(exchange, symbol, snap_time, mid_price, bucket_size, levels_json) FORMAT JSONEachRow",
                    body=ndjson,
                )
        except Exception as e:
            logger.debug(f"[ClickHouseStore] Batch write skipped: {e}")

    async def load_footprint_bars(
        self,
        exchange_id: str,
        symbol: str,
        lookback_hours: int = 168,
        limit: int = 10080,
    ) -> List[Dict[str, Any]]:
        if not self.enabled or not await self.ensure_schema():
            return []
        ex = str(exchange_id or "").strip().lower().replace("'", "")
        sym = str(symbol or "").strip().upper().replace("'", "")
        cutoff = int(time.time()) - (max(1, lookback_hours) * 3600)
        sql = (
            f"SELECT bar_time, open, high, low, close, step, levels_json "
            f"FROM {self.database}.footprint_bar_history FINAL "
            f"WHERE exchange = '{ex}' AND symbol = '{sym}' AND bar_time >= {cutoff} "
            f"ORDER BY bar_time DESC LIMIT {int(limit)} FORMAT JSONEachRow"
        )
        try:
            txt = await self._exec(sql)
            rows: List[Dict[str, Any]] = []
            for line in txt.splitlines():
                if not line.strip():
                    continue
                obj = json.loads(line)
                levels = json.loads(obj.get("levels_json") or "{}")
                if levels:
                    rows.append({
                        "time": int(obj["bar_time"]),
                        "open": float(obj["open"]),
                        "high": float(obj["high"]),
                        "low": float(obj["low"]),
                        "close": float(obj["close"]),
                        "step": float(obj["step"]),
                        "levels": levels,
                    })
            rows.reverse()
            return rows
        except Exception as e:
            logger.debug(f"[ClickHouseStore] load_footprint_bars err: {e}")
            return []

    async def load_l2_snapshots(
        self,
        exchange_id: str,
        symbol: str,
        lookback_hours: int = 72,
        limit: int = 17280,
    ) -> List[Dict[str, Any]]:
        if not self.enabled or not await self.ensure_schema():
            return []
        ex = str(exchange_id or "").strip().lower().replace("'", "")
        sym = str(symbol or "").strip().upper().replace("'", "")
        cutoff = int(time.time()) - (max(1, lookback_hours) * 3600)
        sql = (
            f"SELECT snap_time, mid_price, bucket_size, levels_json "
            f"FROM {self.database}.l2_heatmap_snapshot_history FINAL "
            f"WHERE exchange = '{ex}' AND symbol = '{sym}' AND snap_time >= {cutoff} "
            f"ORDER BY snap_time DESC LIMIT {int(limit)} FORMAT JSONEachRow"
        )
        try:
            txt = await self._exec(sql)
            rows: List[Dict[str, Any]] = []
            for line in txt.splitlines():
                if not line.strip():
                    continue
                obj = json.loads(line)
                levels = json.loads(obj.get("levels_json") or "[]")
                if levels:
                    rows.append({
                        "time": int(obj["snap_time"]),
                        "mid_price": float(obj["mid_price"]),
                        "bucket_size": float(obj["bucket_size"]),
                        "levels": levels,
                    })
            rows.reverse()
            return rows
        except Exception as e:
            logger.debug(f"[ClickHouseStore] load_l2_snapshots err: {e}")
            return []

    async def close(self) -> None:
        if self._session and not self._session.closed:
            await self._session.close()
        self._session = None


clickhouse_orderflow_store = ClickHouseOrderFlowStore()
