#!/usr/bin/env bash
# One-shot VPS bootstrap for Stripe Connect Transfer.
# Run as root on a fresh Ubuntu 22.04/24.04 box.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/<you>/<repo>/main/deploy/setup.sh | sudo DOMAIN=connect.example.com bash
# or:
#   sudo DOMAIN=connect.example.com REPO_URL=https://github.com/<you>/<repo>.git bash setup.sh

set -euo pipefail

DOMAIN="${DOMAIN:?Set DOMAIN env var, e.g. DOMAIN=connect.example.com}"
REPO_URL="${REPO_URL:?Set REPO_URL env var, e.g. REPO_URL=https://github.com/you/repo.git}"
APP_DIR="${APP_DIR:-/var/www/connect-stripe}"
DASHBOARD_PASSWORD="${DASHBOARD_PASSWORD:-$(openssl rand -base64 18)}"

echo "→ Updating system packages"
apt-get update -y
apt-get upgrade -y

echo "→ Installing Node 20, nginx, certbot, git, build tools (for better-sqlite3)"
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs nginx certbot python3-certbot-nginx git build-essential ufw

echo "→ Configuring firewall"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo "→ Cloning repo to $APP_DIR"
mkdir -p "$(dirname "$APP_DIR")"
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR" && git pull
else
  git clone "$REPO_URL" "$APP_DIR"
fi

echo "→ Installing backend deps"
cd "$APP_DIR/backend"
npm install --omit=dev

echo "→ Installing frontend deps + building"
cd "$APP_DIR/frontend"
npm install
NEXT_TELEMETRY_DISABLED=1 npm run build

echo "→ Writing backend .env"
cat > "$APP_DIR/backend/.env" <<EOF
DASHBOARD_PASSWORD="$DASHBOARD_PASSWORD"
PORT=4242
PUBLIC_URL=https://$DOMAIN
EOF
chmod 600 "$APP_DIR/backend/.env"

echo "→ Creating data dir + setting ownership"
mkdir -p "$APP_DIR/backend/data"
chown -R www-data:www-data "$APP_DIR"

echo "→ Installing systemd units"
sed "s|/var/www/connect-stripe|$APP_DIR|g" "$APP_DIR/deploy/connect-backend.service"  > /etc/systemd/system/connect-backend.service
sed "s|/var/www/connect-stripe|$APP_DIR|g" "$APP_DIR/deploy/connect-frontend.service" > /etc/systemd/system/connect-frontend.service
systemctl daemon-reload
systemctl enable connect-backend connect-frontend
systemctl restart connect-backend connect-frontend

echo "→ Installing nginx site"
sed "s|YOUR_DOMAIN|$DOMAIN|g" "$APP_DIR/deploy/nginx.conf" > /etc/nginx/sites-available/connect-stripe

# Disable default site if present
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/connect-stripe /etc/nginx/sites-enabled/connect-stripe

# Initially serve plain HTTP so certbot can do its challenge.
# We'll temporarily strip the SSL block.
cat > /etc/nginx/sites-available/connect-stripe <<NGINX
server {
    listen 80;
    server_name $DOMAIN;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 200 'awaiting cert'; add_header Content-Type text/plain; }
}
NGINX
nginx -t && systemctl reload nginx

echo "→ Requesting Let's Encrypt cert for $DOMAIN"
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" --redirect

echo "→ Replacing nginx config with the real one"
sed "s|YOUR_DOMAIN|$DOMAIN|g" "$APP_DIR/deploy/nginx.conf" > /etc/nginx/sites-available/connect-stripe
nginx -t && systemctl reload nginx

echo
echo "=========================================================="
echo " ✅ Deploy complete"
echo
echo "  Dashboard:      https://$DOMAIN"
echo "  Username:       admin"
echo "  Password:       $DASHBOARD_PASSWORD"
echo
echo "  (saved in $APP_DIR/backend/.env — chmod 600)"
echo
echo "  Webhook URL pattern: https://$DOMAIN/webhook/<platform_id>"
echo "  Logs: journalctl -u connect-backend -f"
echo "        journalctl -u connect-frontend -f"
echo "=========================================================="
