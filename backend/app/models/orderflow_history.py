from sqlalchemy import BigInteger, Column, DateTime, Float, Index, JSON, String, UniqueConstraint
from sqlalchemy.sql import func
from app.db.base_class import Base


class FootprintBarHistory(Base):
    """
    Long-term persistent 1-minute real trade-clustered Footprint bars.
    Aggregated cleanly on read into any higher timeframe (1m, 3m, 5m, 15m, 30m, 1h, 4h, 1d).
    """

    __tablename__ = "footprint_bar_history"
    __table_args__ = (
        UniqueConstraint("exchange", "symbol", "bar_time", name="uq_footprint_bar_ex_sym_time"),
        Index("idx_footprint_bar_lookup", "exchange", "symbol", "bar_time"),
        {"extend_existing": True},
    )

    id = Column(BigInteger, primary_key=True, index=True, autoincrement=True)
    exchange = Column(String(32), nullable=False, index=True)
    symbol = Column(String(64), nullable=False, index=True)
    bar_time = Column(BigInteger, nullable=False, index=True)

    open = Column(Float, nullable=False)
    high = Column(Float, nullable=False)
    low = Column(Float, nullable=False)
    close = Column(Float, nullable=False)
    step = Column(Float, nullable=False)

    # Compact mapping: {"price_str": [bid_volume, ask_volume], ...}
    levels = Column(JSON, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class L2HeatmapSnapshotHistory(Base):
    """
    Long-term persistent price-bucketed L2 resting liquidity snapshots.
    Supports instant 24h+ historical Bookmap / L2 Heatmap hydration across page loads & restarts.
    """

    __tablename__ = "l2_heatmap_snapshot_history"
    __table_args__ = (
        UniqueConstraint("exchange", "symbol", "snap_time", name="uq_l2_heatmap_ex_sym_time"),
        Index("idx_l2_heatmap_lookup", "exchange", "symbol", "snap_time"),
        {"extend_existing": True},
    )

    id = Column(BigInteger, primary_key=True, index=True, autoincrement=True)
    exchange = Column(String(32), nullable=False, index=True)
    symbol = Column(String(64), nullable=False, index=True)
    snap_time = Column(BigInteger, nullable=False, index=True)

    mid_price = Column(Float, nullable=False)
    bucket_size = Column(Float, nullable=False)

    # Compact array: [{"price": p, "volume": v, "notional": n, "type": "bid"|"ask"}, ...]
    levels = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
