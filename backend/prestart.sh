#!/usr/bin/env bash
set -euo pipefail

echo "[prestart] Starting CosmoQuantAI backend prestart sequence..."

# 1. Wait for DB + run idempotent Alembic migrations (handles fresh, existing, and legacy create_all DBs safely)
python -m scripts.run_migrations

# 2. Install requirements ONLY when requirements.txt checksum changed (saves CPU/RAM/time on restarts)
REQ_HASH=$(sha256sum requirements.txt | awk '{print $1}')
PREV_HASH=""
if [ -f .last_req_sha256 ]; then
    PREV_HASH=$(cat .last_req_sha256)
fi
if [ "$REQ_HASH" != "$PREV_HASH" ]; then
    echo "[prestart] requirements.txt changed — syncing Python packages..."
    PIP_ROOT_USER_ACTION=ignore PYTHONWARNINGS="ignore" pip install -q -r requirements.txt
    echo "$REQ_HASH" > .last_req_sha256
else
    echo "[prestart] requirements.txt unchanged — skipping pip install."
fi

# 3. Automatically sync any models in the uploads/models folder to the database
python -m scripts.sync_models

echo "[prestart] Prestart complete."
