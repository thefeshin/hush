<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset=".github/images/hush-banner-black.png">
    <source media="(prefers-color-scheme: dark)" srcset=".github/images/hush-banner-white.png">
    <img src=".github/images/hush-banner-black.png" alt="HUSH" width="860">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/thefeshin/hush/stargazers"><img src="https://img.shields.io/github/stars/thefeshin/hush?style=flat-square" alt="GitHub Stars"></a>
  <a href="https://github.com/thefeshin/hush/network/members"><img src="https://img.shields.io/github/forks/thefeshin/hush?style=flat-square" alt="GitHub Forks"></a>
  <a href="https://github.com/thefeshin/hush/blob/main/LICENSE"><img src="https://img.shields.io/github/license/thefeshin/hush?style=flat-square" alt="License"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/PostgreSQL-316192?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker">
  <img src="https://img.shields.io/badge/Nginx-009639?style=flat-square&logo=nginx&logoColor=white" alt="Nginx">
</p>

English | [فارسی](README.fa.md) | [License](LICENSE)

HUSH is a self-hosted private messaging relay focused on client-side cryptography and minimal server trust. The backend relays encrypted payloads and stores only metadata needed for routing, discovery, and session management. It should be treated as a client-side encrypted chat relay, not as a strict zero-knowledge vault. It’s built with Iran’s internet reality in mind: recurring shutdowns, filtering, packet disruption, and periods where even SMS can be restricted or unreliable. In those conditions, local messenger options are often assumed to be monitored, leaving few trusted internal choices for private communication.

## Table of Contents

