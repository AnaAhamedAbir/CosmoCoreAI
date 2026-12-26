"""add_backtest_result_snapshot

Revision ID: o5d6e7f8a9b0
Revises: n4c5d6e7f8a9
Create Date: 2026-12-26 16:00:00.000000

Add nullable `result_snapshot_gz` (BYTEA / LargeBinary) column on `backtests`
to persist zlib-compressed full backtest result snapshots beyond Redis 1h TTL.
Both upgrade and downgrade are idempotent.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "o5d6e7f8a9b0"
down_revision: Union[str, Sequence[str], None] = "n4c5d6e7f8a9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE_NAME = "backtests"
COLUMN_NAME = "result_snapshot_gz"


def _existing_column_names(inspector, table_name: str) -> set[str]:
    if not inspector.has_table(table_name):
        return set()
    return {col["name"] for col in inspector.get_columns(table_name) if col.get("name")}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(TABLE_NAME):
        return

    existing = _existing_column_names(inspector, TABLE_NAME)
    if COLUMN_NAME not in existing:
        if bind.dialect.name == "postgresql":
            op.execute(
                sa.text(
                    f"ALTER TABLE {TABLE_NAME} "
                    f"ADD COLUMN IF NOT EXISTS {COLUMN_NAME} BYTEA"
                )
            )
        else:
            op.add_column(
                TABLE_NAME,
                sa.Column(COLUMN_NAME, sa.LargeBinary(), nullable=True),
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(TABLE_NAME):
        return

    existing = _existing_column_names(inspector, TABLE_NAME)
    if COLUMN_NAME in existing:
        if bind.dialect.name == "postgresql":
            op.execute(
                sa.text(
                    f"ALTER TABLE {TABLE_NAME} "
                    f"DROP COLUMN IF EXISTS {COLUMN_NAME}"
                )
            )
        else:
            op.drop_column(TABLE_NAME, COLUMN_NAME)
