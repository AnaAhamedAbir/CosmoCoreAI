"""
Unit tests for Module #8 — Live Account Execution Overlay (MFE / MAE & Slippage Quant Analyzer).
Validates Exness deal assembly, BUY/SELL MFE & MAE calculation, open-trade live tracking,
SL/TP quantitative calibration, execution tilt guard, and Pydantic schema parity.
"""

from datetime import datetime, timezone

from app.forex.schemas import ForexExecutionAnalyticsResponse
from app.forex.services.base_broker import ForexCandle
from app.forex.services.quant.execution_analytics_engine import (
    assemble_broker_deals_to_trades,
    build_execution_analytics_snapshot,
    evaluate_execution_edge_bot_guard,
)


def _make_candles(base_ts: int, step: int, ohlc_list):
    return [
        ForexCandle(
            time=base_ts + i * step,
            open=o,
            high=h,
            low=l,
            close=c,
            volume=100.0,
        )
        for i, (o, h, l, c) in enumerate(ohlc_list)
    ]


def test_exness_deal_pairing_partial_close_and_db_enrichment():
    base_ts = 1_710_000_000
    deals = [
        # Opening BUY deal on EURUSDm (Exness Standard suffix)
        {
            "deal_id": "d1",
            "position_id": "EX-101",
            "entry": "in",
            "side": "buy",
            "symbol": "EURUSDm",
            "volume": 0.20,
            "price": 1.0800,
            "profit": 0.0,
            "commission": -0.70,
            "swap": 0.0,
            "time": datetime.fromtimestamp(base_ts + 900, tz=timezone.utc).isoformat(),
        },
        # Partial close #1 (0.10 lot at 1.0820)
        {
            "deal_id": "d2",
            "position_id": "EX-101",
            "entry": "out",
            "side": "sell",
            "symbol": "EURUSDm",
            "volume": 0.10,
            "price": 1.0820,
            "profit": 20.0,
            "commission": -0.35,
            "swap": -0.20,
            "time": datetime.fromtimestamp(base_ts + 2700, tz=timezone.utc).isoformat(),
        },
        # Partial close #2 (0.10 lot at 1.0840) -> VWAP exit = 1.0830
        {
            "deal_id": "d3",
            "position_id": "EX-101",
            "entry": "out",
            "side": "sell",
            "symbol": "EURUSDm",
            "volume": 0.10,
            "price": 1.0840,
            "profit": 40.0,
            "commission": -0.35,
            "swap": -0.30,
            "time": datetime.fromtimestamp(base_ts + 3600, tz=timezone.utc).isoformat(),
        },
        # Unrelated symbol deal (must be filtered out)
        {
            "deal_id": "d4",
            "position_id": "EX-999",
            "entry": "in",
            "side": "buy",
            "symbol": "GBPUSDm",
            "volume": 0.10,
            "price": 1.2600,
            "profit": 0.0,
            "time": datetime.fromtimestamp(base_ts + 900, tz=timezone.utc).isoformat(),
        },
    ]
    db_trades = [
        {
            "id": 77,
            "external_position_id": "EX-101",
            "pair": "EUR/USD",
            "side": "BUY",
            "lot_size": 0.20,
            "entry_price": 1.0800,
            "stop_loss": 1.0785,
            "take_profit": 1.0845,
            "is_paper": False,
            "status": "CLOSED",
            "opened_at": datetime.fromtimestamp(base_ts + 900, tz=timezone.utc),
            "closed_at": datetime.fromtimestamp(base_ts + 3600, tz=timezone.utc),
            "bot_id": 5,
        }
    ]

    assembled = assemble_broker_deals_to_trades(
        symbol="EUR/USD",
        broker_deals=deals,
        db_trades=db_trades,
    )
    assert len(assembled) == 1
    t = assembled[0]
    assert t["position_id"] == "EX-101"
    assert t["side"] == "BUY"
    assert abs(t["exit_price"] - 1.0830) < 1e-6
    assert abs(t["pnl_usd"] - 60.0) < 1e-6
    assert abs(t["commission_usd"] - (-1.40)) < 1e-6
    assert abs(t["swap_usd"] - (-0.50)) < 1e-6
    assert t["stop_loss"] == 1.0785
    assert t["take_profit"] == 1.0845
    assert t["bot_id"] == 5
    assert t["source"] == "broker_deals"


