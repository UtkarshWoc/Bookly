#!/usr/bin/env bash
set -Eeuo pipefail

exec > >(tee -a /var/log/bookly-bootstrap.log) 2>&1

APP_DIR="${BOOKLY_APP_DIR:-/opt/bookly}"
REPO_URL="${BOOKLY_REPO_URL:-https://github.com/UtkarshWoc/Bookly.git}"
BRANCH="${BOOKLY_BRANCH:-main}"
ADMIN_PASSWORD="${BOOKLY_ADMIN_PASSWORD:?BOOKLY_ADMIN_PASSWORD must be provided in instance user data}"
ADMIN_EMAIL="${BOOKLY_ADMIN_EMAIL:-admin@bookly.dev}"
PAYMENT_PROVIDER="${BOOKLY_PAYMENT_PROVIDER:-mock}"
RAZORPAY_KEY_ID="${BOOKLY_RAZORPAY_KEY_ID:-}"
RAZORPAY_KEY_SECRET="${BOOKLY_RAZORPAY_KEY_SECRET:-}"
RAZORPAY_WEBHOOK_SECRET="${BOOKLY_RAZORPAY_WEBHOOK_SECRET:-}"

export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y ca-certificates curl git openssl

# Give the first Docker build breathing room on a 2 GiB instance without
# paying for a permanently larger machine.
if ! swapon --show=NAME | grep -q .; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v docker >/dev/null 2>&1; then
  apt-get install -y docker.io
fi

if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y docker-compose-v2 || apt-get install -y docker-compose-plugin
fi

systemctl enable --now docker

mkdir -p "$(dirname "$APP_DIR")"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$APP_DIR" reset --hard FETCH_HEAD
else
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"
cp .env.example .env

set_env() {
  local key="$1"
  local value="$2"
  if grep -q "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  else
    printf '%s=%s\n' "$key" "$value" >> .env
  fi
}

# Keep secrets out of Git and generate them once on the host.
set_env JWT_SECRET "$(openssl rand -hex 32)"
set_env INTERNAL_GATEWAY_SECRET "$(openssl rand -hex 32)"
set_env ADMIN_PASSWORD "$ADMIN_PASSWORD"
set_env ADMIN_EMAIL "$ADMIN_EMAIL"
set_env NODE_ENV production
set_env GATEWAY_PORT 80
set_env GATEWAY_HTTPS_PORT 443
set_env GRPC_GATEWAY_HOST 127.0.0.1
set_env BOOKING_REPLICAS 1
set_env PAYMENT_PROVIDER "$PAYMENT_PROVIDER"
set_env SEED_EVENTS true
if [ "$PAYMENT_PROVIDER" = "razorpay" ]; then
  set_env RAZORPAY_KEY_ID "$RAZORPAY_KEY_ID"
  set_env RAZORPAY_KEY_SECRET "$RAZORPAY_KEY_SECRET"
  set_env RAZORPAY_WEBHOOK_SECRET "$RAZORPAY_WEBHOOK_SECRET"
fi

chmod 600 .env

docker compose up -d --build
docker compose ps

echo "Bookly bootstrap completed. The public health check is http://<instance-public-ip>/api/health"
