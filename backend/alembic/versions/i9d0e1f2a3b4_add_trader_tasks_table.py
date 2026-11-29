"""add_trader_tasks_table

Revision ID: i9d0e1f2a3b4
Revises: h8c9d0e1f2a3
Create Date: 2026-11-29 21:30:00.000000

Persistent multi-tenant trader_tasks table for Task Command.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "i9d0e1f2a3b4"
down_revision: Union[str, Sequence[str], None] = "h8c9d0e1f2a3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create trader_tasks table idempotently."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("trader_tasks"):
        return

    op.create_table(
        "trader_tasks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("priority", sa.String(length=16), nullable=False, server_default="medium"),
        sa.Column("category", sa.String(length=32), nullable=False, server_default="general"),
        sa.Column("linked_symbol", sa.String(length=32), nullable=True),
        sa.Column("linked_view", sa.String(length=48), nullable=True),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_trader_tasks_id", "trader_tasks", ["id"])
    op.create_index("ix_trader_tasks_user_id", "trader_tasks", ["user_id"])
    op.create_index("ix_trader_tasks_status", "trader_tasks", ["status"])
    op.create_index("ix_trader_tasks_user_status", "trader_tasks", ["user_id", "status"])


def downgrade() -> None:
    """Drop trader_tasks table."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("trader_tasks"):
        op.drop_table("trader_tasks")