- [What HUSH Provides](#what-hush-provides)
- [Repository Layout](#repository-layout)
- [Security and Realtime Notes](#security-and-realtime-notes)
- [Prerequisites](#prerequisites)
- [Online Deployment (Connected Host)](#online-deployment-connected-host)
- [Guided deployment (recommended)](#guided-deployment-recommended)
- [Manual Docker deployment](#manual-docker-deployment)
- [Local Development (Manual, No hush.sh local mode)](#local-development-manual-no-hushsh-local-mode)
- [CI Quality Gates](#ci-quality-gates)
- [CI Parity Checks](#ci-parity-checks)
- [CI Troubleshooting](#ci-troubleshooting)
- [Offline Deployment (Air-Gapped)](#offline-deployment-air-gapped)
- [On internet-connected machine](#on-internet-connected-machine)
- [Transfer to air-gapped machine](#transfer-to-air-gapped-machine)
- [On air-gapped machine](#on-air-gapped-machine)
- [Operations](#operations)
- [Current Status](#current-status)
- [Planned Improvements](#planned-improvements)
- [Language and License](#language-and-license)

## What HUSH Provides

- End-to-end encryption workflow in the client (Argon2id + HKDF + AES-GCM).
- Cookie-based authentication with refresh-token rotation.
- Real-time messaging over WebSocket with offline queue support.
- PWA frontend and Docker-first deployment.
- Air-gapped/offline bundle deployment scripts.

## Repository Layout

- `backend/`: FastAPI API + WebSocket relay.
- `frontend/`: React + TypeScript client (crypto, stores, PWA).
- `cli/`: interactive setup and secret generation.
- `offline/`: bundle/deploy scripts for air-gapped environments.
- `nginx/`: reverse proxy and TLS config.

## Security and Realtime Notes

- WebSocket authentication is cookie-only (`access_token` cookie).
- `subscribe_user` payload is `{"type":"subscribe_user"}` (no client `user_id`).
- REST and WebSocket payload validation enforces:
  - strict base64 decoding,
  - IV length = 12 bytes,
  - ciphertext caps (messages: 64 KiB decoded, thread metadata: 16 KiB decoded),
  - per-connection WebSocket safeguards (subscription cap + inbound rate guard).

## Prerequisites

- Docker + Docker Compose
- Python 3
- Node.js + npm (for local frontend dev)
- OpenSSL (for local cert generation)
- For air-gapped bootstrap: Ubuntu 22.04 (jammy) amd64 or Ubuntu 24.04 (noble) amd64

## Online Deployment (Connected Host)

### Guided deployment (recommended)

Linux/macOS:

```bash
chmod +x ./hush.sh
./hush.sh
```

`hush.sh` now runs Docker deployment only. Access app at `https://localhost`.

### Manual Docker deployment

```bash
docker compose build
docker compose up -d
docker compose ps
```

Development-only backend hot-reload bind mount lives in `docker-compose.override.yml`.

## Local Development (Manual, No hush.sh local mode)

1. Start PostgreSQL:

```bash
docker run -d --name hush-postgres -e POSTGRES_USER=hush -e POSTGRES_PASSWORD=hush -e POSTGRES_DB=hush -p 5432:5432 postgres:16-alpine
```

2. Start backend:

```bash
cd backend
python -m venv venv
# Windows: .\venv\Scripts\Activate.ps1
# Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Optional backend tests:

```bash
pip install -r requirements-dev.txt
pytest -q
```

3. Start frontend:

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:3000` (configured in `frontend/vite.config.ts`).

## CI Quality Gates

The repository now uses two CI workflows:

- Fast gates (`.github/workflows/ci.yml`) on every `push`, `pull_request`, and manual dispatch:
  - `Frontend | Test and Build`
  - `Backend | Format check (Black)`
  - `Backend | Run tests (Pytest)` (non-integration suite only)
- Integration gates (`.github/workflows/integration.yml`) with split execution:
  - PR/manual smoke scope:
    - `Integration | Backend realtime smoke`
    - `Integration | Frontend E2E smoke`
  - `main` push, nightly schedule, or manual full scope:
    - `Integration | Backend realtime full`
    - `Integration | Frontend E2E full`

Recommended branch protection policy:

- Require all fast-gate checks and both integration smoke checks on PRs.
- Keep full integration jobs informational initially; promote to required after flake stabilization.

## CI Parity Checks

These commands match GitHub Actions behavior:

Frontend:

```bash
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e:smoke
npm run test:e2e:full
```

Backend:

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
black --check app tests
PYTHONPATH=. pytest -q tests --ignore=tests/integration
PYTHONPATH=. pytest -q tests/integration -m smoke
PYTHONPATH=. pytest -q tests/integration
```

## CI Troubleshooting

- Troubleshooting guide: `docs/ci-troubleshooting.md`

## Offline Deployment (Air-Gapped)

### On internet-connected machine

Linux/macOS:

```bash
bash ./offline/build-bundle.sh --target all
```

Supported targets: Ubuntu 22.04 (jammy) amd64 and Ubuntu 24.04 (noble) amd64.

This produces:

- `offline/bundles/jammy-amd64/*` and/or `offline/bundles/noble-amd64/*`
- each bundle includes Docker image tar, all required `.deb` packages, manifests, checksums, and deployment scripts
- `.env` is intentionally excluded from bundles

### Transfer to air-gapped machine

Copy:

- the full project directory (including `offline/bundles/<target>-amd64/`)
- optional: copy `.env` if you want to reuse existing deployment secrets

SCP examples:

```bash
# Copy full repository
scp -r /path/to/hush user@AIRGAP_HOST:/opt/

# Optional: copy existing .env for secret reuse
scp /path/to/hush/.env user@AIRGAP_HOST:/opt/hush/
```

### On air-gapped machine

Linux/macOS:

```bash
bash ./offline/deploy-airgapped.sh
```

If `.env` already exists, deployment prompts you to use it or create a new one.
If `.env` is missing, deployment creates it on the air-gapped machine and prints the 12 words.

Manual equivalent steps:

```bash
bash ./offline/install-system-deps.sh
bash ./offline/init-airgap-env.sh
bash ./offline/deploy-offline.sh
```

Optional secret rotation on air-gapped machine:

```bash
bash ./offline/deploy-airgapped.sh --rotate-secrets
```

`install-system-deps.sh` installs Docker Engine + Compose plugin + Python3/PIP/venv from local `.deb` files only (no network), with mandatory checksum verification.

`.env` is mandatory for deployment; `deploy-offline.sh` hard-fails if it is missing or missing required keys and tells you exactly which command to run next.

## Operations

```bash
docker compose logs -f
docker compose ps
docker compose restart backend
docker compose down -v
```

## Current Status

P0 hardening is complete as of **February 10, 2026**:

- strict server-side participant authorization is enforced for REST and WebSocket message paths,
- WebSocket identity binding no longer trusts client-supplied `user_id`,
- WebSocket query-token auth is removed (cookie-only),
- raw master-key storage in `sessionStorage` is removed (memory-only runtime cache).

P1 hardening is also complete as of **February 10, 2026**:

- client lock now preserves PIN setup by default,
- REST fallback send path is aligned to `POST /api/messages`,
- offline bundle scripts generate supported `FAILURE_MODE=ip_temp`,
- backend startup fails fast on missing auth secrets or invalid failure mode,
- `/health/db` now returns sanitized `503` on database failure.

Post-P1 refactor/validation phases are complete as of **February 10, 2026**:

- legacy thread/conversation compatibility layers were removed in favor of conversation-first frontend state,
- realtime connection lifecycle is centralized under a single provider-owned path,
- strict payload guards are enforced for REST/WebSocket encrypted fields (base64 validation, IV length, ciphertext caps),
- WebSocket now applies per-connection subscription caps and inbound message rate guards.

Breaking client contract changes:

- WebSocket no longer accepts `?token=...`.
- `subscribe_user` payload is now `{"type":"subscribe_user"}` (no `user_id` field).

## Planned Improvements

1. Add additional full-integration scenarios for group membership race + duplicate event idempotency.
2. Promote full integration checks to required branch protection once flake rates are acceptable.
3. Add deployment-level override knobs for payload/rate limits where operators need tuning.

## Language and License

- Persian docs: `README.fa.md`
- License: MIT (`LICENSE`)
