"""add_backtests_owner_created_index

Revision ID: n4c5d6e7f8a9
Revises: m3b4c5d6e7f8
Create Date: 2026-12-26 12:30:00.000000

Add composite lookup index `idx_backtests_owner_created` on
`backtests (owner_id, created_at)` to accelerate per-tenant `/api/v1/backtest/history`
queries and ownership lookups at SaaS scale. Both upgrade and downgrade are idempotent.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "n4c5d6e7f8a9"
down_revision: Union[str, Sequence[str], None] = "m3b4c5d6e7f8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

INDEX_NAME = "idx_backtests_owner_created"
TABLE_NAME = "backtests"


def _existing_index_names(inspector, table_name: str) -> set[str]:
    if not inspector.has_table(table_name):
        return set()
    return {idx["name"] for idx in inspector.get_indexes(table_name) if idx.get("name")}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(TABLE_NAME):
        return

    existing = _existing_index_names(inspector, TABLE_NAME)
    if INDEX_NAME not in existing:
        if bind.dialect.name == "postgresql":
            op.execute(
                sa.text(
                    f"CREATE INDEX IF NOT EXISTS {INDEX_NAME} "
                    f"ON {TABLE_NAME} (owner_id, created_at)"
                )
            )
        else:
            op.create_index(
                INDEX_NAME,
                TABLE_NAME,
                ["owner_id", "created_at"],
                unique=False,
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(TABLE_NAME):
        return

    existing = _existing_index_names(inspector, TABLE_NAME)
    if INDEX_NAME in existing:
        if bind.dialect.name == "postgresql":
            op.execute(sa.text(f"DROP INDEX IF EXISTS {INDEX_NAME}"))
        else:
            op.drop_index(INDEX_NAME, table_name=TABLE_NAME)
