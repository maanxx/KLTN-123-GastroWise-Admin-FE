# GastroWise Web Admin (`KLTN-123-GastroWise-Admin-FE`)

Next.js 15 administration & partner portal (`admin` and `owner` roles), running on port `3002` locally and communicating exclusively through the Nginx API Gateway (`/api/v1`).

## Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local`):

| Variable | Required | Default / Example | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | Yes (staging/prod) | `http://localhost:8080/api/v1` | Nginx API Gateway base URL including `/api/v1` |
| `NEXT_PUBLIC_APP_NAME` | No | `GastroWise Admin` | Portal header display name |

## Local Development & Verification

```bash
npm ci
cp .env.example .env.local
npm run dev          # http://localhost:3002
npx tsc --noEmit
npm run lint
npm test             # Auth, RBAC, storage & 401 fail-closed regression tests
npm run build && npm run start   # Serves built bundle on http://localhost:3002
```

## Free-Tier Staging Deployment (Vercel)

1. Deploy only after Backend Gateway (`:8080` / HTTPS staging tunnel) allows the Vercel Admin origin.
2. Configure `NEXT_PUBLIC_API_URL=https://<STAGING_GATEWAY_HOST>/api/v1` and `NEXT_PUBLIC_APP_NAME="GastroWise Admin (Staging)"` in Vercel Project Settings -> Environment Variables (Preview/Staging).
3. Never configure MongoDB URIs, JWT secrets, or internal `:3001` / `:3003` / `:5000` service URLs in Admin FE.

## Rollback Instructions

- **Git revert:** `git revert <commit_sha>` on the branch and redeploy.
- **Vercel free-tier instant rollback:** In Vercel Dashboard -> Deployments -> select the last known good deployment -> **Promote to Production / Instant Rollback**.
