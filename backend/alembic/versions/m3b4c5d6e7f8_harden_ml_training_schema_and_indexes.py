"""harden_ml_training_schema_and_indexes

Revision ID: m3b4c5d6e7f8
Revises: l2a3b4c5d6e7
Create Date: 2026-12-25 17:40:00.000000

Harden Crypto ML Training Studio schema:
- Set ON DELETE SET NULL on custom_ml_models.fk_active_version_id so user/version cascades never deadlock
- Add missing lookup indexes on model_training_jobs, custom_ml_models, and model_versions
- Add market_type column on training_presets
- Add explicit server_defaults on training_presets.is_favorite and custom_ml_models auto-retrain columns
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "m3b4c5d6e7f8"
down_revision: Union[str, Sequence[str], None] = "l2a3b4c5d6e7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_index_names(inspector, table_name: str) -> set[str]:
    if not inspector.has_table(table_name):
        return set()
    return {idx["name"] for idx in inspector.get_indexes(table_name) if idx.get("name")}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    # 1. Update custom_ml_models.fk_active_version_id -> ON DELETE SET NULL
    if inspector.has_table("custom_ml_models") and inspector.has_table("model_versions"):
        fks = inspector.get_foreign_keys("custom_ml_models")
        active_fk = next(
            (
                fk
                for fk in fks
                if fk.get("name") == "fk_active_version_id"
                or fk.get("constrained_columns") == ["active_version_id"]
            ),
            None,
        )
        needs_recreate = True
        if active_fk:
            ondelete = (active_fk.get("options") or {}).get("ondelete")
            if isinstance(ondelete, str) and ondelete.upper() == "SET NULL" and active_fk.get("name") == "fk_active_version_id":
                needs_recreate = False
            elif active_fk.get("name"):
                op.drop_constraint(active_fk["name"], "custom_ml_models", type_="foreignkey")
        if needs_recreate:
            op.create_foreign_key(
                "fk_active_version_id",
                "custom_ml_models",
                "model_versions",
                ["active_version_id"],
                ["id"],
                ondelete="SET NULL",
            )

        # Backfill nulls and enforce server defaults on auto-retrain columns
        cols = {c["name"] for c in inspector.get_columns("custom_ml_models")}
        if "is_auto_retrain" in cols:
            op.execute("UPDATE custom_ml_models SET is_auto_retrain = 0 WHERE is_auto_retrain IS NULL")
            op.alter_column(
                "custom_ml_models",
                "is_auto_retrain",
                existing_type=sa.Integer(),
                server_default=sa.text("0"),
                existing_nullable=True,
            )
        if "retrain_interval_hours" in cols:
            op.execute("UPDATE custom_ml_models SET retrain_interval_hours = 6 WHERE retrain_interval_hours IS NULL")
            op.alter_column(
                "custom_ml_models",
                "retrain_interval_hours",
                existing_type=sa.Integer(),
                server_default=sa.text("6"),
                existing_nullable=True,
            )
        if "data_lookback_hours" in cols:
            op.execute("UPDATE custom_ml_models SET data_lookback_hours = 6.0 WHERE data_lookback_hours IS NULL")
            op.alter_column(
                "custom_ml_models",
                "data_lookback_hours",
                existing_type=sa.Float(),
                server_default=sa.text("6.0"),
                existing_nullable=True,
            )

        ml_indexes = _existing_index_names(inspector, "custom_ml_models")
        if "ix_custom_ml_models_user_market" not in ml_indexes:
            op.create_index(
                "ix_custom_ml_models_user_market",
                "custom_ml_models",
                ["user_id", "market_type"],
                unique=False,
            )

    # 2. Indexes on model_versions
    if inspector.has_table("model_versions"):
        mv_indexes = _existing_index_names(inspector, "model_versions")
        if "ix_model_versions_model_id" not in mv_indexes:
            op.create_index(
                "ix_model_versions_model_id",
                "model_versions",
                ["model_id"],
                unique=False,
            )

    # 3. Indexes on model_training_jobs
    if inspector.has_table("model_training_jobs"):
        job_indexes = _existing_index_names(inspector, "model_training_jobs")
        if "ix_model_training_jobs_user_market_created" not in job_indexes:
            op.create_index(
                "ix_model_training_jobs_user_market_created",
                "model_training_jobs",
                ["user_id", "market_type", "created_at"],
                unique=False,
            )
        if "ix_model_training_jobs_status" not in job_indexes:
            op.create_index(
                "ix_model_training_jobs_status",
                "model_training_jobs",
                ["status"],
                unique=False,
            )
        if "ix_model_training_jobs_output_model_id" not in job_indexes:
            op.create_index(
                "ix_model_training_jobs_output_model_id",
                "model_training_jobs",
                ["output_model_id"],
                unique=False,
            )

    # 4. training_presets: add market_type + server_default on is_favorite
    if inspector.has_table("training_presets"):
        preset_cols = {c["name"] for c in inspector.get_columns("training_presets")}
        if "market_type" not in preset_cols:
            op.add_column(
                "training_presets",
                sa.Column("market_type", sa.String(length=32), nullable=False, server_default="crypto"),
            )
        if "is_favorite" in preset_cols:
            op.execute("UPDATE training_presets SET is_favorite = false WHERE is_favorite IS NULL")
            op.alter_column(
                "training_presets",
                "is_favorite",
                existing_type=sa.Boolean(),
                server_default=sa.text("false"),
                existing_nullable=True,
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table("training_presets"):
        preset_cols = {c["name"] for c in inspector.get_columns("training_presets")}
        if "is_favorite" in preset_cols:
            op.alter_column(
                "training_presets",
                "is_favorite",
                existing_type=sa.Boolean(),
                server_default=None,
                existing_nullable=True,
            )
        if "market_type" in preset_cols:
            op.drop_column("training_presets", "market_type")

    if inspector.has_table("model_training_jobs"):
        job_indexes = _existing_index_names(inspector, "model_training_jobs")
        for idx_name in (
            "ix_model_training_jobs_output_model_id",
            "ix_model_training_jobs_status",
            "ix_model_training_jobs_user_market_created",
        ):
            if idx_name in job_indexes:
                op.drop_index(idx_name, table_name="model_training_jobs")

    if inspector.has_table("model_versions"):
        mv_indexes = _existing_index_names(inspector, "model_versions")
        if "ix_model_versions_model_id" in mv_indexes:
            op.drop_index("ix_model_versions_model_id", table_name="model_versions")

    if inspector.has_table("custom_ml_models"):
        ml_indexes = _existing_index_names(inspector, "custom_ml_models")
        if "ix_custom_ml_models_user_market" in ml_indexes:
            op.drop_index("ix_custom_ml_models_user_market", table_name="custom_ml_models")

        cols = {c["name"] for c in inspector.get_columns("custom_ml_models")}
        if "data_lookback_hours" in cols:
            op.alter_column(
                "custom_ml_models",
                "data_lookback_hours",
                existing_type=sa.Float(),
                server_default=None,
                existing_nullable=True,
            )
        if "retrain_interval_hours" in cols:
            op.alter_column(
                "custom_ml_models",
                "retrain_interval_hours",
                existing_type=sa.Integer(),
                server_default=None,
                existing_nullable=True,
            )
        if "is_auto_retrain" in cols:
            op.alter_column(
                "custom_ml_models",
                "is_auto_retrain",
                existing_type=sa.Integer(),
                server_default=None,
                existing_nullable=True,
            )

        fks = inspector.get_foreign_keys("custom_ml_models")
        if any(fk.get("name") == "fk_active_version_id" for fk in fks):
            op.drop_constraint("fk_active_version_id", "custom_ml_models", type_="foreignkey")
        if inspector.has_table("model_versions"):
            op.create_foreign_key(
                "fk_active_version_id",
                "custom_ml_models",
                "model_versions",
                ["active_version_id"],
                ["id"],
            )
