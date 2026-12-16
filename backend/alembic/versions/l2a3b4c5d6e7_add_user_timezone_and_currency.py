"""add_user_timezone_and_currency

Revision ID: l2a3b4c5d6e7
Revises: k1f2a3b4c5d6
Create Date: 2026-12-16 13:12:00.000000

Persist user desk localization preferences (timezone & display currency) on users table
so Settings -> Profile preferences sync across devices and SessionMonitorService can
format trading session alerts in each user's preferred timezone.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "l2a3b4c5d6e7"
down_revision: Union[str, Sequence[str], None] = "k1f2a3b4c5d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add timezone and currency columns to users idempotently."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("users"):
        return

    existing_cols = {c["name"] for c in inspector.get_columns("users")}
    if "timezone" not in existing_cols:
        op.add_column(
            "users",
            sa.Column("timezone", sa.String(length=64), nullable=False, server_default="UTC"),
        )
    if "currency" not in existing_cols:
        op.add_column(
            "users",
            sa.Column("currency", sa.String(length=16), nullable=False, server_default="USD"),
        )


def downgrade() -> None:
    """Drop timezone and currency columns from users if present."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("users"):
        return

    existing_cols = {c["name"] for c in inspector.get_columns("users")}
    if "currency" in existing_cols:
        op.drop_column("users", "currency")
    if "timezone" in existing_cols:
        op.drop_column("users", "timezone")
