"""add_sentinel_tables

Revision ID: h8c9d0e1f2a3
Revises: g7b8c9d0e1f2
Create Date: 2026-11-29 20:40:00.000000

Persistent Sentinels: watchlists, watchlist items, server-side alerts and trigger history.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "h8c9d0e1f2a3"
down_revision: Union[str, Sequence[str], None] = "g7b8c9d0e1f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create Sentinel tables idempotently."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not inspector.has_table("sentinel_watchlists"):
        op.create_table(
            "sentinel_watchlists",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=64), nullable=False),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_sentinel_watchlists_id", "sentinel_watchlists", ["id"])
        op.create_index("ix_sentinel_watchlists_user_id", "sentinel_watchlists", ["user_id"])

    if not inspector.has_table("sentinel_watchlist_items"):
        op.create_table(
            "sentinel_watchlist_items",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("watchlist_id", sa.Integer(), nullable=False),
            sa.Column("exchange", sa.String(length=32), nullable=False, server_default="binance"),
            sa.Column("market", sa.String(length=16), nullable=False, server_default="spot"),
            sa.Column("symbol", sa.String(length=32), nullable=False),
            sa.Column("base_asset", sa.String(length=24), nullable=False),
            sa.Column("quote_asset", sa.String(length=24), nullable=False),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("added_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.ForeignKeyConstraint(["watchlist_id"], ["sentinel_watchlists.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("watchlist_id", "market", "symbol", name="uq_sentinel_watchlist_symbol"),
        )
        op.create_index("ix_sentinel_watchlist_items_id", "sentinel_watchlist_items", ["id"])
        op.create_index("ix_sentinel_watchlist_items_watchlist_id", "sentinel_watchlist_items", ["watchlist_id"])

    if not inspector.has_table("sentinel_alerts"):
        op.create_table(
            "sentinel_alerts",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("exchange", sa.String(length=32), nullable=False, server_default="binance"),
            sa.Column("market", sa.String(length=16), nullable=False, server_default="spot"),
            sa.Column("symbol", sa.String(length=32), nullable=False),
            sa.Column("base_asset", sa.String(length=24), nullable=False),
            sa.Column("quote_asset", sa.String(length=24), nullable=False),
            sa.Column("trigger_type", sa.String(length=32), nullable=False),
            sa.Column("params", sa.JSON(), nullable=False),
            sa.Column("status", sa.String(length=16), nullable=False, server_default="active"),
            sa.Column("frequency", sa.String(length=16), nullable=False, server_default="once"),
            sa.Column("cooldown_minutes", sa.Integer(), nullable=False, server_default="15"),
            sa.Column("channels", sa.JSON(), nullable=False),
            sa.Column("note", sa.String(length=280), nullable=True),
            sa.Column("armed", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("trigger_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("last_triggered_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_triggered_price", sa.Float(), nullable=True),
            sa.Column("last_triggered_value", sa.Float(), nullable=True),
            sa.Column("last_evaluated_bar", sa.Float(), nullable=True),
            sa.Column("last_error", sa.String(length=255), nullable=True),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_sentinel_alerts_id", "sentinel_alerts", ["id"])
        op.create_index("ix_sentinel_alerts_user_id", "sentinel_alerts", ["user_id"])
        op.create_index("ix_sentinel_alerts_symbol", "sentinel_alerts", ["symbol"])
        op.create_index("ix_sentinel_alerts_status", "sentinel_alerts", ["status"])
        op.create_index("ix_sentinel_alerts_status_market", "sentinel_alerts", ["status", "market"])

    if not inspector.has_table("sentinel_alert_events"):
        op.create_table(
            "sentinel_alert_events",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("alert_id", sa.Integer(), nullable=True),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("market", sa.String(length=16), nullable=False),
            sa.Column("symbol", sa.String(length=32), nullable=False),
            sa.Column("trigger_type", sa.String(length=32), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("message", sa.Text(), nullable=False),
            sa.Column("price", sa.Float(), nullable=True),
            sa.Column("value", sa.Float(), nullable=True),
            sa.Column("channels_delivered", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.ForeignKeyConstraint(["alert_id"], ["sentinel_alerts.id"], ondelete="SET NULL"),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_sentinel_alert_events_id", "sentinel_alert_events", ["id"])
        op.create_index("ix_sentinel_alert_events_alert_id", "sentinel_alert_events", ["alert_id"])
        op.create_index("ix_sentinel_alert_events_user_id", "sentinel_alert_events", ["user_id"])
        op.create_index("ix_sentinel_alert_events_created_at", "sentinel_alert_events", ["created_at"])


def downgrade() -> None:
    """Drop Sentinel tables."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for table in ("sentinel_alert_events", "sentinel_alerts", "sentinel_watchlist_items", "sentinel_watchlists"):
        if inspector.has_table(table):
            op.drop_table(table)
