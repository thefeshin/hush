# CI Troubleshooting

This guide covers common failures for:

- `.github/workflows/ci.yml` (fast checks)
- `.github/workflows/integration.yml` (smoke/full live integration)

## 1) Fast check failures

### `Frontend | Test and Build`

Typical causes:

- failing Vitest unit tests
- TypeScript compile errors in `npm run build`

Local repro:

```bash
cd frontend
npm ci
npm test
npm run build
```

### `Backend | Format check (Black)`

Typical causes:

- formatting drift in `backend/app` or `backend/tests`

Local repro:

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
black --check app tests
```

Fix:

```bash
cd backend
black app tests
```

### `Backend | Run tests (Pytest)`

Typical causes:

- unit/router regressions
- fixture or mocking mismatches

Local repro:

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
PYTHONPATH=. pytest -q tests --ignore=tests/integration
```

## 2) Integration workflow failures

## `Integration | Backend realtime smoke` / `Integration | Backend realtime full`

Typical causes:

- backend failed startup due missing env vars
- `/health` or `/health/db` never became healthy
- websocket timing or auth-cookie flow regressions

Local repro (backend already running at `127.0.0.1:8000`):

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
PYTHONPATH=. pytest -q tests/integration -m smoke
PYTHONPATH=. pytest -q tests/integration
```

## `Integration | Frontend E2E smoke` / `Integration | Frontend E2E full`

Typical causes:

- frontend preview not reachable on `127.0.0.1:3000`
- Playwright browser dependencies missing
- vault words/auth hash mismatch in CI env
- reconnect/queue behavior regressions

Local repro:

```bash
# terminal 1: backend
cd backend
export DATABASE_URL=postgresql://hush:hush@127.0.0.1:5432/hush_ci
export AUTH_HASH=3ZtXDrh4w/Ho06Orq1sjNKbWG64efDQLenFXGIyZkS0=
export KDF_SALT=MDEyMzQ1Njc4OWFiY2RlZg==
export JWT_SECRET=ci-jwt-secret
export FRONTEND_URL=http://127.0.0.1:3000
export HTTP_RATE_LIMIT_REQUESTS_PER_MINUTE=600
export HTTP_RATE_LIMIT_BURST_SIZE=120
export AUTH_RATE_LIMIT_REQUESTS_PER_MINUTE=240
export AUTH_RATE_LIMIT_BURST_SIZE=60
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# terminal 2: frontend
cd frontend
npm ci
npx playwright install chromium
npm run build
npm run preview -- --host 127.0.0.1 --port 3000

# terminal 3: playwright
cd frontend
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 \
PLAYWRIGHT_BACKEND_ORIGIN=http://127.0.0.1:8000 \
PLAYWRIGHT_VAULT_WORDS="alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu" \
npm run test:e2e:smoke
```

## 3) Failure artifacts in GitHub Actions

On integration failures, the workflow uploads:

- backend logs (`backend-ci.log`)
- frontend preview logs (`frontend-preview.log`) for E2E jobs
- Postgres logs (`postgres.log`)
- Playwright artifacts (`frontend/playwright-report`, `frontend/test-results`)

Use those first before retrying flaky runs.
