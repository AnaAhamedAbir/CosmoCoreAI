import gzip
import io
import json
import shutil
import zipfile
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.services import full_backup_service as svc

SAMPLE_SQL = """pg_dump: warning: there are circular foreign-key constraints on this table:
pg_dump: detail: continuous_agg
--
-- PostgreSQL database dump
--
SET statement_timeout = 0;
CREATE TABLE public.users (id integer);
CREATE TABLE public.bots (id integer);
COPY public.alembic_version (version_num) FROM stdin;
abc123head
\\.
COPY public.users (id, email) FROM stdin;
1\talice@example.com
2\tbob@example.com
\\.
COPY public.api_keys (id, user_id) FROM stdin;
1\t1
\\.
COPY public.bots (id, owner_id) FROM stdin;
10\t1
11\t2
12\t2
\\.
-- PostgreSQL database dump complete
"""


def test_parse_database_url_variants():
    parsed = svc.parse_database_url("postgresql+psycopg2://cosmouser:p%40ss%231@db:5432/cosmoquant_db")
    assert parsed == {
        "host": "db",
        "port": "5432",
        "user": "cosmouser",
        "password": "p@ss#1",
        "dbname": "cosmoquant_db",
    }

    with pytest.raises(HTTPException) as exc:
        svc.parse_database_url("sqlite:///./test.db")
    assert exc.value.status_code == 400


def test_create_and_inspect_full_zip_bundle(tmp_path: Path, monkeypatch):
    uploads_dir = tmp_path / "uploads"
    (uploads_dir / "avatars").mkdir(parents=True)
    (uploads_dir / "avatars" / "u1.png").write_bytes(b"png-bytes")

    monkeypatch.setattr(svc, "get_uploads_dir", lambda: uploads_dir)
    monkeypatch.setattr(svc, "parse_database_url", lambda db_url=None: {
        "host": "db", "port": "5432", "user": "cosmouser", "password": "pw", "dbname": "cosmoquant_db"
    })
    monkeypatch.setattr(svc, "_collect_db_counts", lambda db: (
        {"users": 2, "api_keys": 1, "subscriptions": 1, "payments": 0, "bots": 3},
        "abc123head",
    ))
    monkeypatch.setattr(svc, "get_platform_config", lambda: {"bkash_number": "01900000000"})

    def fake_pg_dump(_cfg, out_gz_path: Path):
        with gzip.open(out_gz_path, "wb") as gz:
            gz.write(SAMPLE_SQL.encode("utf-8"))
        return ""

    monkeypatch.setattr(svc, "_run_pg_dump_to_gzip", fake_pg_dump)

    zip_path, temp_dir, manifest = svc.create_full_backup_bundle(MagicMock())
    try:
        assert zip_path.exists()
        assert manifest["format"] == svc.BACKUP_FORMAT_VERSION
        assert manifest["counts"]["upload_files"] == 1

        # Inspect with matching ENCRYPTION_KEY
        preview = svc.inspect_backup_file(zip_path, zip_path.name)
        assert preview["valid"] is True
        assert preview["format"] == "full_zip"
        assert preview["counts"]["users"] == 2
        assert preview["counts"]["api_keys"] == 1
        assert preview["counts"]["bots"] == 3
        assert preview["counts"]["upload_files"] == 1
        assert preview["includes_uploads"] is True
        assert preview["includes_platform_config"] is True
        assert preview["alembic_revision"] == "abc123head"
        assert preview["encryption_key_status"] == "matched"

        # Inspect with a different ENCRYPTION_KEY -> mismatch warning
        monkeypatch.setattr(svc, "get_encryption_key_fingerprint", lambda key_value=None: "different_fp_0000")
        mismatch_preview = svc.inspect_backup_file(zip_path, zip_path.name)
        assert mismatch_preview["encryption_key_status"] == "mismatch"
        assert any("ENCRYPTION_KEY" in w for w in mismatch_preview["warnings"])
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