def test_single_leg_external_close_deal_infers_entry_price_from_profit():
    base_ts = 1_710_050_000
    # Externally opened BUY position on EUR/USD (0.10 lot = $1/pip) closed via SELL deal at 1.0920 with +$25 profit
    deals = [
        {
            "deal_id": "ext-close-1",
            "position_id": "EX-EXT-7",
            "entry": "out",
            "side": "sell",
            "symbol": "EURUSDm",
            "volume": 0.10,
            "price": 1.0920,
            "profit": 25.0,
            "commission": -0.35,
            "swap": 0.0,
            "time": datetime.fromtimestamp(base_ts + 900, tz=timezone.utc).isoformat(),
        }
    ]
    assembled = assemble_broker_deals_to_trades(symbol="EUR/USD", broker_deals=deals)
    assert len(assembled) == 1
    t = assembled[0]
    assert t["side"] == "BUY"
    assert abs(t["entry_price"] - 1.0895) < 1e-5  # 1.0920 - 25p = 1.0895
    assert abs(t["exit_price"] - 1.0920) < 1e-5


def test_out_of_window_trades_do_not_dilute_mfe_mae_or_optimal_sl():
    base_ts = 1_710_300_000
    step = 900
    candles = _make_candles(
        base_ts,
        step,
        [
            (1.1000, 1.1010, 1.0988, 1.1005),  # dips 12p MAE
            (1.1005, 1.1030, 1.1002, 1.1025),  # +30p MFE, exit +25p
        ],
    )
    # 1 in-window trade (12p MAE, 30p MFE) + 4 older out-of-window trades (no candles -> 0p synthetic MAE)
    trades = [
        {
            "trade_id": f"old-{i}",
            "position_id": f"OLD-{i}",
            "side": "BUY",
            "status": "CLOSED",
            "source": "broker_deals",
            "lot_size": 0.10,
            "entry_price": 1.0900,
            "exit_price": 1.0915,
            "pnl_usd": 15.0,
            "entry_time": base_ts - 86400 * (i + 2),
            "exit_time": base_ts - 86400 * (i + 2) + 3600,
        }
        for i in range(4)
    ] + [
        {
            "trade_id": "recent-1",
            "position_id": "REC-1",
            "side": "BUY",
            "status": "CLOSED",
            "source": "broker_deals",
            "lot_size": 0.10,
            "entry_price": 1.1000,
            "exit_price": 1.1025,
            "pnl_usd": 25.0,
            "entry_time": base_ts + 30,
            "exit_time": base_ts + step + 300,
        }
    ]
    snap = build_execution_analytics_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        trades=trades,
        is_simulated=False,
    )
    val = ForexExecutionAnalyticsResponse.model_validate(snap)
    assert val.summary.total_trades == 5
    assert val.summary.visible_on_chart_trades == 1
    # Win rate & PnL reflect ALL 5 trades, while Avg MAE & Optimal SL reflect the candle-aligned trade (12p, not 2.4p!)
    assert val.summary.wins == 5
    assert abs(val.summary.avg_mae_pips - 12.0) < 0.05
    assert abs((val.summary.optimal_sl_pips or 0.0) - 13.2) < 0.15


