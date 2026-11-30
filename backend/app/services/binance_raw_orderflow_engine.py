import asyncio
import heapq
import json
import logging
import os
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import aiohttp

from app.core.redis import redis_manager
from app.helpers.orderbook_math import calculate_dynamic_wall_threshold
from app.services.footprint_recorder import footprint_recorder
from app.services.l2_heatmap_recorder import l2_heatmap_recorder
from app.services.liquidity_absorption_service import liquidity_absorption_service
from app.services.subminute_candle_recorder import subminute_candle_recorder

logger = logging.getLogger(__name__)


def parse_binance_market_spec(symbol: str) -> Optional[Dict[str, Any]]:
    """
    Converts a CCXT-style Binance symbol into raw REST/WS endpoints.
    Supports:
      - Spot:            BTC/USDT
      - USD-M Futures:   BTC/USDT:USDT, BTC/USDC:USDC, BTC/USDT:USDT-260626
      - COIN-M Futures:  BTC/USD:BTC, BTC/USD:BTC-260626

    Note: Binance USD-M Futures enforces route separation:
      - `/public/stream` delivers `@depth@100ms` & `@bookTicker`
      - `/market/stream` delivers `@aggTrade`
    """
    clean = str(symbol or "").strip().upper()
    if "/" not in clean:
        return None

    is_futures = ":" in clean
    if is_futures:
        pair_part, settle_part = clean.split(":", 1)
        base, quote = pair_part.split("/", 1)
        expiry = ""
        if "-" in settle_part:
            settle, expiry = settle_part.split("-", 1)
        else:
            settle = settle_part

        if settle == base:
            raw_sym = f"{base}{quote}_{expiry}" if expiry else f"{base}{quote}_PERP"
            stream_sym = raw_sym.lower()
            coinm_ws = (
                f"wss://dstream.binance.com/stream?streams="
                f"{stream_sym}@depth@100ms/{stream_sym}@aggTrade/{stream_sym}@bookTicker"
            )
            return {
                "market_kind": "coinm",
                "raw_sym": raw_sym,
                "stream_sym": stream_sym,
                "rest_depth_url": f"https://dapi.binance.com/dapi/v1/depth?symbol={raw_sym}&limit=1000",
                "ws_url": coinm_ws,
                "ws_urls": [coinm_ws],
            }

        raw_sym = f"{base}{quote}_{expiry}" if expiry else f"{base}{quote}"
        stream_sym = raw_sym.lower()
        usdm_depth_ws = (
            f"wss://fstream.binance.com/public/stream?streams="
            f"{stream_sym}@depth@100ms/{stream_sym}@bookTicker"
        )
        usdm_trade_ws = f"wss://fstream.binance.com/market/stream?streams={stream_sym}@aggTrade"
        return {
            "market_kind": "usdm",
            "raw_sym": raw_sym,
            "stream_sym": stream_sym,
            "rest_depth_url": f"https://fapi.binance.com/fapi/v1/depth?symbol={raw_sym}&limit=1000",
            "ws_url": usdm_depth_ws,
            "ws_urls": [usdm_depth_ws, usdm_trade_ws],
        }

    base, quote = clean.split("/", 1)
    raw_sym = f"{base}{quote}"
    stream_sym = raw_sym.lower()
    spot_ws = (
        f"wss://stream.binance.com:9443/stream?streams="
        f"{stream_sym}@depth@100ms/{stream_sym}@aggTrade/{stream_sym}@bookTicker"
    )
    return {
        "market_kind": "spot",
        "raw_sym": raw_sym,
        "stream_sym": stream_sym,
        "rest_depth_url": f"https://api.binance.com/api/v3/depth?symbol={raw_sym}&limit=1000",
        "ws_url": spot_ws,
        "ws_urls": [spot_ws],
    }


