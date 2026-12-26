#!/usr/bin/env bash
# ==============================================================================
# CosmoQuantAI — Contabo-Safe Rolling Update Script (Zero 40-min Rebuild &
# Zero CPU/RAM Spike + Auto Frontend "Version update in progress" Banner)
# ==============================================================================
# Usage on VPS:
#   bash scripts/safe_update.sh          (auto-detects running cosmoquant_nginx -> --prod; else keeps :2026 open)
#   bash scripts/safe_update.sh --prod   (force domain + Nginx port 80/443 mode, closes :2026)
#   bash scripts/safe_update.sh --dev    (force dev IP :2026 mode even if cosmoquant_nginx is running)
# ==============================================================================

set -e

USE_PROD=0
if [ "${1:-}" = "--prod" ]; then
  USE_PROD=1
elif [ "${1:-}" = "--dev" ]; then
  USE_PROD=0
elif [ -f docker-compose.prod.yml ] && (
  docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx 'cosmoquant_nginx' ||
  [ -d ./certbot/conf/live ]
); then
  USE_PROD=1
  echo "Detected production Nginx/SSL setup -> automatically using --prod mode."
fi

COMPOSE_FILES="-f docker-compose.yml"
if [ "$USE_PROD" -eq 1 ] && [ -f docker-compose.prod.yml ]; then
  COMPOSE_FILES="$COMPOSE_FILES -f docker-compose.prod.yml"
fi

set_update_flag() {
  local flag="$1"
  local msg="$2"
  local ver="${3:-live}"
  docker compose $COMPOSE_FILES exec -T backend python -c "
from app.utils import get_redis_client
r = get_redis_client()
r.set('cosmo_version_update_in_progress', '$flag', ex=1800 if '$flag' == 'true' else None)
r.set('cosmo_version_update_message', '''$msg''')
r.set('cosmo_app_version', '$ver')
" >/dev/null 2>&1 || true
}

cleanup() {
  local new_ver
  new_ver=$(git rev-parse --short HEAD 2>/dev/null || date +%s)
  set_update_flag "false" "Update complete" "$new_ver"
}
trap cleanup EXIT

echo "1/5 Marking 'Version update in progress' banner ON in frontend..."
CUR_VER=$(git rev-parse --short HEAD 2>/dev/null || echo "live")
set_update_flag "true" "Version update in progress — active bots & monitors stay safe..." "$CUR_VER"
sleep 3

echo "2/5 Pulling latest code from Git..."
git pull

echo "2.5/5 Ensuring PostgreSQL (db) & Redis are running..."
docker compose $COMPOSE_FILES up -d db redis

echo "3/5 Building updated Frontend UI (Nginx static bundle)..."
docker compose $COMPOSE_FILES up -d --build --no-deps frontend

echo "4/5 Rolling restart of Backend & Workers one-by-one (prevents Contabo CPU/RAM spike)..."
DOCKERFILE_HASH=$(sha256sum backend/Dockerfile 2>/dev/null | awk '{print $1}' || echo "")
PREV_DOCKERFILE_HASH=""
if [ -f backend/.last_dockerfile_sha256 ]; then
  PREV_DOCKERFILE_HASH=$(cat backend/.last_dockerfile_sha256)
fi

NEED_BACKEND_BUILD=0
if ! docker image inspect cosmocoreai-backend:latest >/dev/null 2>&1; then
  echo "    cosmocoreai-backend:latest image not found locally -> building backend image..."
  NEED_BACKEND_BUILD=1
elif [ -n "$DOCKERFILE_HASH" ] && [ "$DOCKERFILE_HASH" != "$PREV_DOCKERFILE_HASH" ]; then
  echo "    Detected backend/Dockerfile change -> rebuilding backend image (cached layers keep it fast)..."
  NEED_BACKEND_BUILD=1
elif ! docker compose $COMPOSE_FILES exec -T backend sh -c "command -v pg_dump >/dev/null 2>&1"; then
  echo "    Detected missing pg_dump in backend container -> rebuilding backend image..."
  NEED_BACKEND_BUILD=1
fi

