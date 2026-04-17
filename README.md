# Rate Limit Project

Multi-layer application-level rate limiting for Next.js + NestJS. Five parallel limiter layers keyed on different dimensions catch attacks that single-key rate limiters miss.

| Layer | Key | Catches | Limit |
|-------|-----|---------|-------|
| Per-IP | `ip` | Simple flooding | 100/min |
| Per-JA4 | `ja4` | IP rotation (same TLS fingerprint) | 200/min |
| Per-session | `ip:ja4` | Precision per-client | 5-100/min (profile) |
| Per-account | `normalize(email)` | Credential stuffing | 10/min |
| Per-user | `userId` | Authenticated abuse | 60/min |

A request is blocked if **any** layer rejects it.

## Prerequisites

- Node.js 24+ (see `.nvmrc`)
- pnpm 10+
- Docker (for Redis)

## Setup

```bash
# Install dependencies
pnpm install

# Start Redis
docker compose up -d

# Create the API env file
cp apps/api/.env.example apps/api/.env
# Or create it manually:
echo 'PROXY_SIGNING_SECRET=local-dev-secret-change-in-prod' > apps/api/.env
```

## Running

```bash
# Start both apps (web: 3000, api: 3001)
pnpm dev
```

Or start each app individually:

```bash
# Terminal 1 — NestJS API
pnpm --filter api dev

# Terminal 2 — Next.js frontend
pnpm --filter web dev
```

## Verify it works

### 1. Health checks

```bash
# Liveness
curl http://localhost:3001/health
# {"status":"ok"}

# Readiness (checks Redis)
curl http://localhost:3001/ready
# {"status":"ready","redis":"connected"}
```

### 2. Rate limit headers on normal request

```bash
curl -v http://localhost:3001/demo/standard \
  -H "x-forwarded-for: 10.0.0.1" \
  -H "x-vercel-ja4-digest: test_ja4"
```

Look for these response headers:
```
X-RateLimit-Limit: 30
X-RateLimit-Remaining: 29
```

### 3. Trigger a 429 (session limit)

Send more requests than the standard limit (30/min) from the same IP + JA4:

```bash
for i in $(seq 1 35); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 203.0.113.42" \
    -H "x-vercel-ja4-digest: t13d_chrome_fp" \
    http://localhost:3001/demo/standard)
  echo "Request $i: $status"
done
```

Expected: requests 1-30 return `200`, then `429` with a `Retry-After` header.

### 4. IP rotation attack (caught by per-JA4 layer)

Different IPs, same JA4 fingerprint. The per-IP layer won't catch this, but the per-JA4 layer (200/min) will:

```bash
for i in $(seq 1 205); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 198.51.100.$((i % 254 + 1))" \
    -H "x-vercel-ja4-digest: ATTACKER_TOOL_JA4" \
    http://localhost:3001/demo/standard)
  if [ "$status" = "429" ]; then
    echo "Blocked at request $i by per-JA4 layer"
    break
  fi
done
```

### 5. Shared NAT (no false positive)

Two users behind the same IP with different browsers should get separate session buckets:

```bash
# User A (Chrome JA4)
curl -s -o /dev/null -w "Chrome: %{http_code}\n" \
  -H "x-forwarded-for: 10.0.0.1" \
  -H "x-vercel-ja4-digest: chrome_ja4" \
  http://localhost:3001/demo/standard

# User B (Firefox JA4) — same IP, different session bucket
curl -s -o /dev/null -w "Firefox: %{http_code}\n" \
  -H "x-forwarded-for: 10.0.0.1" \
  -H "x-vercel-ja4-digest: firefox_ja4" \
  http://localhost:3001/demo/standard
```

Both should return `200` — they don't share a session bucket.

### 6. Credential stuffing (caught by per-account layer)

Different IPs and fingerprints targeting one email. Source-based limiters miss this entirely:

```bash
for i in $(seq 1 12); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 198.51.100.$((i % 254 + 1))" \
    -H "x-vercel-ja4-digest: tool_ja4_$i" \
    -H "Content-Type: application/json" \
    -d '{"email":"victim@example.com","password":"guess'$i'"}' \
    -X POST \
    http://localhost:3001/demo/login)
  echo "Attempt $i: $status"
done
```

Expected: attempts 1-10 return `200`, then `429` (per-account layer, 10/min per email).

### 7. Strict profile (auth brute force)

