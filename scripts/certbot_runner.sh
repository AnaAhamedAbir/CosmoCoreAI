#!/bin/sh
# ==============================================================================
# CosmoQuantAI — Zero-Touch Auto-DuckDNS & Auto-SSL Runner
# ==============================================================================
# Runs inside the `certbot/certbot` container alongside `nginx`:
# 1. If DUCKDNS_TOKEN is configured, automatically points DuckDNS to this VPS IP
#    on startup (great for server migrations / reinstalls) and every 5 minutes.
# 2. If SSL certificate for DOMAIN_NAME does not exist yet, automatically issues
#    a free Let's Encrypt certificate via HTTP-01 webroot (zero manual commands!).
# 3. Automatically renews the certificate every 12 hours via webroot (no crontab
#    and zero Nginx downtime).
# ==============================================================================

set -eu

DOMAIN_NAME="${DOMAIN_NAME:-cosmoquantai.duckdns.org}"
SSL_EMAIL="${SSL_EMAIL:-abir.ahamed.01931645993@gmail.com}"
DUCKDNS_TOKEN="${DUCKDNS_TOKEN:-}"
DUCKDNS_SUBDOMAINS="${DUCKDNS_SUBDOMAINS:-}"

# Auto-derive DuckDNS subdomain when DOMAIN_NAME ends with .duckdns.org
if [ -z "${DUCKDNS_SUBDOMAINS}" ]; then
  case "${DOMAIN_NAME}" in
    *.duckdns.org)
      DUCKDNS_SUBDOMAINS="${DOMAIN_NAME%.duckdns.org}"
      ;;
  esac
fi

CERT_FILE="/etc/letsencrypt/live/${DOMAIN_NAME}/fullchain.pem"
mkdir -p /var/www/certbot /etc/letsencrypt

update_duckdns() {
  if [ -z "${DUCKDNS_TOKEN}" ] || [ -z "${DUCKDNS_SUBDOMAINS}" ]; then
    return 0
  fi
  python3 -c '
import os, urllib.parse, urllib.request
subs = os.environ["DUCKDNS_SUBDOMAINS"]
tok = os.environ["DUCKDNS_TOKEN"]
url = f"https://www.duckdns.org/update?domains={urllib.parse.quote(subs)}&token={urllib.parse.quote(tok)}&ip="
try:
    with urllib.request.urlopen(url, timeout=15) as resp:
        body = resp.read().decode("utf-8", errors="ignore").strip()
    print(f"[AutoDNS] DuckDNS update for {subs}.duckdns.org -> {body}", flush=True)
except Exception as exc:
    print(f"[AutoDNS] DuckDNS update warning: {exc}", flush=True)
'
}

export DUCKDNS_SUBDOMAINS DUCKDNS_TOKEN

# 1. Sync DuckDNS IP immediately on container startup (handles VPS IP changes automatically)
if [ -n "${DUCKDNS_TOKEN}" ] && [ -n "${DUCKDNS_SUBDOMAINS}" ]; then
  update_duckdns
else
  echo "[AutoDNS] DUCKDNS_TOKEN not set -> custom/manual DNS mode for ${DOMAIN_NAME}."
fi

# 2. Issue initial Let's Encrypt SSL certificate automatically if missing
if [ ! -s "${CERT_FILE}" ]; then
  echo "[AutoSSL] No certificate found for ${DOMAIN_NAME}. Waiting 10s for Nginx & DNS..."
  sleep 10

  ATTEMPT=1
  MAX_ATTEMPTS=15
  while [ "${ATTEMPT}" -le "${MAX_ATTEMPTS}" ]; do
    echo "[AutoSSL] Requesting Let's Encrypt certificate for ${DOMAIN_NAME} (attempt ${ATTEMPT}/${MAX_ATTEMPTS})..."
    if certbot certonly --webroot \
      -w /var/www/certbot \
      -d "${DOMAIN_NAME}" \
      --email "${SSL_EMAIL}" \
      --agree-tos \
      --no-eff-email \
      --non-interactive; then
      echo "[AutoSSL] Successfully issued SSL certificate for ${DOMAIN_NAME}!"
      break
    fi

    if [ "${ATTEMPT}" -lt "${MAX_ATTEMPTS}" ]; then
      echo "[AutoSSL] Issuance not ready yet (DNS may still be propagating). Retrying in 20s..."
      update_duckdns
      sleep 20
    else
      echo "[AutoSSL] WARNING: Could not issue cert after ${MAX_ATTEMPTS} attempts. Will keep retrying in background."
    fi
    ATTEMPT=$((ATTEMPT + 1))
  done
else
  echo "[AutoSSL] Existing SSL certificate found for ${DOMAIN_NAME}."
fi

# 3. Background loop: keep DuckDNS synced (every 5m if enabled) and renew SSL every 12h
# Using `certonly --webroot --keep-until-expiring` safely handles fresh issuance,
# automatic renewal within 30 days of expiry, and seamless migration of older --standalone certs.
renew_or_issue_cert() {
  certbot certonly --webroot \
    -w /var/www/certbot \
    -d "${DOMAIN_NAME}" \
    --email "${SSL_EMAIL}" \
    --agree-tos \
    --no-eff-email \
    --keep-until-expiring \
    --non-interactive || true
}

TICKS=0
while :; do
  if [ -n "${DUCKDNS_TOKEN}" ] && [ -n "${DUCKDNS_SUBDOMAINS}" ]; then
    sleep 300
    update_duckdns
    TICKS=$((TICKS + 1))
    # 144 * 5 min = 12 hours
    if [ "${TICKS}" -ge 144 ]; then
      TICKS=0
      renew_or_issue_cert
    fi
  else
    sleep 43200
    renew_or_issue_cert
  fi
done