def test_inspect_plain_sql_and_clean_warnings(tmp_path: Path):
    sql_file = tmp_path / "cosmo_full_backup.sql"
    sql_file.write_text(SAMPLE_SQL, encoding="utf-8")

    preview = svc.inspect_backup_file(sql_file, "cosmo_full_backup.sql")
    assert preview["valid"] is True
    assert preview["format"] == "sql"
    assert preview["counts"]["users"] == 2
    assert preview["counts"]["bots"] == 3
    assert preview["alembic_revision"] == "abc123head"
    assert preview["encryption_key_status"] == "unknown"

    cleaned_path = tmp_path / "cleaned.sql"
    with open(sql_file, "rb") as raw_in:
        svc._write_clean_sql_from_stream(raw_in, cleaned_path)
    cleaned_text = cleaned_path.read_text(encoding="utf-8")
    assert not cleaned_text.lstrip().startswith("pg_dump:")
    assert "CREATE TABLE public.users" in cleaned_text


def test_inspect_rejects_zip_slip_and_json(tmp_path: Path):
    bad_zip = tmp_path / "evil.zip"
    with zipfile.ZipFile(bad_zip, "w") as zf:
        zf.writestr("../escape.txt", "boom")
        zf.writestr("database.sql", SAMPLE_SQL)

    with pytest.raises(HTTPException) as exc:
        svc.inspect_backup_file(bad_zip, "evil.zip")
    assert exc.value.status_code == 400
    assert "Unsafe path" in exc.value.detail

    json_file = tmp_path / "legacy.json"
    json_file.write_text(json.dumps({"users": []}), encoding="utf-8")
    with pytest.raises(HTTPException) as exc2:
        svc.inspect_backup_file(json_file, "legacy.json")
    assert exc2.value.status_code == 400


def test_restore_full_backup_happy_path(tmp_path: Path, monkeypatch):
    # Prepare a valid full zip bundle
    bundle_path = tmp_path / "cosmoquant_full_backup_test.zip"
    with zipfile.ZipFile(bundle_path, "w") as zf:
        zf.writestr("manifest.json", json.dumps({
            "format": svc.BACKUP_FORMAT_VERSION,
            "created_at": "2026-12-16T08:00:00+00:00",
            "encryption_key_fingerprint": svc.get_encryption_key_fingerprint(),
        }))
        zf.writestr("platform_config.json", json.dumps({"bkash_number": "01911111111"}))
        buf = io.BytesIO()
        with gzip.GzipFile(fileobj=buf, mode="wb") as gz:
            gz.write(SAMPLE_SQL.encode("utf-8"))
        zf.writestr("database.sql.gz", buf.getvalue())
        zf.writestr("uploads/models/demo.txt", b"model-data")

    target_uploads = tmp_path / "restored_uploads"
    captured_cfg = {}

    monkeypatch.setattr(svc, "get_uploads_dir", lambda: target_uploads)
    monkeypatch.setattr(svc, "parse_database_url", lambda db_url=None: {
        "host": "db", "port": "5432", "user": "cosmouser", "password": "pw", "dbname": "cosmoquant_db"
    })
    monkeypatch.setattr(svc, "_find_pg_tool", lambda name: f"/usr/bin/{name}")
    monkeypatch.setattr(svc, "_run_pg_dump_to_gzip", lambda cfg, p: p.write_bytes(b"safety") or "")
    monkeypatch.setattr(svc, "_set_restore_banner", lambda active, message="": None)
    monkeypatch.setattr(svc, "_terminate_other_db_sessions", lambda cfg: None)
    monkeypatch.setattr(svc, "_run_psql_restore", lambda cfg, sql_p: (0, ""))
    monkeypatch.setattr(svc, "_run_alembic_upgrade", lambda: None)
    monkeypatch.setattr(svc, "update_platform_config", lambda cfg: captured_cfg.update(cfg) or cfg)
    monkeypatch.setattr(svc.engine, "dispose", lambda: None)

    fake_verify_db = MagicMock()
    fake_verify_db.execute.return_value.fetchall.return_value = [(1,)]
    monkeypatch.setattr(svc, "SessionLocal", lambda: fake_verify_db)
    monkeypatch.setattr(svc, "_collect_db_counts", lambda db: (
        {"users": 10, "api_keys": 4, "subscriptions": 3, "payments": 5, "bots": 8},
        "abc123head",
    ))

    result = svc.restore_full_backup_file(bundle_path, bundle_path.name, MagicMock())
    assert result["status"] == "restored"
    assert result["counts"]["users"] == 10
    assert result["counts"]["upload_files"] == 1
    assert result["platform_config_restored"] is True
    assert captured_cfg.get("bkash_number") == "01911111111"
    assert (target_uploads / "models" / "demo.txt").read_bytes() == b"model-data"
