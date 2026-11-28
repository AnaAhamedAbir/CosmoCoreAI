import time
import logging
from collections import OrderedDict
from deep_translator import GoogleTranslator

logger = logging.getLogger(__name__)


def _is_rate_limit_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return (
        "too many requests" in msg
        or "5 requests per second" in msg
        or "429" in msg
        or "toomanyrequests" in type(exc).__name__.lower()
    )


class TranslationService:
    RATE_LIMIT_COOLDOWN_SEC: float = 300.0  # 5 min backoff when Google Translate rate-limits this IP
    CACHE_MAX_SIZE: int = 500

    def __init__(self):
        self.translator = GoogleTranslator(source='auto', target='en')
        self.chunk_size = 4500  # Google Translate limit is usually around 5000
        self._rate_limit_until: float = 0.0
        self._cache: "OrderedDict[str, str]" = OrderedDict()

    def _get_cached(self, text: str):
        val = self._cache.get(text)
        if val is not None:
            self._cache.move_to_end(text)
        return val

    def _set_cached(self, text: str, translated: str) -> None:
        self._cache[text] = translated
        self._cache.move_to_end(text)
        while len(self._cache) > self.CACHE_MAX_SIZE:
            self._cache.popitem(last=False)

    def translate_text(self, text: str, source_lang='auto') -> str:
        """
        Translates text to English with retry logic, caching, rate-limit circuit-breaker,
        and graceful fallback to original text.
        """
        if not text:
            return ""

        cached = self._get_cached(text)
        if cached is not None:
            return cached

        if time.monotonic() < self._rate_limit_until:
            return text

        # If text is short enough, translate directly
        if len(text) <= self.chunk_size:
            result = self._translate_chunk_with_retry(text)
            if result != text:
                self._set_cached(text, result)
            return result

        # Split into chunks if too long
        chunks = [text[i:i + self.chunk_size] for i in range(0, len(text), self.chunk_size)]
        translated_chunks = []

        for chunk in chunks:
            translated = self._translate_chunk_with_retry(chunk)
            translated_chunks.append(translated)

        result = " ".join(translated_chunks)
        if result != text:
            self._set_cached(text, result)
        return result

    def _translate_chunk_with_retry(self, text: str, retries: int = 2) -> str:
        """
        Internal method to translate a single chunk with rate-limit circuit-breaking.
        Never escalates to ERROR because falling back to original text is non-critical.
        """
        if time.monotonic() < self._rate_limit_until:
            return text

        attempt = 0
        while attempt < retries:
            try:
                # Add a small delay to avoid Google Translate rate limits (5 req/sec)
                time.sleep(0.3)
                translated = self.translator.translate(text)
                return translated or text
            except Exception as e:
                if _is_rate_limit_error(e):
                    self._rate_limit_until = time.monotonic() + self.RATE_LIMIT_COOLDOWN_SEC
                    logger.info(
                        "Translation rate-limited by Google Translate; pausing translation for %ds and using original text.",
                        int(self.RATE_LIMIT_COOLDOWN_SEC),
                    )
                    return text

                attempt += 1
                if attempt >= retries:
                    logger.debug(f"Translation skipped after {retries} attempts for text '{text[:50]}...': {e}")
                    return text  # Fallback to original text
                time.sleep(1 * attempt)  # Exponential backoff
        return text

    def detect_and_translate(self, text: str) -> str:
        """
        Detects if text contains CJK characters (Chinese, Japanese, Korean)
        and translates if necessary.
        """
        if self._is_cjk(text):
            return self.translate_text(text)
        return text

    def _is_cjk(self, text: str) -> bool:
        """
        Checks if text contains Chinese, Japanese, or Korean characters.
        """
        for char in text:
            # CJK Unified Ideographs block
            if '\u4e00' <= char <= '\u9fff':
                return True
            # Hangul (Korean)
            if '\uac00' <= char <= '\ud7af':
                return True
            # Hiragana/Katakana (Japanese)
            if '\u3040' <= char <= '\u30ff':
                return True
        return False

# Global instance
translation_service = TranslationService()