if [ "$NEED_BACKEND_BUILD" -eq 1 ]; then
  docker compose $COMPOSE_FILES up -d --build --no-deps backend
  if [ -n "$DOCKERFILE_HASH" ]; then
    echo "$DOCKERFILE_HASH" > backend/.last_dockerfile_sha256
  fi
else
  docker compose $COMPOSE_FILES up -d --no-build --no-deps --force-recreate backend
fi

echo "    Waiting for backend to finish startup & AutoRecovery..."
for i in $(seq 1 40); do
  if docker compose $COMPOSE_FILES exec -T backend python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/system/ping', timeout=2)" >/dev/null 2>&1; then
    echo "    Backend is healthy!"
    break
  fi
  sleep 2
done

if [ -f sandbox/Dockerfile ]; then
  echo "    Ensuring isolated strategy_sandbox microservice is up to date..."
  SANDBOX_HASH=$(LC_ALL=C sha256sum sandbox/Dockerfile sandbox/requirements.txt sandbox/*.py 2>/dev/null | sha256sum | awk '{print $1}' || echo "")
  PREV_SANDBOX_HASH=""
  if [ -f sandbox/.last_sandbox_sha256 ]; then
    PREV_SANDBOX_HASH=$(cat sandbox/.last_sandbox_sha256)
  fi

  NEED_SANDBOX_BUILD=0
  if ! docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx 'cosmo_strategy_sandbox'; then
    echo "    cosmo_strategy_sandbox container not found -> building strategy_sandbox image..."
    NEED_SANDBOX_BUILD=1
  elif [ -n "$SANDBOX_HASH" ] && [ "$SANDBOX_HASH" != "$PREV_SANDBOX_HASH" ]; then
    echo "    Detected sandbox/ changes -> rebuilding strategy_sandbox image..."
    NEED_SANDBOX_BUILD=1
  fi

  if [ "$NEED_SANDBOX_BUILD" -eq 1 ]; then
    docker compose $COMPOSE_FILES up -d --build --no-deps strategy_sandbox
    if [ -n "$SANDBOX_HASH" ]; then
      echo "$SANDBOX_HASH" > sandbox/.last_sandbox_sha256
    fi
  else
    docker compose $COMPOSE_FILES up -d --no-build --no-deps strategy_sandbox
  fi

  echo "    Waiting for cosmo_strategy_sandbox healthcheck..."
  SANDBOX_HEALTHY=0
  for i in $(seq 1 15); do
    if docker compose $COMPOSE_FILES exec -T strategy_sandbox python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8090/health', timeout=2)" >/dev/null 2>&1; then
      echo "    cosmo_strategy_sandbox is healthy!"
      SANDBOX_HEALTHY=1
      break
    fi
    sleep 2
  done
  if [ "$SANDBOX_HEALTHY" -ne 1 ]; then
    echo "    WARNING: cosmo_strategy_sandbox did not report healthy within 30s (continuing rolling update)..."
  fi
fi

for svc in celery_worker_default celery_beat celery_worker_heavy telegram_bot; do
  echo "    Recreating $svc gently..."
  docker compose $COMPOSE_FILES up -d --no-build --no-deps --force-recreate "$svc"
  sleep 4
done

echo "    Cleaning up unused legacy per-worker images & dangling layers..."
docker rmi \
  cosmocoreai-celery_worker_default \
  cosmocoreai-celery_worker_heavy \
  cosmocoreai-celery_beat \
  cosmocoreai-telegram_bot \
  cosmocoreai-orderflow_ingestor \
  2>/dev/null || true
docker image prune -f >/dev/null 2>&1 || true

echo "5/5 Starting/reloading edge Nginx & Auto-SSL Certbot (if prod compose active) & clearing update banner..."
if [ "$USE_PROD" -eq 1 ] && [ -f docker-compose.prod.yml ]; then
  docker compose $COMPOSE_FILES up -d --no-deps --force-recreate nginx certbot || true
fi
NEW_VER=$(git rev-parse --short HEAD 2>/dev/null || date +%s)
set_update_flag "false" "Update complete" "$NEW_VER"
trap - EXIT

echo "✅ Safe rolling update finished (version: $NEW_VER)!"
docker compose $COMPOSE_FILES ps