Login endpoint uses the strict profile (5/min per session):

```bash
for i in $(seq 1 7); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 203.0.113.99" \
    -H "x-vercel-ja4-digest: attacker_ja4" \
    -H "Content-Type: application/json" \
    -d '{"email":"target@example.com","password":"wrong'$i'"}' \
    -X POST \
    http://localhost:3001/demo/login)
  echo "Attempt $i: $status"
done
```

Expected: blocked after 5 attempts.

### 8. HMAC trust boundary (bypass prevention)

Direct API calls without a valid HMAC signature are treated as untrusted — forged Vercel headers are ignored:

```bash
# Forged headers, no HMAC — API uses socket IP, ignores x-forwarded-for
curl -v http://localhost:3001/demo/standard \
  -H "x-forwarded-for: FORGED_IP" \
  -H "x-vercel-ja4-digest: FORGED_JA4"
```

The response will still work (200 or 429), but the API uses the socket IP internally, not the forged `FORGED_IP`.

### 9. Skip-throttle endpoint

The info endpoint is never rate limited:

```bash
for i in $(seq 1 50); do
  status=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:3001/demo/info)
  if [ "$status" != "200" ]; then
    echo "Unexpected status at request $i: $status"
    break
  fi
done
echo "All 50 requests returned 200"
```

### 10. Redis down resilience

```bash
# Stop Redis
docker compose stop redis

# Requests still work (fallback to in-memory rate limiting)
curl http://localhost:3001/demo/standard \
  -H "x-forwarded-for: 10.0.0.1" \
  -H "x-vercel-ja4-digest: test_ja4"
# Should return 200 (not 500)

# Check API logs — you should see:
# WARN [FallbackStorage] { event: 'rate-limit.fallback-active', ... }

# Restart Redis
docker compose start redis

# Check readiness recovers
curl http://localhost:3001/ready
# {"status":"ready","redis":"connected"}
```

### 11. Run the full attack simulation script

```bash
bash tooling/scripts/simulate-attack.sh
```

This runs all 5 scenarios end-to-end and prints which requests get blocked.

## Through the Next.js proxy

All the above tests hit the NestJS API directly (no HMAC). To test the full proxy chain with HMAC signing:

```bash
# Via Next.js proxy (localhost:3000 -> localhost:3001)
# Requires both apps running (pnpm dev)
curl http://localhost:3000/api/demo/standard
curl http://localhost:3000/api/demo/info
curl -X POST http://localhost:3000/api/demo/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"test"}'
```

The proxy adds HMAC signatures automatically, so the API trusts forwarded headers.

## Running tests

```bash
# Unit tests (68 tests, no Redis needed)
pnpm --filter api test

# E2E tests (17 tests, requires Redis)
docker compose up -d
pnpm --filter api test:e2e

# Lint + type-check
pnpm lint
pnpm check-types
```

## Project structure

```
apps/
  api/          NestJS 11 — rate limiting engine
    src/
      throttle/ Multi-layer guard, Redis storage, fingerprint extraction
      config/   Zod-validated env vars
      redis/    ioredis provider with health checks
      health/   /health + /ready endpoints
      demo/     Demo endpoints for all throttle profiles
    test/
      throttle/ Unit tests (68)
      e2e/      E2E tests (17)
  web/          Next.js 16 — BFF proxy with HMAC signing
    src/
      app/api/  Catch-all proxy route handler
      lib/      HMAC proxy signer

packages/
  shared-types/       Vercel header constants, rate limit response types
  typescript-config/  Shared tsconfig (base, next, nest)
  eslint-config/      Shared ESLint config (base, next, nest)

docs/
  rate-limit-vs-waf.md   Comparison: app-level rate limiting vs AWS WAF

tooling/
  scripts/
    simulate-attack.sh   Automated attack scenario simulation
```

## Demo endpoints

| Endpoint | Method | Profile | Layers |
|----------|--------|---------|--------|
| `/demo/public` | GET | relaxed (100/min) | IP, JA4, session |
| `/demo/standard` | GET | standard (30/min) | IP, JA4, session |
| `/demo/login` | POST | strict (5/min) | IP, JA4, session, **per-account** |
| `/demo/protected` | GET | standard (30/min) | IP, JA4, session, per-user (if auth'd) |
| `/demo/info` | GET | none (skipped) | — |
| `/health` | GET | none (skipped) | — |
| `/ready` | GET | none (skipped) | — |
