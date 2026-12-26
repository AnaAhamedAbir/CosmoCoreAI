"""
Safe, Idempotent Production Migration Runner for VPS Startup (`prestart.sh`)
============================================================================
1. Waits for PostgreSQL connectivity (bounded retries, cleanly closes connections).
2. Acquires a PostgreSQL session advisory lock so concurrent boots never race.
3. Detects legacy `Base.metadata.create_all()` databases that already contain
   core tables (`users`) but lack an `alembic_version` row, stamping them to the
   pre-index baseline (`m3b4c5d6e7f8`) before upgrading so existing tables do not
   collide while newer idempotent migrations still apply cleanly.
4. Runs `alembic upgrade head` and verifies the final stamped revision.
"""

import os
import sys
import time
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from app.core.config import settings

# Stable arbitrary 32-bit key for PostgreSQL session advisory lock
MIGRATION_ADVISORY_LOCK_KEY = 72839401
# Baseline revision stamped ONLY on legacy create_all DBs missing alembic_version
LEGACY_CREATE_ALL_STAMP_REV = "m3b4c5d6e7f8"


def _get_alembic_config() -> Config:
    backend_root = Path(__file__).resolve().parent.parent
    ini_path = backend_root / "alembic.ini"
    cfg = Config(str(ini_path))
    cfg.set_main_option("script_location", str(backend_root / "alembic"))
    cfg.set_main_option("sqlalchemy.url", settings.DATABASE_URL)
    return cfg


def wait_for_db(database_url: str, max_attempts: int = 60, delay_seconds: float = 1.0) -> None:
    engine = create_engine(database_url, pool_pre_ping=True)
    try:
        for attempt in range(1, max_attempts + 1):
            try:
                with engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
                print("[Migrations] Database connection ready.", flush=True)
                return
            except Exception as exc:
                if attempt >= max_attempts:
                    raise RuntimeError(
                        f"Database unavailable after {max_attempts} attempts: {exc}"
                    ) from exc
                if attempt == 1 or attempt % 5 == 0:
                    print(
                        f"[Migrations] Waiting for database ({attempt}/{max_attempts})...",
                        flush=True,
                    )
                time.sleep(delay_seconds)
    finally:
        engine.dispose()


def _detect_needs_legacy_stamp(conn) -> bool:
    """
    Return True if core app tables (`users`) already exist (e.g. legacy create_all VPS DB)
    but `alembic_version` table is missing or empty.
    """
    insp = inspect(conn)
    if not insp.has_table("users"):
        return False
    if not insp.has_table("alembic_version"):
        return True
    rows = conn.execute(text("SELECT version_num FROM alembic_version")).fetchall()
    return len(rows) == 0


def run_safe_migrations() -> None:
    database_url = os.getenv("DATABASE_URL") or settings.DATABASE_URL
    if not database_url:
        raise RuntimeError("DATABASE_URL is not configured.")

    wait_for_db(database_url)
    alembic_cfg = _get_alembic_config()
    alembic_cfg.set_main_option("sqlalchemy.url", database_url)

    lock_engine = create_engine(database_url, pool_pre_ping=True)
    is_pg = lock_engine.dialect.name == "postgresql"

    try:
        with lock_engine.connect() as lock_conn:
            if is_pg:
                lock_conn.execute(
                    text("SELECT pg_advisory_lock(:key)"),
                    {"key": MIGRATION_ADVISORY_LOCK_KEY},
                )
                lock_conn.commit()
            try:
                if _detect_needs_legacy_stamp(lock_conn):
                    print(
                        f"[Migrations] Legacy create_all database detected (missing alembic_version). "
                        f"Stamping baseline {LEGACY_CREATE_ALL_STAMP_REV} before upgrading...",
                        flush=True,
                    )
                    command.stamp(alembic_cfg, LEGACY_CREATE_ALL_STAMP_REV)

                print("[Migrations] Running alembic upgrade head...", flush=True)
                command.upgrade(alembic_cfg, "head")

                # Log final applied revision cleanly
                insp = inspect(lock_conn)
                if insp.has_table("alembic_version"):
                    versions = [
                        r[0]
                        for r in lock_conn.execute(
                            text("SELECT version_num FROM alembic_version")
                        ).fetchall()
                    ]
                    print(f"[Migrations] Database up to date at revision: {versions}", flush=True)
            finally:
                if is_pg:
                    try:
                        lock_conn.execute(
                            text("SELECT pg_advisory_unlock(:key)"),
                            {"key": MIGRATION_ADVISORY_LOCK_KEY},
                        )
                        lock_conn.commit()
                    except Exception:
                        pass
    finally:
        lock_engine.dispose()


if __name__ == "__main__":
    try:
        run_safe_migrations()
    except Exception as exc:
        print(f"[Migrations] FATAL: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
