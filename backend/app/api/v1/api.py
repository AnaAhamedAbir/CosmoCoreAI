from fastapi import APIRouter
# ১. sentiment ইম্পোর্ট করো
from app.api.v1.endpoints import auth, users, market_data, strategies, backtest, bots, dashboard, trading, indicators, sentiment, education, arbitrage, system, notifications, grid_bot, analytics, on_chain, fng, market_discovery, block_trades, model_training

api_router = APIRouter()
from app.api.v1.endpoints import insider
api_router.include_router(insider.router, prefix="/insider", tags=["insider-trading"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(users.router, prefix="/users", tags=["users"])
api_router.include_router(market_data.router, prefix="/market-data", tags=["market-data"])
api_router.include_router(strategies.router, prefix="/strategies", tags=["strategies"])
api_router.include_router(backtest.router, prefix="/backtest", tags=["backtest"])
api_router.include_router(bots.router, prefix="/bots", tags=["bots"])
api_router.include_router(dashboard.router, prefix="/dashboard", tags=["dashboard"])
api_router.include_router(trading.router, prefix="/trading", tags=["trading"])
api_router.include_router(indicators.router, prefix="/indicators", tags=["indicators"])

from app.api.v1.endpoints import portfolio
api_router.include_router(portfolio.router, prefix="/portfolio", tags=["portfolio"])

# ২. রাউটারটি রেজিস্টার করো
api_router.include_router(sentiment.router, prefix="/sentiment", tags=["sentiment"])
api_router.include_router(fng.router, prefix="/fng", tags=["fng"])
api_router.include_router(education.router, prefix="/education", tags=["education"])
api_router.include_router(arbitrage.router, prefix="/arbitrage", tags=["arbitrage-engine"])
api_router.include_router(system.router, prefix="/system", tags=["system"])
api_router.include_router(notifications.router, prefix="/notifications", tags=["notifications"])
api_router.include_router(grid_bot.router, prefix="/grid-bot", tags=["grid-bot"])
from app.api.v1.endpoints import lead_lag
api_router.include_router(lead_lag.router, prefix="/lead-lag-bot", tags=["lead-lag-bot"])
api_router.include_router(analytics.router, prefix="/analytics", tags=["analytics"])
from app.api.v1.endpoints import market_regime
api_router.include_router(market_regime.router, prefix="/analytics", tags=["analytics"])
from app.api.v1.endpoints import whale_alerts, liquidation
api_router.include_router(whale_alerts.router, prefix="/whale-alerts", tags=["whale-alerts"])
api_router.include_router(liquidation.router, prefix="/liquidation", tags=["liquidation"])
api_router.include_router(on_chain.router, prefix="/on-chain", tags=["on-chain"])
api_router.include_router(market_discovery.router, prefix="/market", tags=["market-discovery"])

from app.api.v1.endpoints import event_driven
api_router.include_router(event_driven.router, prefix="/simulation", tags=["event-driven"])

from app.api.v1.endpoints import market_depth
api_router.include_router(market_depth.router, prefix="/market-depth", tags=["market-depth"])
api_router.include_router(block_trades.router, prefix="/block-trades", tags=["block-trades"])

from app.api.v1.endpoints import order_block_bot
api_router.include_router(order_block_bot.router, prefix="/order-block-bot", tags=["order-block-bot"])

from app.api.v1.endpoints import options
api_router.include_router(options.router, prefix="/options", tags=["options"])

from app.api.v1.endpoints import token_unlocks
api_router.include_router(token_unlocks.router, prefix="/token-unlocks", tags=["token-unlocks"])

from app.api.v1.endpoints import institutional
api_router.include_router(institutional.router, prefix="/institutional", tags=["institutional"])

from app.api.v1.endpoints import analyst
api_router.include_router(analyst.router, prefix="/analyst", tags=["analyst"])

from app.api.v1.endpoints import advanced_liquidation
api_router.include_router(advanced_liquidation.router, prefix="/advanced_liquidation", tags=["advanced-liquidation"])

from app.api.v1.endpoints import advanced_metrics
api_router.include_router(advanced_metrics.router, prefix="/advanced-metrics", tags=["advanced-metrics"])

from app.api.v1.endpoints import ml_models, dataset_merger, ml_prediction
api_router.include_router(ml_models.router, prefix="/ml-models", tags=["ml-models"])
api_router.include_router(ml_prediction.router, prefix="/ml-models", tags=["ml-models-prediction"])

api_router.include_router(model_training.router, prefix="/model-training", tags=["model-training"])
api_router.include_router(dataset_merger.router, prefix="/model-training/dataset", tags=["dataset-merger"])

from app.api.v1.endpoints import training_studio_tools, training_deploy
api_router.include_router(training_studio_tools.router, prefix="/model-training/tools", tags=["model-training-tools"])
api_router.include_router(training_deploy.router, prefix="/model-training/deploy", tags=["model-training-deploy"])

from app.api.v1.endpoints import forex_model_training
api_router.include_router(forex_model_training.router, prefix="/forex-model-training", tags=["forex-model-training"])

from app.api.v1.endpoints import derivatives_api
api_router.include_router(derivatives_api.router, prefix="/derivatives", tags=["derivatives"])

from app.api.v1.endpoints import nlp_api
api_router.include_router(nlp_api.router, prefix="/nlp-sentiment", tags=["nlp-sentiment"])

from app.api.v1.endpoints import sys_notifications
api_router.include_router(sys_notifications.router, prefix="/sys-notifications", tags=["sys-notifications"])

from app.api.v1.endpoints import sentinels
api_router.include_router(sentinels.router, prefix="/sentinels", tags=["sentinels"])

from app.api.v1.endpoints import task_command
api_router.include_router(task_command.router, prefix="/task-command", tags=["task-command"])

# Forex Automated Trading Router (Isolated Domain)
from app.forex import router as forex_router
api_router.include_router(forex_router.router, prefix="/forex", tags=["forex"])

# Sole-Owner Admin & SaaS Billing Routers
from app.api.v1.endpoints import admin as admin_endpoints, billing as billing_endpoints, ai_foundry as ai_foundry_endpoints, quant_ai as quant_ai_endpoints
api_router.include_router(admin_endpoints.router, prefix="/admin", tags=["owner-admin"])
api_router.include_router(billing_endpoints.router, prefix="/billing", tags=["billing"])
api_router.include_router(ai_foundry_endpoints.router, prefix="/ai-foundry", tags=["ai-foundry"])
api_router.include_router(quant_ai_endpoints.router, prefix="/quant-ai", tags=["quant-ai"])
