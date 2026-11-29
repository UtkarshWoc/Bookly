#!/bin/sh
set -e

CERT_PATH="${TLS_CERT_PATH:-/etc/nginx/certs/tls.crt}"
KEY_PATH="${TLS_KEY_PATH:-/etc/nginx/certs/tls.key}"

if [ ! -f "$CERT_PATH" ] || [ ! -f "$KEY_PATH" ]; then
  mkdir -p "$(dirname "$CERT_PATH")" "$(dirname "$KEY_PATH")"
  echo "Generating self-signed development TLS certificate at $CERT_PATH"
  openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
    -keyout "$KEY_PATH" \
    -out "$CERT_PATH" \
    -subj "/CN=localhost/O=Bookly" \
    -addext "subjectAltName=DNS:localhost,DNS:api-gateway,IP:127.0.0.1" >/dev/null 2>&1
  chmod 600 "$KEY_PATH"
fi

# When FRONTEND_ENABLED=false (e.g. Render backend behind a Vercel frontend),
# omit the frontend upstream so nginx never fails DNS resolution for "frontend".
if [ "${FRONTEND_ENABLED:-true}" = "true" ]; then
  cat > /etc/nginx/snippets/frontend-upstream.conf <<EOF
upstream frontend {
    server ${FRONTEND_HOST:-frontend}:${FRONTEND_PORT:-3000};
    keepalive 16;
}
EOF
  cat > /etc/nginx/snippets/frontend-locations.conf <<'EOF'
location /_next/static/ {
    include /etc/nginx/snippets/proxy-common.conf;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    proxy_pass http://frontend;
}

location / {
    include /etc/nginx/snippets/proxy-common.conf;
    proxy_pass http://frontend;
}
EOF
else
  : > /etc/nginx/snippets/frontend-upstream.conf
  cat > /etc/nginx/snippets/frontend-locations.conf <<'EOF'
location / {
    default_type application/json;
    return 200 '{"service":"api-gateway","status":"ok","health":"/api/health"}';
}
EOF
fi
