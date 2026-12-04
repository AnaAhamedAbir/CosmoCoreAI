import logging
import queue
import threading
from typing import Optional

try:
    from app.core.security import decrypt_key
except ImportError:
    def decrypt_key(key):
        return key


class WallHunterLogger:
    _redis_client = None
    _log_queue: "queue.Queue" = queue.Queue(maxsize=500)
    _worker_started = False
    _worker_lock = threading.Lock()

    def __init__(self, bot_id: int):
        self.bot_id = bot_id
        self._logger = logging.getLogger("WallHunter" + str(bot_id))

    @classmethod
    def _ensure_worker(cls):
        if cls._worker_started:
            return
        with cls._worker_lock:
            if cls._worker_started:
                return
            t = threading.Thread(target=cls._redis_worker_loop, name="WallHunterRedisLogWorker", daemon=True)
            t.start()
            cls._worker_started = True

    @classmethod
    def _redis_worker_loop(cls):
        import json
        from app.utils import get_redis_client
        while True:
            try:
                bot_id, log_entry = cls._log_queue.get()
                if cls._redis_client is None:
                    cls._redis_client = get_redis_client()
                r = cls._redis_client
                if r is None:
                    continue
                log_json = json.dumps(log_entry)
                stream_payload = {"channel": f"logs_{bot_id}", "data": log_entry}
                list_key = f"bot_logs_list:{bot_id}"
                if hasattr(r, "pipeline"):
                    pipe = r.pipeline(transaction=False)
                    pipe.publish("bot_logs", json.dumps(stream_payload))
                    pipe.publish(f"bot_logs:{bot_id}", log_json)
                    pipe.rpush(list_key, log_json)
                    pipe.ltrim(list_key, -50, -1)
                    pipe.execute()
                else:
                    r.publish("bot_logs", json.dumps(stream_payload))
                    r.publish(f"bot_logs:{bot_id}", log_json)
                    r.rpush(list_key, log_json)
                    r.ltrim(list_key, -50, -1)
            except Exception:
                pass

    def _push_redis(self, log_type: str, message: str):
        """Enqueues log entry non-blockingly so synchronous Redis I/O never stalls the asyncio event loop."""
        try:
            import datetime
            self._ensure_worker()
            timestamp = datetime.datetime.now().strftime("%H:%M:%S")
            log_entry = {"time": timestamp, "type": log_type, "message": str(message)}
            try:
                self._log_queue.put_nowait((self.bot_id, log_entry))
            except queue.Full:
                # Drop oldest entry and enqueue latest to stay bounded & non-blocking
                try:
                    self._log_queue.get_nowait()
                except queue.Empty:
                    pass
                try:
                    self._log_queue.put_nowait((self.bot_id, log_entry))
                except queue.Full:
                    pass
        except Exception:
            pass

    def info(self, msg, *args, **kwargs):
        self._logger.info(msg, *args, **kwargs)
        self._push_redis("INFO", (str(msg) % args) if args else str(msg))

    def warning(self, msg, *args, **kwargs):
        self._logger.warning(msg, *args, **kwargs)
        self._push_redis("WARNING", (str(msg) % args) if args else str(msg))

    def error(self, msg, *args, **kwargs):
        self._logger.error(msg, *args, **kwargs)
        self._push_redis("ERROR", (str(msg) % args) if args else str(msg))

    def debug(self, msg, *args, **kwargs):
        self._logger.debug(msg, *args, **kwargs)


# Alias for backwards compatibility
WallHunterFuturesLogger = WallHunterLogger
