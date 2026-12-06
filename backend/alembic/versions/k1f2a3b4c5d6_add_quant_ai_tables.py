"""add_quant_ai_tables

Revision ID: k1f2a3b4c5d6
Revises: j0e1f2a3b4c5
Create Date: 2026-12-06 09:25:00.000000

Create persistent multi-tenant quant_ai_sessions and quant_ai_messages tables
for the Quant AI Copilot SaaS feature.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "k1f2a3b4c5d6"
down_revision: Union[str, Sequence[str], None] = "j0e1f2a3b4c5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create quant_ai_sessions and quant_ai_messages tables idempotently."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if not inspector.has_table("quant_ai_sessions"):
        op.create_table(
            "quant_ai_sessions",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("title", sa.String(length=160), nullable=False, server_default="New Quant Session"),
            sa.Column("view_context", sa.String(length=64), nullable=True),
            sa.Column("symbol", sa.String(length=40), nullable=True),
            sa.Column("exchange", sa.String(length=32), nullable=True),
            sa.Column("timeframe", sa.String(length=16), nullable=True),
            sa.Column("provider_used", sa.String(length=32), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_quant_ai_sessions_id", "quant_ai_sessions", ["id"])
        op.create_index("ix_quant_ai_sessions_user_id", "quant_ai_sessions", ["user_id"])
        op.create_index("ix_quant_ai_sessions_user_updated", "quant_ai_sessions", ["user_id", "updated_at"])

    if not inspector.has_table("quant_ai_messages"):
        op.create_table(
            "quant_ai_messages",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("session_id", sa.Integer(), nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("role", sa.String(length=16), nullable=False),
            sa.Column("content", sa.Text(), nullable=False),
            sa.Column("provider_used", sa.String(length=32), nullable=True),
            sa.Column("context_summary", sa.JSON(), nullable=True),
            sa.Column("actions", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
            sa.ForeignKeyConstraint(["session_id"], ["quant_ai_sessions.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_quant_ai_messages_id", "quant_ai_messages", ["id"])
        op.create_index("ix_quant_ai_messages_session_id", "quant_ai_messages", ["session_id", "id"])
        op.create_index("ix_quant_ai_messages_user_id", "quant_ai_messages", ["user_id"])


def downgrade() -> None:
    """Drop quant_ai_messages and quant_ai_sessions tables."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("quant_ai_messages"):
        op.drop_table("quant_ai_messages")
    if inspector.has_table("quant_ai_sessions"):
        op.drop_table("quant_ai_sessions")
