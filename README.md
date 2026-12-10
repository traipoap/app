# App — Log-Search Platform · live: [portfolio.traipoap.com](https://portfolio.traipoap.com)

[![Pipeline](https://github.com/traipoap/app/actions/workflows/pipeline.yml/badge.svg)](https://github.com/traipoap/app/actions/workflows/pipeline.yml)
![Go](https://img.shields.io/badge/Backend-Go%20%7C%20Gin-00ADD8)
![Astro](https://img.shields.io/badge/Frontend-Astro%207-ff5d01)
![Docker](https://img.shields.io/badge/Docker-GHCR-2496ed)
![Trivy](https://img.shields.io/badge/Security-Gitleaks%20%7C%20SonarQube%20%7C%20Trivy-13773d)

The application layer of the K3s GitOps log platform: a Go API and an Astro dashboard for searching and exporting logs stored in [Quickwit](https://quickwit.io/).

## Features

- JWT authentication — access + refresh tokens, bcrypt password hashing, role-based (admin) access
- Log search UI backed by Quickwit (index listing + query with paging)
- Server-side log export to **CSV / JSON / NDJSON**, listed, downloaded, and deleted from the dashboard
- SQLite persistence for user accounts — no external database required (export history is tracked as files on disk)
- Multi-stage, non-root container images (Alpine)
- Secure CI/CD: Gitleaks + SonarQube gate before build, Trivy scan before push, path-filtered builds, GHCR delivery

## Architecture

```mermaid
flowchart LR
    B["Browser"] --> F["Frontend · Astro (:4321)"]
    F -->|"/api/* via dev proxy / reverse proxy"| A["Backend · Go + Gin (:8080)"]
    A -->|"Quickwit REST API"| Q["Quickwit · log search engine"]
    A --> DB["SQLite · user accounts"]
    A --> FS["exports/ · CSV, JSON, NDJSON files + hash registry"]
```

The frontend is static-first: it calls same-origin `/api/*`, which the Astro dev server (or a reverse proxy in the cluster) forwards to the backend. The backend proxies search queries to Quickwit and writes exports as files.

## Tech Stack

| Layer | Tools |
|---|---|
| Backend | Go 1.26+, Gin, GORM + SQLite, golang-jwt, bcrypt |
| Frontend | Astro 7, TypeScript, Vite |
| Containers | Multi-stage Docker builds, Alpine, non-root users |
| CI/CD | GitHub Actions, GHCR |
| Security gates | Gitleaks, SonarQube, Trivy |
| Log engine | Quickwit (deployed by the infra repo) |

## Repository Structure

```
├── backend/            # Go API (auth, search, export)
│   ├── config/             # env + JWT configuration
│   ├── controllers/        # HTTP handlers
│   ├── middleware/         # JWT / role auth
│   ├── models/             # GORM models
│   ├── routers/            # route setup
│   └── services/           # Quickwit client, export, JWT
├── frontend/           # Astro dashboard (pages, components, scripts)
├── docker/             # Dockerfile per service (backend, frontend)
├── .github/workflows/  # pipeline + reusable build/scan/push workflow
├── sonar-project.properties
└── start-app.sh        # local dev runner
```

> Local-only files (gitignored, created at runtime): `backend/data/` (SQLite user database), `backend/exports/` (export files + their registry), and optional `.env` files.

## Prerequisites

| Tool | Minimum Version |
|---|---|
| Go | ≥ 1.26 |
| Node.js | ≥ 22.12 |
| npm | ≥ 10 |

Plus a reachable Quickwit instance (the infra repo deploys it; the local default is `http://127.0.0.1:7280`).

## Quickstart (local development)

### 1. Clone the repository

```bash
git clone https://github.com/traipoap/app.git
cd app
```

### 2. Set the backend environment

`JWT_SECRET` is required — the backend refuses to start without it:

```bash
export JWT_SECRET="$(openssl rand -hex 32)"
export QUICKWIT_URL="http://127.0.0.1:7280"   # optional, this is the default
```

### 3. Run the app

```bash
bash start-app.sh
```

- **Backend** → <http://localhost:8080>
- **Frontend** → <http://localhost:4321> (dev server proxies `/api/*` to the backend)

Or manually:

```bash
(cd backend && go run main.go) &        # API on :8080
cd frontend && npm install && npm run dev   # dashboard on :4321
```

### 4. Sign in

A demo admin user is seeded on first start:

| Username | Password |
|---|---|
| `admin@example.com` | `admin123` |

> Seeded for local use only — delete or change it before pointing the dashboard at real data.

## Environment Variables

### Backend

| Variable | Required | Default | Description |
|---|---|---|---|
| `JWT_SECRET` | ✅ | — | HMAC secret for signing access/refresh tokens |
| `QUICKWIT_URL` | | `http://127.0.0.1:7280` | Base URL of the Quickwit API |
| `BACKEND_PORT` | | `8080` | HTTP listen port |
| `CORS_ORIGINS` | | `http://localhost:4321, http://127.0.0.1:4321` | Comma-separated allowed origins |
| `DATABASE_PATH` | | `backend/data/users.db` | SQLite file location |

### Frontend

| Variable | Default | Description |
|---|---|---|
| `API_PROXY_TARGET` | `http://localhost:8080` | Where dev/preview servers proxy `/api/*` |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated allowed hostnames (Vite host check) |

## API

All `/api` endpoints except `login`/`refresh` require `Authorization: Bearer <access token>`. Search and export endpoints are restricted to the `admin` role.

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/auth/login` | Sign in → access + refresh tokens |
| `POST` | `/api/auth/refresh` | Exchange a refresh token for a new access token |
| `POST` | `/api/auth/logout` | Log out |
| `GET` | `/api/profile` | Current user profile |
| `GET` | `/api/indices` | List Quickwit indexes |
| `GET` | `/api/search` | Search logs (query, index, paging) |
| `GET` | `/api/export` | Trigger a server-side export |
| `GET` | `/api/exports` | List generated exports |
| `GET` | `/api/exports/:filename` | Download an export |
| `DELETE` | `/api/exports/:filename` | Delete an export |

Example:

```bash
TOKEN="<access token>"
curl "http://localhost:8080/api/search?query=8.8.8.8&max_hits=5" \
  -H "Authorization: Bearer $TOKEN"
```

## Docker

```bash
docker build -t lumina-backend -f docker/backend/Dockerfile .
docker build -t lumina-frontend -f docker/frontend/Dockerfile .
```

Both images are multi-stage and run as a non-root user. The backend image requires `JWT_SECRET` at runtime, and the frontend image takes `ALLOWED_HOSTS` / `API_PROXY_TARGET` as build args or env.

## CI/CD Pipeline

GitHub Actions (`.github/workflows/pipeline.yml`) runs on every push to `main` and every PR:

1. **Security gate** — Gitleaks (secrets, full history) + SonarQube (quality gate). Either failure skips the builds.
2. **Build** — only for changed services (`backend/**` + `docker/backend/**`, `frontend/**` + `docker/frontend/**`).
3. **Trivy scan** — scan the image before push; fixable CRITICAL/HIGH findings block the push (SARIF lands in the GitHub Security tab).
4. **Push** — to GHCR (`ghcr.io/traipoap/backend-portfolio`, `ghcr.io/traipoap/frontend-portfolio`, tag = first 7 chars of the commit SHA).

Manual trigger: `workflow_dispatch` with `force_build = true` rebuilds both services (e.g., after docs-only changes).

```mermaid
flowchart LR
    A["git push / PR"] --> B["Pipeline"]
    B --> S1["Gitleaks (full history)"]
    B --> S2["SonarQube (quality gate)"]
    S1 --> G{"gate passed?"}
    S2 --> G
    G -->|"yes + paths changed"| C["Build image"]
    G -->|"no"| X["build skipped"]
    C --> T["Trivy scan"]
    T --> TG{"Trivy passed?"}
    TG -->|"yes"| D["Push image to GHCR"]
    TG -->|"no"| Y["push blocked<br/>(SARIF still uploaded)"]
    D --> E["ArgoCD picks up the new tag (gitops repo)"]
```

### Repository secrets and variables

| Type | Name | Used by |
|---|---|---|
| Variable | `SONAR_HOST_URL` | SonarQube job |
| Variable | `AWS_ECR` | ECR registry host (build/push) |
| Variable | `AWS_S3_BUCKET` | Frontend static upload |
| Secret | `SONAR_TOKEN` | SonarQube job |
| Secret | `AWS_ACCESS_KEY_ID` | ECR/S3 (OIDC planned) |
| Secret | `AWS_SECRET_ACCESS_KEY` | ECR/S3 (OIDC planned) |
| Secret | `AWS_S3_REGION` | S3 upload |

> GHCR uses the workflow's built-in `GITHUB_TOKEN` (`packages: write`) — no long-lived PAT. All secrets live in GitHub **Settings → Secrets and variables → Actions**; nothing is hardcoded in the workflow files. The SonarQube project key is not a secret, so it lives in [`sonar-project.properties`](sonar-project.properties).
>
> Dependabot and fork PRs cannot read repository secrets, so the SonarQube job is skipped there; gitleaks and the per-service build + Trivy scan still run (without pushing).

## Deployment

No cluster manifests in this repo — the pipeline stops at a verified, pushed image. ArgoCD in the [gitops repository](https://github.com/traipoap/gitops) consumes those GHCR images and rolls them in-cluster.

## Security

**In place:**

- JWT authentication (15-minute access tokens, 7-day refresh) with bcrypt-hashed passwords
- Role-based access — search/export endpoints are admin-only
- CORS restricted to configured origins
- Multi-stage, non-root container images with minimal Alpine bases
- Gitleaks secret scanning of the full git history before every build
- SonarQube quality gate — new security issues fail the pipeline
- Trivy image scan before push — fixable CRITICAL/HIGH blocks the release
- GHCR push via the built-in `GITHUB_TOKEN` (`packages: write`); no long-lived PAT
- AWS credentials are used only on push runs — PRs build and scan but never push images

**Planned improvements:**

- OIDC (workload identity) for GHCR push instead of a PAT
- cosign image signing with ArgoCD image verification
- SBOM (syft) published as build artifacts

## Troubleshooting

**Backend won't start:**

```
JWT_SECRET environment variable is required
```

→ `export JWT_SECRET="$(openssl rand -hex 32)"` and restart.

**Search returns errors or no indexes:**

```bash
curl "$QUICKWIT_URL/api/v1/indexes"
```

→ Confirm the Quickwit URL is reachable from the machine running the backend.

**401 / CORS errors in the dashboard:**

- The access token expires after 15 minutes — sign in again (the client auto-refreshes).
- If the dashboard is served from a different origin, add it to the backend's `CORS_ORIGINS`.

**Frontend dev server can't reach the API:**

→ Check `API_PROXY_TARGET` (shell env or `frontend/.env`) points at the running backend.

**Reset local state:** delete `backend/data/users.db` and `backend/exports/`.

## Related Repositories

| Repository | Purpose |
|---|---|
| [traipoap/traipoap](https://github.com/traipoap) | Summary — platform overview and documentation |
| [traipoap/infra](https://github.com/traipoap/infra) | Infrastructure — Proxmox VMs (Terraform) + K3s cluster setup (Ansible) |
| [traipoap/app](https://github.com/traipoap/app) | Application — this repository (Go/Gin API + Astro dashboard) |
| [traipoap/microservices-demo](https://github.com/traipoap/microservices-demo) | DevSecOps — CI/CD pipeline for the Google microservices demo (Gitleaks, SonarQube, Trivy, cosign, GHCR, GitOps) |
| [traipoap/gitops](https://github.com/traipoap/gitops) | GitOps — ArgoCD manifests (Applications, AppProjects) |