def test_buy_and_sell_mfe_mae_slippage_sl_tp_optimizer_and_schema_parity():
    base_ts = 1_710_100_000
    step = 900  # 15m candles
    candles = _make_candles(
        base_ts,
        step,
        [
            # idx 0..7
            (1.1000, 1.1008, 1.0994, 1.1004),  # 0: BUY entry ~1.1001, dips to 1.0994 (-7p MAE)
            (1.1004, 1.1022, 1.1001, 1.1018),  # 1
            (1.1018, 1.1036, 1.1015, 1.1030),  # 2: Peak MFE = 1.1036 (+35p MFE)
            (1.1030, 1.1032, 1.1020, 1.1025),  # 3: BUY exit = 1.1026 (+25p realized, 10p giveback)
            (1.1025, 1.1033, 1.1018, 1.1020),  # 4: SELL entry ~1.1024, spikes to 1.1033 (-9p MAE)
            (1.1020, 1.1022, 1.0996, 1.1002),  # 5: Peak SELL MFE = 1.0996 (+28p MFE)
            (1.1002, 1.1010, 1.0999, 1.1006),  # 6: SELL exit = 1.1004 (+20p realized, 8p giveback)
            (1.1006, 1.1016, 1.0984, 1.0988),  # 7: Loser BUY entry 1.1006 -> exit 1.0990 (-16p)
        ],
    )
    trades = [
        {
            "trade_id": "t1",
            "position_id": "P1",
            "side": "BUY",
            "status": "CLOSED",
            "source": "broker_deals",
            "lot_size": 0.10,
            "entry_price": 1.1001,
            "exit_price": 1.1026,
            "stop_loss": 1.0981,   # 20p risk
            "take_profit": 1.1041, # 40p TP
            "pnl_usd": 25.0,
            "commission_usd": -0.70,
            "swap_usd": 0.0,
            "entry_time": base_ts + 30,
            "exit_time": base_ts + 3 * step + 120,
        },
        {
            "trade_id": "t2",
            "position_id": "P2",
            "side": "SELL",
            "status": "CLOSED",
            "source": "broker_deals",
            "lot_size": 0.10,
            "entry_price": 1.1024,
            "exit_price": 1.1004,
            "stop_loss": 1.1044,   # 20p risk
            "take_profit": 1.0994, # 30p TP
            "pnl_usd": 20.0,
            "commission_usd": -0.70,
            "swap_usd": -0.30,
            "entry_time": base_ts + 4 * step + 60,
            "exit_time": base_ts + 6 * step + 60,
        },
        {
            "trade_id": "t3",
            "position_id": "P3",
            "side": "BUY",
            "status": "CLOSED",
            "source": "broker_deals",
            "lot_size": 0.10,
            "entry_price": 1.1006,
            "exit_price": 1.0990,
            "stop_loss": 1.0986,
            "take_profit": 1.1036,
            "pnl_usd": -16.0,
            "commission_usd": -0.70,
            "swap_usd": 0.0,
            "entry_time": base_ts + 7 * step + 10,
            "exit_time": base_ts + 7 * step + 600,
        },
    ]

    snap = build_execution_analytics_snapshot(
        broker="exness",
        symbol="EUR/USD",
        timeframe="15m",
        candles=candles,
        trades=trades,
        is_simulated=False,
    )
    validated = ForexExecutionAnalyticsResponse.model_validate(snap)
    assert validated.summary.total_trades == 3
    assert validated.summary.wins == 2
    assert validated.summary.losses == 1
    assert validated.summary.visible_on_chart_trades == 3

    t1 = validated.trades[0]
    assert abs(t1.mfe_pips - 35.0) < 0.05
    assert abs(t1.mae_pips - 7.0) < 0.05
    assert abs(t1.realized_pips - 25.0) < 0.05
    assert abs(t1.giveback_pips - 10.0) < 0.05
    assert t1.mfe_time == base_ts + 2 * step
    assert t1.mae_time == base_ts
    assert abs((t1.mfe_r or 0) - 1.75) < 0.05
    assert abs(t1.estimated_slippage_pips - 1.0) < 0.05  # 1.1001 fill vs 1.1000 bar open

    t2 = validated.trades[1]
    assert abs(t2.mfe_pips - 28.0) < 0.05
    assert abs(t2.mae_pips - 9.0) < 0.05
    assert abs(t2.realized_pips - 20.0) < 0.05
    assert t2.mfe_time == base_ts + 5 * step

    # Summary checks: Edge Ratio > 1.5, Optimal SL calibrated to winning MAE (~9.5p vs 20p actual)
    assert validated.summary.edge_ratio > 1.5
    assert validated.summary.optimal_sl_pips is not None
    assert 8.0 <= validated.summary.optimal_sl_pips <= 12.0
    assert validated.summary.optimal_tp_pips is not None
    assert 28.0 <= validated.summary.optimal_tp_pips <= 36.0
    assert validated.summary.total_cost_drag_usd == 2.40  # 3*0.70 comm + 0.30 swap
    assert validated.summary.execution_grade in ("A+", "A", "B")
    assert "Tighten SL" in validated.summary.sl_insight


