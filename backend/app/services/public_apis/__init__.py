"""
Modular Public API Intelligence Package for CosmoCoreAI Sentiment Engine.
Aggregates verified public-apis providers with Redis + stale-while-revalidate caching.
"""

from app.services.public_apis.crypto_market_provider import (
    crypto_market_provider,
    normalize_base_symbol,
)
from app.services.public_apis.dev_activity_provider import dev_activity_provider
from app.services.public_apis.http_cache import public_http
from app.services.public_apis.macro_provider import macro_provider
from app.services.public_apis.news_social_provider import news_social_provider
from app.services.public_apis.onchain_provider import onchain_telemetry_provider

__all__ = [
    "public_http",
    "crypto_market_provider",
    "normalize_base_symbol",
    "news_social_provider",
    "dev_activity_provider",
    "macro_provider",
    "onchain_telemetry_provider",
]
