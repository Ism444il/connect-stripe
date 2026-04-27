# Deploying to a fresh VPS

End-to-end guide to put this app on a clean Ubuntu 22.04 / 24.04 box behind nginx + Let's Encrypt.

## What you'll have after

- App running at `https://connect.yourdomain.com` (basic-auth: `admin` / generated password)
- Permanent webhook URL: `https://connect.yourdomain.com/webhook/<platform_id>`
- Permanent storefront API: `https://connect.yourdomain.com/checkout/create-payment-intent`
- HTTPS via Let's Encrypt with automatic renewal
- Backend + frontend as systemd services that restart on crash and start on boot

---

## 0. Provision the VPS

Anywhere works (Hetzner, DigitalOcean, Vultr, Linode, OVH). Minimum:

- **Ubuntu 22.04 or 24.04 LTS**
- **1 GB RAM, 1 vCPU, 10 GB disk** (overkill — the app uses ~150 MB RAM)
- A public IPv4 address

## 1. Point your subdomain at the VPS

In your DNS provider (Cloudflare, Namecheap, etc.):

| Type | Name      | Value           | Proxy |
| ---- | --------- | --------------- | ----- |
| A    | `connect` | `<your VPS IP>` | OFF   |

> ⚠️ If you use Cloudflare, set the proxy to **DNS only** (gray cloud) until certbot finishes. You can re-enable orange-cloud after, but then you don't need Let's Encrypt — Cloudflare provides its own cert.

Wait 1–2 minutes for DNS to propagate. Test:

```bash
dig +short connect.yourdomain.com
# should return your VPS IP
```

## 2. Push the code somewhere git can clone

The setup script clones over HTTPS, so push to GitHub/GitLab/Gitea (private repo is fine if you have a deploy key — easiest is public).

```bash
cd /Users/ismail/Documents/connect\ stripe
git init
git add -A
git commit -m "Initial multi-tenant version"
git remote add origin https://github.com/<you>/connect-stripe.git
git push -u origin main
```

## 3. SSH to the VPS as root

```bash
ssh root@<vps-ip>
```

## 4. Run the bootstrap script

One command, but pass your domain and repo URL:

```bash
DOMAIN=connect.yourdomain.com \
REPO_URL=https://github.com/<you>/connect-stripe.git \
bash <(curl -fsSL https://raw.githubusercontent.com/<you>/connect-stripe/main/deploy/setup.sh)
```

Or, if you prefer to clone first then run locally:

```bash
git clone https://github.com/<you>/connect-stripe.git /tmp/connect-stripe
DOMAIN=connect.yourdomain.com \
REPO_URL=https://github.com/<you>/connect-stripe.git \
bash /tmp/connect-stripe/deploy/setup.sh
```

It will:

1. `apt update && upgrade`
2. Install Node 20, nginx, certbot, git, build-essential, ufw
3. Open firewall for SSH + HTTPS
4. Clone the repo to `/var/www/connect-stripe`
5. `npm install` backend (production only) and frontend, then `npm run build` the frontend
6. Generate a strong random `DASHBOARD_PASSWORD` and write `backend/.env`
7. Install + start two systemd services
8. Drop in nginx config + request a Let's Encrypt cert

At the end it prints the dashboard URL and password. **Copy the password somewhere safe** — it's only shown once.

> If you'd rather pick your own password, set `DASHBOARD_PASSWORD=...` on the same command line.

## 5. Smoke test

```bash
curl -i https://connect.yourdomain.com/health
# {"ok":true,"ts":...,"auth_enabled":true}

curl -i -u admin:'<your-password>' https://connect.yourdomain.com/platforms
# {"items":[]}
```

Open `https://connect.yourdomain.com` in a browser → log in → **+ Add platform**.

## 6. Migrate Stripe webhook URLs

For every platform you had configured locally (with the cloudflared URL), update the Stripe webhook endpoint to:

```
https://connect.yourdomain.com/webhook/<platform_id>
```

You can find the URL on each platform's detail page in the dashboard.

## 7. (Optional) Migrate your local SQLite DB

If you set up platforms locally and want to keep them:

```bash
# from your laptop
scp "/Users/ismail/Documents/connect stripe/backend/data/app.db"* \
    root@<vps-ip>:/var/www/connect-stripe/backend/data/

ssh root@<vps-ip> 'chown www-data:www-data /var/www/connect-stripe/backend/data/* && systemctl restart connect-backend'
```

---

## Operations

### Logs

```bash
journalctl -u connect-backend  -f      # backend
journalctl -u connect-frontend -f      # frontend (Next.js)
tail -f /var/log/nginx/access.log
tail -f /var/log/nginx/error.log
```

### Restart

```bash
systemctl restart connect-backend connect-frontend
```

### Update from git

```bash
cd /var/www/connect-stripe
git pull
cd backend  && npm install --omit=dev
cd ../frontend && npm install && npm run build
systemctl restart connect-backend connect-frontend
```

### Backup the database

```bash
# Copy the SQLite DB. It's safe to copy while the app is running thanks to WAL.
sqlite3 /var/www/connect-stripe/backend/data/app.db ".backup /tmp/app.db.bak"
scp root@<vps-ip>:/tmp/app.db.bak ./backups/app-$(date +%F).db
```

Add to crontab for daily backup if you care:

```cron
0 3 * * * sqlite3 /var/www/connect-stripe/backend/data/app.db ".backup /var/backups/app-$(date +\%F).db"
```

### Rotate the dashboard password

```bash
sudo -e /var/www/connect-stripe/backend/.env
# change DASHBOARD_PASSWORD="..."
systemctl restart connect-backend
```

(Quote any value containing `#` or other special chars — see the README.)

---

## Files in this directory

| File                         | What it is                                          |
| ---------------------------- | --------------------------------------------------- |
| `setup.sh`                   | Bootstrap script — does everything in step 4        |
| `connect-backend.service`    | systemd unit — runs the Express backend             |
| `connect-frontend.service`   | systemd unit — runs `npm start` (Next.js prod mode) |
| `nginx.conf`                 | nginx site config — proxies + SSL                   |
