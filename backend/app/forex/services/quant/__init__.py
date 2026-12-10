"""
Modular Forex Quantitative Engines Package.

Each indicator/analytics module lives in its own self-contained file under
`app.forex.services.quant` exposing:
  1. A pure snapshot builder (`build_*_snapshot`) operating on cached Exness candles / live L1 ticks
  2. An optional automated trading gate (`evaluate_*_bot_confirmation`) for ForexBotLab
"""

from app.forex.services.quant.cross_pair_smt_engine import (
    STRENGTH_BASKET_PAIRS,
    build_cross_pair_smt_snapshot,
    evaluate_smt_bot_confirmation,
    resolve_smt_peer,
)
from app.forex.services.quant.execution_analytics_engine import (
    assemble_broker_deals_to_trades,
    build_execution_analytics_snapshot,
    evaluate_execution_edge_bot_guard,
)
from app.forex.services.quant.execution_guard_overlay_engine import (
    build_execution_overlay_snapshot,
)
from app.forex.services.quant.regime_cone_engine import (
    build_regime_cone_snapshot,
    evaluate_regime_bot_confirmation,
)
from app.forex.services.quant.session_vwap_engine import (
    build_session_vwap_snapshot,
    evaluate_session_vwap_bot_confirmation,
)
from app.forex.services.quant.hawkes_iceberg_engine import (
    ForexHawkesTickStore,
    build_hawkes_iceberg_snapshot,
    evaluate_hawkes_bot_confirmation,
    forex_hawkes_store,
    publish_hawkes_telemetry_redis,
    read_hawkes_telemetry_redis_sync,
)
from app.forex.services.quant.liquidity_heatmap_engine import (
    build_liquidity_heatmap_snapshot,
    evaluate_liquidity_heatmap_bot_confirmation,
)
from app.forex.services.quant.toxicity_vpin_engine import (
    ForexToxicityTickStore,
    build_toxicity_vpin_snapshot,
    evaluate_toxicity_bot_confirmation,
    forex_toxicity_store,
    publish_toxicity_telemetry_redis,
    read_toxicity_telemetry_redis_sync,
)

__all__ = [
    "ForexHawkesTickStore",
    "ForexToxicityTickStore",
    "STRENGTH_BASKET_PAIRS",
    "assemble_broker_deals_to_trades",
    "build_cross_pair_smt_snapshot",
    "build_execution_analytics_snapshot",
    "build_execution_overlay_snapshot",
    "build_hawkes_iceberg_snapshot",
    "build_liquidity_heatmap_snapshot",
    "build_regime_cone_snapshot",
    "build_session_vwap_snapshot",
    "build_toxicity_vpin_snapshot",
    "evaluate_execution_edge_bot_guard",
    "evaluate_hawkes_bot_confirmation",
    "evaluate_liquidity_heatmap_bot_confirmation",
    "evaluate_regime_bot_confirmation",
    "evaluate_session_vwap_bot_confirmation",
    "evaluate_smt_bot_confirmation",
    "evaluate_toxicity_bot_confirmation",
    "forex_hawkes_store",
    "forex_toxicity_store",
    "publish_hawkes_telemetry_redis",
    "publish_toxicity_telemetry_redis",
    "read_hawkes_telemetry_redis_sync",
    "read_toxicity_telemetry_redis_sync",
    "resolve_smt_peer",
]
