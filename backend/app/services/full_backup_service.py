"""
Full Platform Backup & Restore Service (1-Click Zero-Code Owner Console)
========================================================================
Provides complete VPS migration & disaster recovery directly from `/admin`:

1. `create_full_backup_bundle(db)`:
   - Runs native PostgreSQL `pg_dump --clean --if-exists --no-owner --no-privileges`
     with stdout/stderr cleanly separated and streams stdout into gzip (`database.sql.gz`).
   - Bundles `backend/uploads/`, durable `platform_config.json`, and `manifest.json`
     (containing counts and a non-secret SHA-256 fingerprint of `ENCRYPTION_KEY`) into
     a single downloadable `.zip` archive.

2. `inspect_backup_file(file_path, original_filename)`:
   - Safely validates `.zip` (full bundle), `.sql.gz`, or `.sql` uploads against
     zip-slip and size limits.
   - Extracts metadata (users, API keys, subscriptions, payments, bots, uploads,
     Alembic revision, and `ENCRYPTION_KEY` fingerprint match status) for a pre-restore
     preview in the Admin Panel.

3. `restore_full_backup_file(file_path, original_filename, db)`:
   - Takes an automatic pre-restore safety snapshot (`/tmp/cosmo_pre_restore_safety.sql.gz`).
   - Enables a temporary maintenance/update banner in Redis.
   - Terminates competing DB sessions & disposes the SQLAlchemy pool to prevent lock hangs.
   - Restores the full PostgreSQL dump via `psql`, restores `uploads/` & `platform_config.json`,
     runs `alembic upgrade head` for forward schema safety, verifies restored counts, and
     automatically rolls back on catastrophic failure.
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import logging
import os
import posixpath
import shutil
import subprocess
import sys
import tempfile
import threading
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, BinaryIO, Dict, List, Optional, Tuple
from urllib.parse import unquote, urlparse

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import models, utils
from app.core.config import settings
from app.db.session import SessionLocal, engine
from app.models.saas_admin import PaymentTransaction, Subscription
from app.services.autopilot_service import get_platform_config, update_platform_config

logger = logging.getLogger(__name__)

BACKUP_FORMAT_VERSION = "cosmoquant_full_backup_v1"
MAX_UPLOAD_BYTES = 200 * 1024 * 1024  # 200 MB (matches nginx client_max_body_size)
MAX_SQL_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024  # 1 GB zip-bomb guard
MAX_UPLOADS_UNCOMPRESSED_BYTES = 512 * 1024 * 1024  # 512 MB uploads guard
SAFETY_BACKUP_PATH = Path(tempfile.gettempdir()) / "cosmo_pre_restore_safety.sql.gz"
_RESTORE_IN_PROGRESS = threading.Event()


def is_restore_in_progress() -> bool:
    """Return True while a live database restore is executing in this backend process."""
    return _RESTORE_IN_PROGRESS.is_set()

_PG_DUMP_WARNING_PREFIXES = (
    "pg_dump: warning:",
    "pg_dump: detail:",
    "pg_dump: hint:",
    "pg_dump: notice:",
)


def get_backend_root() -> Path:
    return Path(__file__).resolve().parents[2]


def get_uploads_dir() -> Path:
    return get_backend_root() / "uploads"


def get_encryption_key_fingerprint(key_value: Optional[str] = None) -> str:
    """Return a non-reversible 16-char SHA-256 fingerprint of ENCRYPTION_KEY (never the raw key)."""
    raw = settings.ENCRYPTION_KEY if key_value is None else key_value
    return hashlib.sha256(str(raw or "").encode("utf-8")).hexdigest()[:16]


def parse_database_url(db_url: Optional[str] = None) -> Dict[str, str]:
    raw_url = (db_url or settings.DATABASE_URL or "").strip()
    if not raw_url:
        raise HTTPException(status_code=500, detail="DATABASE_URL is not configured.")

    normalized = raw_url
    if normalized.startswith("postgresql+psycopg2://"):
        normalized = "postgresql://" + normalized[len("postgresql+psycopg2://") :]
    elif normalized.startswith("postgres://"):
        normalized = "postgresql://" + normalized[len("postgres://") :]

    parsed = urlparse(normalized)
    if parsed.scheme != "postgresql":
        raise HTTPException(
            status_code=400,
            detail=f"Full binary backup/restore requires PostgreSQL (got scheme '{parsed.scheme}').",
        )

    dbname = (parsed.path or "").lstrip("/")
    if not dbname:
        raise HTTPException(status_code=500, detail="Database name is missing in DATABASE_URL.")

    return {
        "host": parsed.hostname or "db",
        "port": str(parsed.port or 5432),
        "user": unquote(parsed.username or "cosmouser"),
        "password": unquote(parsed.password or ""),
        "dbname": dbname,
    }


def _find_pg_tool(tool_name: str) -> str:
    found = shutil.which(tool_name)
    if found:
        return found

    for candidate in (
        f"/usr/lib/postgresql/16/bin/{tool_name}",
        f"/usr/lib/postgresql/17/bin/{tool_name}",
        f"/usr/bin/{tool_name}",
        f"/usr/local/bin/{tool_name}",
    ):
        if Path(candidate).is_file():
            return candidate

    raise HTTPException(
        status_code=503,
        detail=(
            f"PostgreSQL client tool '{tool_name}' is not installed inside the backend container. "
            "Rebuild the backend image once with: "
            "docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build backend"
        ),
    )


def _pg_env(pg_cfg: Dict[str, str]) -> Dict[str, str]:
    env = os.environ.copy()
    if pg_cfg.get("password"):
        env["PGPASSWORD"] = pg_cfg["password"]
    return env


def _is_safe_zip_member(member_name: str) -> bool:
    if not member_name or "\x00" in member_name:
        return False
    if member_name.startswith("/") or member_name.startswith("\\"):
        return False
    if ":" in member_name.split("/")[0]:
        return False
    normalized = posixpath.normpath(member_name.replace("\\", "/"))
    if normalized in (".", "..") or normalized.startswith("../") or "/../" in f"/{normalized}/":
        return False
    return True


def _run_pg_dump_to_gzip(pg_cfg: Dict[str, str], out_gz_path: Path) -> str:
    """Run pg_dump keeping stdout (SQL) and stderr (warnings) completely separate."""
    pg_dump_bin = _find_pg_tool("pg_dump")
    cmd = [
        pg_dump_bin,
        "--host",
        pg_cfg["host"],
        "--port",
        pg_cfg["port"],
        "--username",
        pg_cfg["user"],
        "--dbname",
        pg_cfg["dbname"],
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-privileges",
    ]

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=_pg_env(pg_cfg),
    )
    assert proc.stdout is not None and proc.stderr is not None

    bytes_written = 0
    try:
        with gzip.open(out_gz_path, "wb", compresslevel=6) as gz_out:
            while True:
                chunk = proc.stdout.read(65536)
                if not chunk:
                    break
                gz_out.write(chunk)
                bytes_written += len(chunk)
    finally:
        proc.stdout.close()

    stderr_text = proc.stderr.read().decode("utf-8", errors="replace").strip()
    proc.stderr.close()
    returncode = proc.wait(timeout=600)

    if returncode != 0 or bytes_written == 0:
        logger.error(f"[FullBackup] pg_dump failed (code={returncode}): {stderr_text[:1000]}")
        raise HTTPException(
            status_code=500,
            detail=f"PostgreSQL backup failed (exit {returncode}): {stderr_text[:300] or 'empty dump'}",
        )

    return stderr_text


def _collect_db_counts(db: Session) -> Tuple[Dict[str, int], Optional[str]]:
    counts: Dict[str, int] = {
        "users": 0,
        "api_keys": 0,
        "subscriptions": 0,
        "payments": 0,
        "bots": 0,
    }
    alembic_rev: Optional[str] = None

    try:
        counts["users"] = int(db.query(models.User).count())
    except Exception:
        pass
    try:
        counts["api_keys"] = int(db.query(models.ApiKey).count())
    except Exception:
        pass
    try:
        counts["subscriptions"] = int(db.query(Subscription).count())
    except Exception:
        pass
    try:
        counts["payments"] = int(db.query(PaymentTransaction).count())
    except Exception:
        pass
    try:
        counts["bots"] = int(db.query(models.Bot).count())
    except Exception:
        pass
    try:
        row = db.execute(text("SELECT version_num FROM alembic_version LIMIT 1")).fetchone()
        if row and row[0]:
            alembic_rev = str(row[0])
    except Exception:
        pass

    return counts, alembic_rev


def create_full_backup_bundle(db: Session) -> Tuple[Path, Path, Dict[str, Any]]:
    """
    Build a complete, self-contained `.zip` backup bundle containing:
      - database.sql.gz (full pg_dump)
      - uploads/* (user avatars, models, etc.)
      - platform_config.json (no-code owner settings)
      - manifest.json (metadata + non-secret encryption key fingerprint)

    Returns `(zip_path, temp_dir, manifest)`. Caller must remove `temp_dir` after streaming.
    """
    pg_cfg = parse_database_url()
    counts, alembic_rev = _collect_db_counts(db)
    platform_cfg = get_platform_config()

    temp_dir = Path(tempfile.mkdtemp(prefix="cosmo_full_backup_"))
    try:
        sql_gz_path = temp_dir / "database.sql.gz"
        _run_pg_dump_to_gzip(pg_cfg, sql_gz_path)

        uploads_dir = get_uploads_dir()
        upload_files: List[Tuple[Path, str]] = []
        if uploads_dir.exists() and uploads_dir.is_dir():
            for root, _dirs, files in os.walk(uploads_dir):
                for fname in files:
                    full_path = Path(root) / fname
                    if full_path.is_symlink() or not full_path.is_file():
                        continue
                    rel = full_path.relative_to(uploads_dir).as_posix()
                    arc_name = f"uploads/{rel}"
                    if _is_safe_zip_member(arc_name):
                        upload_files.append((full_path, arc_name))

        now_utc = datetime.now(timezone.utc)
        timestamp_slug = now_utc.strftime("%Y-%m-%d_%H%M%S")
        zip_path = temp_dir / f"cosmoquant_full_backup_{timestamp_slug}.zip"

        manifest: Dict[str, Any] = {
            "format": BACKUP_FORMAT_VERSION,
            "created_at": now_utc.isoformat(),
            "database_name": pg_cfg["dbname"],
            "alembic_revision": alembic_rev,
            "encryption_key_fingerprint": get_encryption_key_fingerprint(),
            "counts": {
                **counts,
                "upload_files": len(upload_files),
            },
            "sql_gzip_bytes": sql_gz_path.stat().st_size,
            "includes_uploads": len(upload_files) > 0,
            "includes_platform_config": True,
        }

        with zipfile.ZipFile(zip_path, "w", allowZip64=True) as zf:
            zf.writestr(
                "manifest.json",
                json.dumps(manifest, indent=2, ensure_ascii=False),
                compress_type=zipfile.ZIP_DEFLATED,
            )
            zf.writestr(
                "platform_config.json",
                json.dumps(platform_cfg, indent=2, ensure_ascii=False),
                compress_type=zipfile.ZIP_DEFLATED,
            )
            # database.sql.gz is already gzip-compressed -> store directly for speed
            zf.write(sql_gz_path, arcname="database.sql.gz", compress_type=zipfile.ZIP_STORED)

            for src_file, arc_name in upload_files:
                zf.write(src_file, arcname=arc_name, compress_type=zipfile.ZIP_DEFLATED)

        manifest["bundle_bytes"] = zip_path.stat().st_size
        return zip_path, temp_dir, manifest
    except Exception:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise


def _scan_sql_stream_stats(stream: BinaryIO) -> Dict[str, Any]:
    """Stream through a SQL dump line-by-line to validate it and count core table rows."""
    table_map = {
        "COPY public.users ": "users",
        "COPY public.api_keys ": "api_keys",
        "COPY public.subscriptions ": "subscriptions",
        "COPY public.payment_transactions ": "payments",
        "COPY public.bots ": "bots",
    }
    counts = {k: 0 for k in table_map.values()}
    alembic_rev: Optional[str] = None
    has_pg_marker = False
    has_schema_ddl = False
    total_bytes = 0
    active_table: Optional[str] = None
    in_alembic = False

    text_stream = io.TextIOWrapper(stream, encoding="utf-8", errors="replace", newline="")
    try:
        for line in text_stream:
            total_bytes += len(line.encode("utf-8", errors="ignore"))
            if total_bytes > MAX_SQL_UNCOMPRESSED_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="Uncompressed SQL dump exceeds the 1 GB safety limit.",
                )

            if not has_pg_marker and (
                "PostgreSQL database dump" in line
                or line.startswith("SET statement_timeout")
                or line.startswith("CREATE TABLE public.")
                or line.startswith("COPY public.")
            ):
                has_pg_marker = True

            if not has_schema_ddl and ("CREATE TABLE " in line or "COPY public." in line):
                has_schema_ddl = True

            if in_alembic:
                stripped = line.strip()
                if stripped == r"\.":
                    in_alembic = False
                elif stripped and not alembic_rev:
                    alembic_rev = stripped
                continue

            if active_table is not None:
                if line.strip() == r"\.":
                    active_table = None
                else:
                    counts[active_table] += 1
                continue

            if line.startswith("COPY public.alembic_version "):
                in_alembic = True
                continue

            for prefix, key in table_map.items():
                if line.startswith(prefix):
                    active_table = key
                    break
    finally:
        # Detach wrapper so caller's underlying stream lifecycle stays clean
        try:
            text_stream.detach()
        except Exception:
            pass

    return {
        "valid_sql": has_pg_marker and has_schema_ddl,
        "counts": counts,
        "alembic_revision": alembic_rev,
        "uncompressed_sql_bytes": total_bytes,
    }


def _find_sql_member_in_zip(zf: zipfile.ZipFile) -> Optional[Tuple[str, bool]]:
    """Locate the database dump inside a zip file. Returns `(member_name, is_gzipped)`."""
    names = zf.namelist()
    for preferred, is_gz in (
        ("database.sql.gz", True),
        ("database.sql", False),
    ):
        if preferred in names:
            return preferred, is_gz

    for name in names:
        if not _is_safe_zip_member(name):
            continue
        low = name.lower()
        if low.endswith(".sql.gz"):
            return name, True
        if low.endswith(".sql"):
            return name, False
    return None


def inspect_backup_file(file_path: Path, original_filename: str) -> Dict[str, Any]:
    """Validate an uploaded `.zip`, `.sql.gz`, or `.sql` backup and return preview metadata."""
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=400, detail="Uploaded backup file could not be read.")

    file_size = file_path.stat().st_size
    if file_size <= 0:
        raise HTTPException(status_code=400, detail="Uploaded backup file is empty.")
    if file_size > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Backup file is too large ({file_size // (1024 * 1024)} MB). Maximum allowed is 200 MB.",
        )

    low_name = (original_filename or file_path.name).lower()
    warnings: List[str] = []
    current_fp = get_encryption_key_fingerprint()

    # Case 1: Full ZIP bundle
    if low_name.endswith(".zip") or zipfile.is_zipfile(file_path):
        try:
            zf = zipfile.ZipFile(file_path, "r")
        except zipfile.BadZipFile:
            raise HTTPException(status_code=400, detail="Invalid or corrupted .zip backup file.")

        with zf:
            upload_count = 0
            total_uploads_uncompressed = 0
            for info in zf.infolist():
                if not _is_safe_zip_member(info.filename):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Unsafe path detected inside zip archive: '{info.filename}'.",
                    )
                if info.filename.startswith("uploads/") and not info.is_dir():
                    upload_count += 1
                    total_uploads_uncompressed += info.file_size

            if total_uploads_uncompressed > MAX_UPLOADS_UNCOMPRESSED_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="Uploads inside backup archive exceed the 512 MB safety limit.",
                )

            sql_member = _find_sql_member_in_zip(zf)
            if not sql_member:
                raise HTTPException(
                    status_code=400,
                    detail="This .zip archive does not contain a PostgreSQL backup (database.sql.gz or .sql).",
                )

            sql_name, is_gz = sql_member
            manifest: Dict[str, Any] = {}
            if "manifest.json" in zf.namelist():
                try:
                    manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
                except Exception:
                    warnings.append("manifest.json could not be parsed; inspected SQL directly.")

            with zf.open(sql_name, "r") as raw_member:
                if is_gz:
                    try:
                        with gzip.GzipFile(fileobj=raw_member, mode="rb") as gz_stream:
                            sql_stats = _scan_sql_stream_stats(gz_stream)
                    except (OSError, EOFError, gzip.BadGzipFile):
                        raise HTTPException(
                            status_code=400,
                            detail="database.sql.gz inside the zip archive is corrupted.",
                        )
                else:
                    sql_stats = _scan_sql_stream_stats(raw_member)

            if not sql_stats["valid_sql"]:
                raise HTTPException(
                    status_code=400,
                    detail="The SQL file inside this archive is not a valid PostgreSQL dump.",
                )

            includes_platform_config = "platform_config.json" in zf.namelist()
            backup_fp = manifest.get("encryption_key_fingerprint")
            if backup_fp:
                if backup_fp == current_fp:
                    key_status = "matched"
                else:
                    key_status = "mismatch"
                    warnings.append(
                        "ENCRYPTION_KEY on this server does not match the server where this backup was created. "
                        "Users' saved exchange API keys & 2FA secrets will not decrypt unless you copy the original "
                        "ENCRYPTION_KEY into .env."
                    )
            else:
                key_status = "unknown"
                warnings.append(
                    "Backup does not include an ENCRYPTION_KEY fingerprint. Make sure this server uses the same "
                    "ENCRYPTION_KEY in .env as the old server."
                )

            counts = dict(sql_stats["counts"])
            counts["upload_files"] = upload_count

            return {
                "valid": True,
                "format": "full_zip",
                "filename": original_filename,
                "file_size_bytes": file_size,
                "created_at": manifest.get("created_at"),
                "alembic_revision": sql_stats["alembic_revision"] or manifest.get("alembic_revision"),
                "counts": counts,
                "includes_uploads": upload_count > 0,
                "includes_platform_config": includes_platform_config,
                "encryption_key_status": key_status,
                "warnings": warnings,
            }

    # Case 2: Raw .sql.gz
    if low_name.endswith(".sql.gz") or low_name.endswith(".gz"):
        try:
            with gzip.open(file_path, "rb") as gz_stream:
                sql_stats = _scan_sql_stream_stats(gz_stream)
        except (OSError, EOFError, gzip.BadGzipFile):
            raise HTTPException(status_code=400, detail="Invalid or corrupted .sql.gz file.")

        if not sql_stats["valid_sql"]:
            raise HTTPException(status_code=400, detail="Uploaded .sql.gz is not a valid PostgreSQL dump.")

        warnings.append(
            "Raw SQL backup uploaded (database only — uploads folder & No-Code settings are not inside a raw .sql.gz file)."
        )
        return {
            "valid": True,
            "format": "sql_gz",
            "filename": original_filename,
            "file_size_bytes": file_size,
            "created_at": None,
            "alembic_revision": sql_stats["alembic_revision"],
            "counts": {**sql_stats["counts"], "upload_files": 0},
            "includes_uploads": False,
            "includes_platform_config": False,
            "encryption_key_status": "unknown",
            "warnings": warnings,
        }

    # Case 3: Plain .sql (e.g. manual `cosmo_full_backup.sql`)
    if low_name.endswith(".sql"):
        with open(file_path, "rb") as raw_stream:
            sql_stats = _scan_sql_stream_stats(raw_stream)

        if not sql_stats["valid_sql"]:
            raise HTTPException(status_code=400, detail="Uploaded .sql file is not a valid PostgreSQL dump.")

        warnings.append(
            "Plain SQL backup uploaded (database only — uploads folder & No-Code settings are not inside a raw .sql file)."
        )
        return {
            "valid": True,
            "format": "sql",
            "filename": original_filename,
            "file_size_bytes": file_size,
            "created_at": None,
            "alembic_revision": sql_stats["alembic_revision"],
            "counts": {**sql_stats["counts"], "upload_files": 0},
            "includes_uploads": False,
            "includes_platform_config": False,
            "encryption_key_status": "unknown",
            "warnings": warnings,
        }

    raise HTTPException(
        status_code=400,
        detail=(
            "Unsupported backup format. Please upload a CosmoQuant full backup (.zip) "
            "or a PostgreSQL dump (.sql / .sql.gz). Note: legacy .json snapshots cannot be used for full restore."
        ),
    )


def _write_clean_sql_from_stream(src_stream: BinaryIO, out_sql_path: Path) -> None:
    """
    Copy SQL stream into `out_sql_path`, stripping any leading `pg_dump: warning:` lines
    that can appear when a dump was captured via `docker exec -t`.
    """
    total_bytes = 0
    in_header = True
    text_in = io.TextIOWrapper(src_stream, encoding="utf-8", errors="replace", newline="")
    try:
        with open(out_sql_path, "w", encoding="utf-8", newline="\n") as out_f:
            for line in text_in:
                if in_header:
                    stripped_low = line.lstrip().lower()
                    if any(stripped_low.startswith(p) for p in _PG_DUMP_WARNING_PREFIXES):
                        continue
                    if stripped_low:
                        in_header = False

                encoded_len = len(line.encode("utf-8", errors="ignore"))
                total_bytes += encoded_len
                if total_bytes > MAX_SQL_UNCOMPRESSED_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail="Uncompressed SQL dump exceeds the 1 GB safety limit.",
                    )
                out_f.write(line)
    finally:
        try:
            text_in.detach()
        except Exception:
            pass


def _extract_backup_payload(
    file_path: Path,
    backup_format: str,
    work_dir: Path,
) -> Tuple[Path, Optional[Dict[str, Any]], Optional[Path]]:
    """
    Extract uploaded backup into `work_dir`:
      returns `(clean_sql_path, platform_config_dict_or_None, extracted_uploads_dir_or_None)`
    """
    clean_sql_path = work_dir / "restore.sql"
    platform_cfg: Optional[Dict[str, Any]] = None
    uploads_stage_dir: Optional[Path] = None

    if backup_format == "full_zip":
        with zipfile.ZipFile(file_path, "r") as zf:
            sql_member = _find_sql_member_in_zip(zf)
            if not sql_member:
                raise HTTPException(status_code=400, detail="SQL dump missing from .zip archive.")
            sql_name, is_gz = sql_member

            with zf.open(sql_name, "r") as raw_member:
                if is_gz:
                    with gzip.GzipFile(fileobj=raw_member, mode="rb") as gz_stream:
                        _write_clean_sql_from_stream(gz_stream, clean_sql_path)
                else:
                    _write_clean_sql_from_stream(raw_member, clean_sql_path)

            if "platform_config.json" in zf.namelist():
                try:
                    parsed_cfg = json.loads(zf.read("platform_config.json").decode("utf-8"))
                    if isinstance(parsed_cfg, dict):
                        platform_cfg = parsed_cfg
                except Exception as exc:
                    logger.warning(f"[FullRestore] Skipping malformed platform_config.json: {exc}")

            upload_members = [
                info
                for info in zf.infolist()
                if _is_safe_zip_member(info.filename)
                and info.filename.startswith("uploads/")
                and not info.is_dir()
            ]
            if upload_members:
                uploads_stage_dir = work_dir / "uploads_stage"
                uploads_stage_dir.mkdir(parents=True, exist_ok=True)
                for info in upload_members:
                    rel_part = info.filename[len("uploads/") :]
                    if not rel_part or not _is_safe_zip_member(rel_part):
                        continue
                    dest_path = (uploads_stage_dir / rel_part).resolve()
                    if not str(dest_path).startswith(str(uploads_stage_dir.resolve())):
                        continue
                    dest_path.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(info, "r") as src_f, open(dest_path, "wb") as dst_f:
                        shutil.copyfileobj(src_f, dst_f)

        return clean_sql_path, platform_cfg, uploads_stage_dir

    if backup_format == "sql_gz":
        with gzip.open(file_path, "rb") as gz_stream:
            _write_clean_sql_from_stream(gz_stream, clean_sql_path)
        return clean_sql_path, None, None

    if backup_format == "sql":
        with open(file_path, "rb") as raw_stream:
            _write_clean_sql_from_stream(raw_stream, clean_sql_path)
        return clean_sql_path, None, None

    raise HTTPException(status_code=400, detail=f"Unsupported backup format: {backup_format}")


def _set_restore_banner(active: bool, message: str = "") -> None:
    try:
        r = utils.get_redis_client()
        if active:
            r.set("cosmo_version_update_in_progress", "true", ex=600)
            r.set("cosmo_version_update_message", message or "Full database restore in progress...")
        else:
            r.set("cosmo_version_update_in_progress", "false")
            r.set("cosmo_version_update_message", "Restore complete")
    except Exception as exc:
        logger.debug(f"[FullRestore] Redis banner update skipped: {exc}")


def _terminate_other_db_sessions(pg_cfg: Dict[str, str]) -> None:
    psql_bin = _find_pg_tool("psql")
    sql = (
        "SELECT pg_terminate_backend(pid) "
        "FROM pg_stat_activity "
        "WHERE datname = current_database() AND pid <> pg_backend_pid();"
    )
    subprocess.run(
        [
            psql_bin,
            "--host",
            pg_cfg["host"],
            "--port",
            pg_cfg["port"],
            "--username",
            pg_cfg["user"],
            "--dbname",
            pg_cfg["dbname"],
            "-c",
            sql,
        ],
        env=_pg_env(pg_cfg),
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )


def _run_psql_restore(pg_cfg: Dict[str, str], sql_path: Path) -> Tuple[int, str]:
    psql_bin = _find_pg_tool("psql")
    with open(sql_path, "rb") as sql_file:
        res = subprocess.run(
            [
                psql_bin,
                "--host",
                pg_cfg["host"],
                "--port",
                pg_cfg["port"],
                "--username",
                pg_cfg["user"],
                "--dbname",
                pg_cfg["dbname"],
                "-v",
                "ON_ERROR_STOP=0",
            ],
            stdin=sql_file,
            env=_pg_env(pg_cfg),
            capture_output=True,
            timeout=600,
            check=False,
        )
    stderr_text = (res.stderr or b"").decode("utf-8", errors="replace").strip()
    return res.returncode, stderr_text


def _run_alembic_upgrade() -> Optional[str]:
    try:
        res = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=str(get_backend_root()),
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if res.returncode != 0:
            msg = (res.stderr or res.stdout or "").strip()
            logger.warning(f"[FullRestore] alembic upgrade head warning (code={res.returncode}): {msg[:400]}")
            return msg[:300]
        return None
    except Exception as exc:
        logger.warning(f"[FullRestore] alembic upgrade skipped: {exc}")
        return str(exc)


def _rollback_from_safety_backup(pg_cfg: Dict[str, str], safety_gz: Path) -> bool:
    if not safety_gz.exists():
        return False
    tmp_dir = Path(tempfile.mkdtemp(prefix="cosmo_rollback_"))
    try:
        rollback_sql = tmp_dir / "rollback.sql"
        with gzip.open(safety_gz, "rb") as gz_in:
            _write_clean_sql_from_stream(gz_in, rollback_sql)
        _terminate_other_db_sessions(pg_cfg)
        _run_psql_restore(pg_cfg, rollback_sql)
        return True
    except Exception as exc:
        logger.error(f"[FullRestore] Emergency rollback failed: {exc}")
        return False
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def restore_full_backup_file(
    file_path: Path,
    original_filename: str,
    db: Session,
) -> Dict[str, Any]:
    """
    Execute a full, live-safe restore from an uploaded `.zip`, `.sql.gz`, or `.sql` backup.
    """
    inspection = inspect_backup_file(file_path, original_filename)
    pg_cfg = parse_database_url()
    # Ensure both pg_dump (for safety snapshot) and psql (for restore) exist before doing anything
    _find_pg_tool("pg_dump")
    _find_pg_tool("psql")

    work_dir = Path(tempfile.mkdtemp(prefix="cosmo_full_restore_"))
    safety_created = False

    try:
        clean_sql_path, platform_cfg, uploads_stage_dir = _extract_backup_payload(
            file_path=file_path,
            backup_format=inspection["format"],
            work_dir=work_dir,
        )

        # 1. Take automatic pre-restore safety snapshot
        try:
            _run_pg_dump_to_gzip(pg_cfg, SAFETY_BACKUP_PATH)
            safety_created = True
        except Exception as exc:
            logger.warning(f"[FullRestore] Could not create pre-restore safety snapshot: {exc}")

        # 2. Pause in-process background DB loops & signal friendly banner to active clients
        _RESTORE_IN_PROGRESS.set()
        _set_restore_banner(True, "Full database restore in progress — active sessions will resume shortly...")

        # 3. Release SQLAlchemy connections & terminate competing sessions so DROP TABLE cannot hang
        try:
            db.close()
        except Exception:
            pass
        engine.dispose()
        _terminate_other_db_sessions(pg_cfg)

        # 4. Run full PostgreSQL restore
        returncode, psql_stderr = _run_psql_restore(pg_cfg, clean_sql_path)
        engine.dispose()

        # 5. Run Alembic upgrade head (safe no-op if already at head; upgrades older backups cleanly)
        alembic_warning = _run_alembic_upgrade()
        engine.dispose()

        # 6. Verify restored database health using a fresh session
        verify_db = SessionLocal()
        try:
            restored_counts, restored_alembic = _collect_db_counts(verify_db)
            # Confirm core users table is queryable
            verify_db.execute(text("SELECT 1 FROM users LIMIT 1")).fetchall()
        except Exception as verify_exc:
            logger.error(f"[FullRestore] Post-restore verification failed: {verify_exc}")
            verify_db.close()
            engine.dispose()
            rolled_back = _rollback_from_safety_backup(pg_cfg, SAFETY_BACKUP_PATH) if safety_created else False
            raise HTTPException(
                status_code=500,
                detail=(
                    f"Database restore failed verification ({verify_exc}). "
                    + (
                        "Automatic rollback to the pre-restore snapshot succeeded."
                        if rolled_back
                        else "Please inspect server logs."
                    )
                ),
            )
        finally:
            try:
                verify_db.close()
            except Exception:
                pass

        # 7. Restore uploads folder safely (copy over stage files into backend/uploads)
        restored_upload_files = 0
        if uploads_stage_dir and uploads_stage_dir.exists():
            target_uploads = get_uploads_dir()
            target_uploads.mkdir(parents=True, exist_ok=True)
            for root, _dirs, files in os.walk(uploads_stage_dir):
                for fname in files:
                    src = Path(root) / fname
                    rel = src.relative_to(uploads_stage_dir)
                    dst = (target_uploads / rel).resolve()
                    if not str(dst).startswith(str(target_uploads.resolve())):
                        continue
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(src, dst)
                    restored_upload_files += 1

        # 8. Restore No-Code platform settings if included
        platform_config_restored = False
        if platform_cfg:
            try:
                update_platform_config(platform_cfg)
                platform_config_restored = True
            except Exception as exc:
                logger.warning(f"[FullRestore] Could not restore platform_config.json: {exc}")

        # 9. Flush stale Redis & in-memory ACL caches so restored user plans/roles apply immediately
        try:
            from app.core.middleware import clear_all_user_acl_cache
            clear_all_user_acl_cache()
        except Exception:
            pass
        try:
            r = utils.get_redis_client()
            for key in r.scan_iter(match="acl:user:*"):
                r.delete(key)
        except Exception:
            pass

        warnings: List[str] = list(inspection.get("warnings") or [])
        if alembic_warning:
            warnings.append(f"Alembic migration notice: {alembic_warning}")
        if returncode != 0 and psql_stderr:
            warnings.append(f"psql completed with non-fatal warnings: {psql_stderr[:250]}")

        return {
            "status": "restored",
            "format": inspection["format"],
            "filename": original_filename,
            "restored_at": datetime.now(timezone.utc).isoformat(),
            "alembic_revision": restored_alembic,
            "counts": {
                **restored_counts,
                "upload_files": restored_upload_files,
            },
            "platform_config_restored": platform_config_restored,
            "encryption_key_status": inspection["encryption_key_status"],
            "safety_snapshot_created": safety_created,
            "warnings": warnings,
        }
    finally:
        _RESTORE_IN_PROGRESS.clear()
        _set_restore_banner(False)
        shutil.rmtree(work_dir, ignore_errors=True)