def test_open_trade_live_spot_and_empty_history_and_tilt_guard():
    base_ts = 1_710_200_000
    step = 900
    candles = _make_candles(
        base_ts,
        step,
        [
            (2350.0, 2354.0, 2348.5, 2352.0),
            (2352.0, 2357.5, 2351.0, 2355.0),
        ],
    )
    open_trades = [
        {
            "trade_id": "open-xau",
            "position_id": "XAU-1",
            "side": "BUY",
            "status": "OPEN",
            "source": "paper_db",
            "is_paper": True,
            "lot_size": 0.10,
            "entry_price": 2350.5,
            "exit_price": None,
            "stop_loss": 2346.5,
            "take_profit": 2362.5,
            "entry_time": base_ts + 100,
            "exit_time": None,
        }
    ]
    snap = build_execution_analytics_snapshot(
        broker="exness",
        symbol="XAU/USD",
        timeframe="15m",
        candles=candles,
        trades=open_trades,
        spot_override=2359.0,  # Live spot beyond candle high -> updates floating MFE!
        is_simulated=True,
    )
    val = ForexExecutionAnalyticsResponse.model_validate(snap)
    assert val.summary.open_trades == 1
    assert val.summary.closed_trades == 0
    tr = val.trades[0]
    assert tr.outcome == "OPEN"
    assert abs(tr.mfe_pips - 85.0) < 0.2  # (2359.0 - 2350.5) / 0.1 = 85p
    assert abs(tr.mae_pips - 20.0) < 0.2  # (2350.5 - 2348.5) / 0.1 = 20p

    # Empty history must never divide by zero
    empty = build_execution_analytics_snapshot(
        broker="exness",
        symbol="USD/JPY",
        timeframe="15m",
        candles=candles,
        trades=[],
        is_simulated=True,
    )
    empty_val = ForexExecutionAnalyticsResponse.model_validate(empty)
    assert empty_val.summary.execution_grade == "N/A"
    assert empty_val.summary.data_source == "empty"
    assert empty_val.summary.edge_ratio == 0.0

    # Tilt / Slippage Guard checks
    ok_streak, msg_streak = evaluate_execution_edge_bot_guard(
        {"closed_trades": 5, "current_losing_streak": 3, "avg_slippage_pips": 0.4, "edge_ratio": 1.4},
        max_consecutive_losses=3,
    )
    assert not ok_streak and "Tilt Guard" in msg_streak

    ok_slip, msg_slip = evaluate_execution_edge_bot_guard(
        {"closed_trades": 4, "current_losing_streak": 0, "avg_slippage_pips": 3.1, "edge_ratio": 1.5},
        max_avg_slippage_pips=2.5,
    )
    assert not ok_slip and "Slippage Guard" in msg_slip

    ok_clean, _ = evaluate_execution_edge_bot_guard(
        {"closed_trades": 6, "current_losing_streak": 1, "avg_slippage_pips": 0.4, "edge_ratio": 1.8, "execution_grade": "A"},
        max_consecutive_losses=3,
        max_avg_slippage_pips=2.5,
        min_edge_ratio=1.2,
    )
    assert ok_clean
