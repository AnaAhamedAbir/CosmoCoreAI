"""add_google_sso_columns

Revision ID: j0e1f2a3b4c5
Revises: i9d0e1f2a3b4
Create Date: 2026-11-30 11:45:00.000000

Add google_sub and auth_provider columns to users and allow nullable hashed_password
for Google-authenticated SaaS accounts.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "j0e1f2a3b4c5"
down_revision: Union[str, Sequence[str], None] = "i9d0e1f2a3b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add Google SSO columns to users idempotently."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("users"):
        return

    existing_cols = {c["name"] for c in inspector.get_columns("users")}
    existing_indexes = {idx["name"] for idx in inspector.get_indexes("users")}

    if "google_sub" not in existing_cols:
        op.add_column("users", sa.Column("google_sub", sa.String(), nullable=True))

    if "ix_users_google_sub" not in existing_indexes:
        op.create_index("ix_users_google_sub", "users", ["google_sub"], unique=True)

    if "auth_provider" not in existing_cols:
        op.add_column(
            "users",
            sa.Column("auth_provider", sa.String(length=32), nullable=False, server_default="local"),
        )

    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column("hashed_password", existing_type=sa.String(), nullable=True)


def downgrade() -> None:
    """Revert Google SSO columns from users."""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("users"):
        return

    existing_cols = {c["name"] for c in inspector.get_columns("users")}
    existing_indexes = {idx["name"] for idx in inspector.get_indexes("users")}

    if "ix_users_google_sub" in existing_indexes:
        op.drop_index("ix_users_google_sub", table_name="users")

    if "auth_provider" in existing_cols:
        op.drop_column("users", "auth_provider")

    if "google_sub" in existing_cols:
        op.drop_column("users", "google_sub")
