#!/bin/sh
# ==============================================================================
# CosmoQuantAI — Zero-Touch Auto-HTTPS Nginx Entrypoint
# ==============================================================================
# 1. Works for ANY domain set in DOMAIN_NAME (DuckDNS or custom paid domain).
# 2. If SSL cert does not exist yet (fresh VPS / new domain):
#    - Starts Nginx in lightweight HTTP-only ACME challenge mode on Port 80.
#    - Watches until `certbot` finishes issuing the Let's Encrypt certificate.
#    - Automatically switches to full HTTPS config and reloads with zero downtime.
# 3. Once HTTPS is active, reloads Nginx every 6 hours to pick up renewed certs.
# ==============================================================================

set -eu

export DOMAIN_NAME="${DOMAIN_NAME:-cosmoquantai.duckdns.org}"
CERT_DIR="/etc/letsencrypt/live/${DOMAIN_NAME}"
FULLCHAIN="${CERT_DIR}/fullchain.pem"
PRIVKEY="${CERT_DIR}/privkey.pem"
TEMPLATE="/etc/nginx/nginx.prod.conf.template"
NGINX_CONF="/etc/nginx/nginx.conf"

render_https_config() {
  envsubst '${DOMAIN_NAME}' < "${TEMPLATE}" > "${NGINX_CONF}.tmp"
  mv -f "${NGINX_CONF}.tmp" "${NGINX_CONF}"
}

render_http_bootstrap_config() {
  cat > "${NGINX_CONF}.tmp" <<EOF
worker_processes auto;

events {
    worker_connections 1024;
}

http {
    include       /etc/nginx/mime.types;
    default_type  application/octet-stream;
    server_tokens off;

    server {
        listen 80;
        server_name ${DOMAIN_NAME} _;

        location /.well-known/acme-challenge/ {
            root /var/www/certbot;
        }

        location / {
            default_type text/plain;
            return 200 "CosmoQuantAI: Provisioning free HTTPS certificate for ${DOMAIN_NAME}... please refresh in 15-30 seconds.\n";
        }
    }
}
EOF
  mv -f "${NGINX_CONF}.tmp" "${NGINX_CONF}"
}

mkdir -p /var/www/certbot

if [ -s "${FULLCHAIN}" ] && [ -s "${PRIVKEY}" ]; then
  echo "[NginxAutoSSL] Found existing SSL certificate for ${DOMAIN_NAME} -> starting full HTTPS mode."
  render_https_config
  HTTPS_ACTIVE=1
else
  echo "[NginxAutoSSL] No SSL certificate yet for ${DOMAIN_NAME} -> starting HTTP-01 challenge mode on Port 80..."
  render_http_bootstrap_config
  HTTPS_ACTIVE=0
fi

# Background watcher: upgrades HTTP -> HTTPS as soon as cert arrives, then reloads every 6h for renewals
(
  if [ "${HTTPS_ACTIVE}" -eq 0 ]; then
    while [ ! -s "${FULLCHAIN}" ] || [ ! -s "${PRIVKEY}" ]; do
      sleep 3
    done
    echo "[NginxAutoSSL] Certificate detected for ${DOMAIN_NAME}! Switching to full HTTPS..."
    render_https_config
    if nginx -t; then
      nginx -s reload
      echo "[NginxAutoSSL] HTTPS is now LIVE at https://${DOMAIN_NAME}/"
    else
      echo "[NginxAutoSSL] ERROR: Rendered HTTPS nginx.conf failed validation; keeping HTTP mode."
    fi
  fi

  # Periodic zero-downtime reload so renewed Let's Encrypt certs are always active
  while :; do
    sleep 21600
    if [ -s "${FULLCHAIN}" ] && [ -s "${PRIVKEY}" ]; then
      render_https_config
      nginx -t && nginx -s reload || true
    fi
  done
) &

exec nginx -g 'daemon off;'