class LocalBinanceOrderBook:
    """
    Exact Binance Local OrderBook Synchronizer implementing official REST Snapshot + Diff Depth protocol:
      - Buffers incoming `@depth@100ms` updates until REST snapshot is applied.
      - Enforces exact Spot (`U <= lastUpdateId + 1 <= u`, `U == prev_u + 1`) and
        Futures (`U <= lastUpdateId <= u`, `pu == prev_u`) continuity checks.
      - Signals resync immediately on any sequence gap so stale/corrupted walls never persist.
    """

    MAX_BUFFER_EVENTS: int = 1500

    def __init__(self, market_kind: str) -> None:
        self.market_kind = market_kind  # "spot" | "usdm" | "coinm"
        self.bids: Dict[float, float] = {}
        self.asks: Dict[float, float] = {}
        self.last_update_id: int = 0
        self.synced: bool = False
        self.buffer: List[Dict[str, Any]] = []

    def reset(self) -> None:
        self.bids.clear()
        self.asks.clear()
        self.last_update_id = 0
        self.synced = False
        self.buffer.clear()

    def _apply_levels(self, raw_bids: List[Any], raw_asks: List[Any]) -> None:
        for item in raw_bids or []:
            try:
                px = float(item[0])
                qty = float(item[1])
            except (TypeError, ValueError, IndexError):
                continue
            if px <= 0:
                continue
            if qty <= 0:
                self.bids.pop(px, None)
            else:
                self.bids[px] = qty

        for item in raw_asks or []:
            try:
                px = float(item[0])
                qty = float(item[1])
            except (TypeError, ValueError, IndexError):
                continue
            if px <= 0:
                continue
            if qty <= 0:
                self.asks.pop(px, None)
            else:
                self.asks[px] = qty

    def apply_snapshot(self, snapshot: Dict[str, Any]) -> bool:
        """
        Applies REST depth snapshot and replays buffered WS diffs.
        Returns True if synchronized cleanly, False if a gap requires a fresh snapshot.
        """
        snap_id = int(snapshot.get("lastUpdateId") or 0)
        if snap_id <= 0:
            return False

        self.bids.clear()
        self.asks.clear()
        self._apply_levels(snapshot.get("bids", []), snapshot.get("asks", []))
        self.last_update_id = snap_id

        is_spot = self.market_kind == "spot"
        pending = list(self.buffer)
        self.buffer.clear()

        if not pending:
            self.synced = True
            return True

        applied_first = False
        for ev in pending:
            U = int(ev.get("U") or 0)
            u = int(ev.get("u") or 0)
            pu = int(ev.get("pu") or 0) if ev.get("pu") is not None else None

            if is_spot:
                if u <= snap_id:
                    continue
                if not applied_first:
                    if U <= snap_id + 1 <= u:
                        self._apply_levels(ev.get("b", []), ev.get("a", []))
                        self.last_update_id = u
                        applied_first = True
                    elif U > snap_id + 1:
                        # Snapshot is too old relative to buffered stream
                        return False
                else:
                    if U > self.last_update_id + 1:
                        return False
                    self._apply_levels(ev.get("b", []), ev.get("a", []))
                    self.last_update_id = u
            else:
                # USD-M / COIN-M Futures protocol
                if u < snap_id:
                    continue
                if not applied_first:
                    if U <= snap_id <= u:
                        self._apply_levels(ev.get("b", []), ev.get("a", []))
                        self.last_update_id = u
                        applied_first = True
                    elif U > snap_id:
                        return False
                else:
                    if pu is not None and pu != self.last_update_id:
                        return False
                    self._apply_levels(ev.get("b", []), ev.get("a", []))
                    self.last_update_id = u

        self.synced = True
        return True

    def on_depth_event(self, ev: Dict[str, Any]) -> bool:
        """
        Handles a live `@depth@100ms` diff event.
        Returns True if book remains synchronized (or buffered), False if a sequence gap occurred.
        """
        if not self.synced:
            if len(self.buffer) >= self.MAX_BUFFER_EVENTS:
                self.buffer = self.buffer[-self.MAX_BUFFER_EVENTS // 2 :]
            self.buffer.append(ev)
            return True

        U = int(ev.get("U") or 0)
        u = int(ev.get("u") or 0)
        pu = int(ev.get("pu") or 0) if ev.get("pu") is not None else None

        if u <= self.last_update_id:
            return True

        if self.market_kind == "spot":
            if U > self.last_update_id + 1:
                self.synced = False
                return False
        else:
            if pu is not None and pu != self.last_update_id:
                self.synced = False
                return False

        self._apply_levels(ev.get("b", []), ev.get("a", []))
        self.last_update_id = u
        return True

    def get_top_levels(self, depth: int = 250) -> Tuple[List[Tuple[float, float]], List[Tuple[float, float]]]:
        """Returns (top_bids_desc, top_asks_asc) up to `depth` levels per side."""
        top_bids = heapq.nlargest(depth, self.bids.items(), key=lambda kv: kv[0])
        top_asks = heapq.nsmallest(depth, self.asks.items(), key=lambda kv: kv[0])
        return top_bids, top_asks


class BinanceRawOrderFlowEngine:
    """
    Ultra-Low-Latency Raw Binance WebSocket Ingestion Engine (`@depth@100ms` + `@aggTrade` + `@bookTicker`).

    Advantages over generic `ccxt.pro` streaming:
      - Zero CCXT object/parsing overhead -> supports 40+ simultaneous symbols at minimal RAM/CPU.
      - Official REST snapshot + `U`/`u`/`pu` continuity sync -> guaranteed zero stale walls.
      - Exact `isBuyerMaker` (`m`) trade direction + aggTrade ID deduplication.
      - Emits BOTH standard 50-level DOM payload AND 250-level pre-bucketed `heatmapLevels`
        so frontend L2 Heatmap matches backend history with zero 12s depth flicker!
      - Feeds all modular orderflow consumers: `l2_heatmap_recorder`, `footprint_recorder`
        (1m + DB + 1s sub-minute), `subminute_candle_recorder`, and `liquidity_absorption_service`.
    """

    ORDERBOOK_MIN_INTERVAL_SEC: float = 0.05      # <= 20 Hz DOM updates
    HEATMAP_LIVE_INTERVAL_SEC: float = 0.5        # 2 Hz pre-bucketed 250-level live heatmap payload
    TRADES_FLUSH_INTERVAL_SEC: float = 0.025      # <= 40 Hz lossless trade batching
    BBO_MIN_INTERVAL_SEC: float = 0.025           # <= 40 Hz BBO updates
    BBO_KEEPALIVE_SEC: float = 3.0

    # Default high-liquidity pairs pre-warmed 24/7 in background for instant real history on load
    DEFAULT_PREWARM_SYMBOLS: List[str] = [
        "BTC/USDC:USDC",
        "BTC/USDT:USDT",
        "ETH/USDT:USDT",
        "SOL/USDT:USDT",
        "BTC/USDT",
        "ETH/USDT",
    ]

    def __init__(self) -> None:
        self._tasks: Dict[str, asyncio.Task] = {}
        self._prewarm_keys: set[str] = set()
        self._session: Optional[aiohttp.ClientSession] = None
        self._session_lock = asyncio.Lock()
        self._last_traded_prices: Dict[str, float] = {}
        self._last_price_redis_ts: Dict[str, float] = {}
        self._bbo_callback: Optional[Callable[[str, float, float, float], None]] = None

    def set_bbo_callback(self, cb: Callable[[str, float, float, float], None]) -> None:
        """Hooks into MarketDataStreamer._latest_bbo_mem so Smart Peg / executors get 0ms BBO."""
        self._bbo_callback = cb

    def is_running(self, stream_key: str) -> bool:
        task = self._tasks.get(stream_key)
        return task is not None and not task.done()

    def is_prewarmed(self, stream_key: str) -> bool:
        return stream_key in self._prewarm_keys

    async def _get_session(self) -> aiohttp.ClientSession:
        async with self._session_lock:
            if self._session is None or self._session.closed:
                timeout = aiohttp.ClientTimeout(total=15, sock_connect=10)
                self._session = aiohttp.ClientSession(timeout=timeout)
            return self._session

    async def start_symbol(self, symbol: str, prewarm: bool = False) -> Optional[str]:
        norm_sym = str(symbol or "").strip().upper()
        spec = parse_binance_market_spec(norm_sym)
        if not spec:
            return None

        stream_key = f"binance:{norm_sym}"
        if prewarm:
            self._prewarm_keys.add(stream_key)

        if self.is_running(stream_key):
            return stream_key

        task = asyncio.create_task(self._run_symbol_loop(norm_sym, stream_key, spec))
        self._tasks[stream_key] = task
        logger.info(f"⚡ [BinanceRawEngine] Started raw @depth@100ms + @aggTrade stream for {stream_key}")
        return stream_key

    async def stop_symbol(self, stream_key: str, force: bool = False) -> None:
        if not force and stream_key in self._prewarm_keys:
            # Keep 24/7 pre-warmed core pairs running even when no UI tab is open
            return
        task = self._tasks.pop(stream_key, None)
        if task and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._last_traded_prices.pop(stream_key, None)
        self._last_price_redis_ts.pop(stream_key, None)

    async def start_prewarm_pairs(self) -> None:
        env_raw = os.getenv("ORDERFLOW_PREWARM_SYMBOLS", "").strip()
        if env_raw.lower() in ("none", "off", "0", "false"):
            logger.info("ℹ️ [BinanceRawEngine] Background pre-warming disabled by ORDERFLOW_PREWARM_SYMBOLS.")
            return
        symbols = (
            [s.strip().upper() for s in env_raw.split(",") if s.strip()]
            if env_raw
            else list(self.DEFAULT_PREWARM_SYMBOLS)
        )
        for sym in symbols:
            try:
                await self.start_symbol(sym, prewarm=True)
                await asyncio.sleep(0.25)  # Stagger REST snapshot calls gently on boot
            except Exception as e:
                logger.warning(f"[BinanceRawEngine] Failed to prewarm {sym}: {e}")
        logger.info(f"✅ [BinanceRawEngine] 24/7 OrderFlow pre-warming active for {len(symbols)} core Binance pairs.")

    async def stop_all(self) -> None:
        keys = list(self._tasks.keys())
        self._prewarm_keys.clear()
        for k in keys:
            await self.stop_symbol(k, force=True)
        if self._session and not self._session.closed:
            await self._session.close()
        self._session = None

    async def _fetch_depth_snapshot(self, rest_url: str) -> Tuple[Optional[Dict[str, Any]], bool]:
        """Returns (snapshot_dict, is_fatal_invalid_symbol)."""
        session = await self._get_session()
        async with session.get(rest_url) as resp:
            if resp.status == 400:
                body = await resp.text()
                logger.error(f"[BinanceRawEngine] Fatal HTTP 400 depth snapshot for {rest_url}: {body[:200]}")
                return None, True
            if resp.status != 200:
                logger.warning(f"[BinanceRawEngine] REST depth snapshot HTTP {resp.status} for {rest_url}")
                return None, False
            return await resp.json(), False

    async def _run_symbol_loop(self, symbol: str, stream_key: str, spec: Dict[str, Any]) -> None:
        exchange_id = "binance"
        channel = f"market_depth_stream:{exchange_id}:{symbol}"
        ob_key = f"latest_orderbook:{exchange_id}:{symbol}"
        bbo_key = f"bbo:{exchange_id}:{symbol}"
        trade_key = f"recent_trades:{exchange_id}:{symbol}"
        last_price_key = f"last_price:{exchange_id}:{symbol}"

        book = LocalBinanceOrderBook(spec["market_kind"])
        fatal_event = asyncio.Event()
        last_agg_id: int = 0

        pending_trades_raw: List[Dict[str, Any]] = []
        pending_trade_strs: List[str] = []
        last_trade_flush_mono = 0.0
        last_ob_publish_mono = 0.0
        last_hm_live_mono = 0.0
        last_bbo_write_mono = 0.0
        last_bbo_pair: Tuple[float, float] = (0.0, 0.0)
        has_dedicated_bbo = False

        async def _flush_trades() -> None:
            nonlocal pending_trades_raw, pending_trade_strs, last_trade_flush_mono
            if not pending_trades_raw:
                return
            last_trade_flush_mono = time.monotonic()
            batch_raw = pending_trades_raw
            batch_strs = pending_trade_strs
            pending_trades_raw = []
            pending_trade_strs = []

            recent_volume = sum(float(t["amount"]) for t in batch_raw)
            prices = [float(t["price"]) for t in batch_raw]
            last_p = prices[-1]
            high_p = max(prices)
            low_p = min(prices)
            trade_ts = int(batch_raw[-1]["timestamp"])

            compact_ticks = [
                [
                    float(tr["price"]),
                    float(tr["amount"]),
                    1 if tr["side"] == "buy" else 0,
                    int(tr["timestamp"]),
                ]
                for tr in batch_raw
            ]

            payload = {
                "type": "trade",
                "currentPrice": last_p,
                "highPrice": high_p,
                "lowPrice": low_p,
                "recentVolume": recent_volume,
                "timestamp": trade_ts,
                "side": batch_raw[-1]["side"],
                "trades": compact_ticks,
            }

            r = redis_manager.get_redis()
            if r:
                try:
                    async with r.pipeline(transaction=False) as pipe:
                        if batch_strs:
                            pipe.rpush(trade_key, *batch_strs)
                            pipe.ltrim(trade_key, -1000, -1)
                            pipe.expire(trade_key, 3600)
                        pipe.publish(channel, json.dumps(payload, separators=(",", ":")))
                        await pipe.execute()
                except Exception as re:
                    logger.debug(f"[BinanceRawEngine] Redis trade flush err {stream_key}: {re}")

            try:
                await subminute_candle_recorder.record_trades(exchange_id=exchange_id, symbol=symbol, trades=batch_raw)
            except Exception:
                pass
            try:
                await footprint_recorder.record_trades(exchange_id=exchange_id, symbol=symbol, trades=batch_raw)
            except Exception as fp_err:
                logger.debug(f"[BinanceRawEngine] footprint hook err {stream_key}: {fp_err}")
            try:
                await liquidity_absorption_service.process_trades(exchange_id=exchange_id, symbol=symbol, trades=batch_raw)
            except Exception:
                pass

        async def _publish_bbo(bp: float, ap: float) -> None:
            nonlocal last_bbo_pair, last_bbo_write_mono
            now_wall = time.time()
            if self._bbo_callback:
                self._bbo_callback(stream_key, bp, ap, now_wall)
            now_mono = time.monotonic()
            changed = (bp != last_bbo_pair[0] or ap != last_bbo_pair[1])
            elapsed = now_mono - last_bbo_write_mono
            if not ((changed and elapsed >= self.BBO_MIN_INTERVAL_SEC) or elapsed >= self.BBO_KEEPALIVE_SEC):
                return
            last_bbo_pair = (bp, ap)
            last_bbo_write_mono = now_mono
            r = redis_manager.get_redis()
            if not r:
                return
            try:
                async with r.pipeline(transaction=False) as pipe:
                    pipe.setex(bbo_key, 60, json.dumps({"bid": bp, "ask": ap, "ts": now_wall}, separators=(",", ":")))
                    pipe.publish(
                        channel,
                        json.dumps({"type": "bbo", "bid": bp, "ask": ap, "ts": int(now_wall * 1000)}, separators=(",", ":")),
                    )
                    await pipe.execute()
            except Exception:
                pass

        async def _publish_orderbook() -> None:
            nonlocal last_ob_publish_mono, last_hm_live_mono
            now_mono = time.monotonic()
            if (now_mono - last_ob_publish_mono) < self.ORDERBOOK_MIN_INTERVAL_SEC:
                return
            last_ob_publish_mono = now_mono

            top_bids, top_asks = book.get_top_levels(250)
            if not top_bids or not top_asks:
                return

            now_wall = time.time()
            if not has_dedicated_bbo:
                await _publish_bbo(top_bids[0][0], top_asks[0][0])

            bids = []
            bid_total = 0.0
            for px, sz in top_bids[:50]:
                bid_total += sz
                bids.append({"price": px, "size": sz, "total": bid_total})

            asks = []
            ask_total = 0.0
            for px, sz in top_asks[:50]:
                ask_total += sz
                asks.append({"price": px, "size": sz, "total": ask_total})

            wall_threshold = calculate_dynamic_wall_threshold(bids, asks)
            walls = []
            for a in asks:
                if a["size"] >= wall_threshold:
                    walls.append({"price": a["price"], "type": "sell", "size": a["size"]})
            for b in bids:
                if b["size"] >= wall_threshold:
                    walls.append({"price": b["price"], "type": "buy", "size": b["size"]})

            mid_price = (asks[0]["price"] + bids[0]["price"]) / 2.0
            current_price = self._last_traded_prices.get(stream_key) or mid_price

            hm_bids = [{"price": px, "size": sz} for px, sz in top_bids]
            hm_asks = [{"price": px, "size": sz} for px, sz in top_asks]

            payload: Dict[str, Any] = {
                "type": "orderbook",
                "bids": bids,
                "asks": asks,
                "walls": walls,
                "currentPrice": current_price,
                "midPrice": mid_price,
                "ts": now_wall,
            }

            # Attach 250-level pre-bucketed deep heatmap levels at 2 Hz so frontend live bar matches
            # backend recorder depth identically with ZERO 12s flicker!
            if (now_mono - last_hm_live_mono) >= self.HEATMAP_LIVE_INTERVAL_SEC:
                last_hm_live_mono = now_mono
                hm_levels, hm_bucket, _ = l2_heatmap_recorder.aggregate_orderbook_levels(hm_bids, hm_asks)
                if hm_levels:
                    payload["heatmapLevels"] = hm_levels
                    payload["heatmapBucketSize"] = hm_bucket

            r = redis_manager.get_redis()
            if r:
                try:
                    payload_str = json.dumps(payload, separators=(",", ":"))
                    async with r.pipeline(transaction=False) as pipe:
                        pipe.setex(ob_key, 60, payload_str)
                        pipe.publish(channel, payload_str)
                        await pipe.execute()
                except Exception as re:
                    logger.debug(f"[BinanceRawEngine] Redis ob publish err {stream_key}: {re}")

            try:
                await l2_heatmap_recorder.record_orderbook(
                    exchange_id=exchange_id,
                    symbol=symbol,
                    bids=hm_bids,
                    asks=hm_asks,
                )
            except Exception:
                pass

            try:
                await liquidity_absorption_service.process_orderbook(
                    exchange_id=exchange_id,
                    symbol=symbol,
                    bids=bids,
                    asks=asks,
                    current_price=current_price,
                )
            except Exception:
                pass

        async def _run_single_socket(ws_url: str, manages_depth: bool) -> None:
            nonlocal last_agg_id, pending_trades_raw, pending_trade_strs, has_dedicated_bbo
            backoff_sec = 1.0

            while not fatal_event.is_set():
                snapshot_task: Optional[asyncio.Task] = None
                try:
                    session = await self._get_session()
                    if manages_depth:
                        book.reset()
                        has_dedicated_bbo = False

                    async with session.ws_connect(ws_url, heartbeat=20, max_msg_size=8 * 1024 * 1024) as ws:
                        backoff_sec = 1.0

                        async def _sync_snapshot_once() -> bool:
                            await asyncio.sleep(0.15)
                            attempt = 0
                            while not fatal_event.is_set():
                                try:
                                    snap, is_fatal = await self._fetch_depth_snapshot(spec["rest_depth_url"])
                                    if is_fatal:
                                        fatal_event.set()
                                        r_err = redis_manager.get_redis()
                                        if r_err:
                                            try:
                                                await r_err.publish(
                                                    channel,
                                                    json.dumps({"error": f"Invalid symbol {symbol} on binance"}),
                                                )
                                            except Exception:
                                                pass
                                        return False
                                    if snap and book.apply_snapshot(snap):
                                        await _publish_orderbook()
                                        return True
                                except asyncio.CancelledError:
                                    raise
                                except Exception as snap_err:
                                    logger.debug(f"[BinanceRawEngine] Snapshot retry for {stream_key}: {snap_err}")
                                attempt += 1
                                await asyncio.sleep(min(0.4 * attempt, 5.0))
                            return False

                        if manages_depth:
                            snapshot_task = asyncio.create_task(_sync_snapshot_once())

                        while not fatal_event.is_set():
                            timeout_sec = (
                                max(0.005, self.TRADES_FLUSH_INTERVAL_SEC - (time.monotonic() - last_trade_flush_mono))
                                if pending_trades_raw
                                else 15.0
                            )
                            try:
                                msg = await ws.receive(timeout=timeout_sec)
                            except asyncio.TimeoutError:
                                if pending_trades_raw:
                                    await _flush_trades()
                                continue

                            if msg.type == aiohttp.WSMsgType.TEXT:
                                try:
                                    raw = json.loads(msg.data)
                                except Exception:
                                    continue
                                d = raw.get("data") if isinstance(raw, dict) and "data" in raw else raw
                                if not isinstance(d, dict):
                                    continue

                                ev_type = d.get("e")
                                if ev_type == "depthUpdate":
                                    ok = book.on_depth_event(d)
                                    if not ok:
                                        logger.debug(f"[BinanceRawEngine] Depth sequence gap on {stream_key}, resyncing...")
                                        book.reset()
                                        if snapshot_task and not snapshot_task.done():
                                            snapshot_task.cancel()
                                        snapshot_task = asyncio.create_task(_sync_snapshot_once())
                                    elif book.synced:
                                        await _publish_orderbook()

                                elif ev_type == "aggTrade":
                                    agg_id = int(d.get("a") or 0)
                                    if agg_id > 0 and agg_id <= last_agg_id:
                                        continue
                                    if agg_id > 0:
                                        last_agg_id = agg_id

                                    try:
                                        px = float(d["p"])
                                        qty = float(d["q"])
                                    except (KeyError, TypeError, ValueError):
                                        continue
                                    if px <= 0 or qty <= 0:
                                        continue

                                    ts_ms = int(d.get("T") or d.get("E") or int(time.time() * 1000))
                                    is_buyer_maker = bool(d.get("m"))
                                    side = "sell" if is_buyer_maker else "buy"

                                    prev_last = self._last_traded_prices.get(stream_key)
                                    self._last_traded_prices[stream_key] = px
                                    now_lp = time.time()
                                    r = redis_manager.get_redis()
                                    if r and px != prev_last and (now_lp - self._last_price_redis_ts.get(stream_key, 0.0)) >= 0.05:
                                        self._last_price_redis_ts[stream_key] = now_lp
                                        try:
                                            await r.setex(
                                                last_price_key,
                                                60,
                                                json.dumps({"last": px, "ts": now_lp}, separators=(",", ":")),
                                            )
                                        except Exception:
                                            pass

                                    compact_t = {
                                        "id": str(agg_id) if agg_id else None,
                                        "timestamp": ts_ms,
                                        "symbol": symbol,
                                        "side": side,
                                        "price": px,
                                        "amount": qty,
                                        "cost": px * qty,
                                    }
                                    pending_trades_raw.append(compact_t)
                                    pending_trade_strs.append(json.dumps(compact_t, separators=(",", ":")))

                                    if len(pending_trades_raw) > 500:
                                        pending_trades_raw = pending_trades_raw[-500:]
                                        pending_trade_strs = pending_trade_strs[-500:]

                                    if (time.monotonic() - last_trade_flush_mono) >= self.TRADES_FLUSH_INTERVAL_SEC or len(pending_trades_raw) >= 100:
                                        await _flush_trades()

                                elif ev_type == "bookTicker" or ("b" in d and "a" in d and ev_type is None):
                                    try:
                                        bp = float(d["b"])
                                        ap = float(d["a"])
                                    except (KeyError, TypeError, ValueError):
                                        continue
                                    if bp > 0 and ap > 0 and ap >= bp:
                                        has_dedicated_bbo = True
                                        await _publish_bbo(bp, ap)

                            elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR, aiohttp.WSMsgType.CLOSE):
                                break

                except asyncio.CancelledError:
                    if snapshot_task and not snapshot_task.done():
                        snapshot_task.cancel()
                    if pending_trades_raw:
                        try:
                            await _flush_trades()
                        except Exception:
                            pass
                    break
                except Exception as e:
                    logger.warning(f"[BinanceRawEngine] Stream reconnect for {stream_key} ({ws_url}) in {backoff_sec:.1f}s: {e}")
                    if snapshot_task and not snapshot_task.done():
                        snapshot_task.cancel()
                    if fatal_event.is_set():
                        break
                    await asyncio.sleep(backoff_sec)
                    backoff_sec = min(backoff_sec * 2.0, 20.0)
                finally:
                    if snapshot_task and not snapshot_task.done():
                        snapshot_task.cancel()

        ws_urls: List[str] = list(spec.get("ws_urls") or [spec["ws_url"]])
        sub_tasks = [
            asyncio.create_task(_run_single_socket(u, manages_depth=("@depth" in u)))
            for u in ws_urls
        ]
        try:
            await asyncio.gather(*sub_tasks)
        except asyncio.CancelledError:
            for t in sub_tasks:
                if not t.done():
                    t.cancel()
            await asyncio.gather(*sub_tasks, return_exceptions=True)
            raise


binance_raw_orderflow_engine = BinanceRawOrderFlowEngine()
