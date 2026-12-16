#!/bin/bash
# Full PostgreSQL Backup Script (matches docker-compose.yml & .env)
set -e

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

DB_USER="${POSTGRES_USER:-cosmouser}"
DB_NAME="${POSTGRES_DB:-cosmoquant_db}"
OUT_FILE="cosmo_full_backup_$(date +%Y-%m-%d_%H-%M-%S).sql"

echo "Backing up database '${DB_NAME}' as '${DB_USER}'..."
docker exec -i cosmoquant_db pg_dump -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists > "${OUT_FILE}"
echo "Backup complete: ${OUT_FILE}"
