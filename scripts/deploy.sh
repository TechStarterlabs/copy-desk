#!/bin/bash
# Deploy automation.thestarterlabs.com/copy-desk on the VPS. Run by GitHub Actions
# (.github/workflows/deploy.yml) on every push to main, or by hand on the server.
# PORT, BASE_PATH (/copy-desk) and the other settings come from the server's .env (never committed).
set -e
cd /var/www/apps/copy-desk
git fetch origin main
git reset --hard origin/main
# PORT and BASE_PATH must be in the shell too: `next start -p $PORT` and next.config.js read them.
set -a; . <(grep -E '^(NODE_ENV|PORT|BASE_PATH)=' .env); set +a
# The database (127.0.0.1:5444).
docker compose -p copy-desk --env-file .env.db up -d db
# Installs everything (the Prisma CLI included) and generates Prisma Client (postinstall).
npm ci
# Apply pending migrations (prisma/migrations). The first run on the pre-Prisma database also marks the baseline
# (0_init) as applied, without running it (scripts/db-migrate.mjs).
npm run db:migrate
# Chromium for the brand-site crawler and audits (no-op when this Playwright version's browser is installed).
npx playwright install chromium
npm run build
pm2 reload copy-desk --update-env
echo "Deployed copy-desk $(git rev-parse --short HEAD)"
