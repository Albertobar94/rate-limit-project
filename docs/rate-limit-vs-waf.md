# Application Rate Limiting vs AWS WAF — Comparison

## Approach A: Application-Level Multi-Layer Rate Limiting (This Project)

**How it works:** Next.js (Vercel) extracts security headers (IP, JA4 TLS fingerprint, geo) and proxies them via HMAC-signed requests to a NestJS API. The API runs 5 parallel limiter layers backed by Redis, each keyed on a different dimension.

### Limiter Layers

| Layer | Key | Catches | Limit |
|-------|-----|---------|-------|
| Per-IP | `ip` | Simple flooding | 100/min |
| Per-JA4 | `ja4` | IP rotation (same tool = same TLS fingerprint) | 200/min |
| Per-session | `ip:ja4` | Precision per-client | 5-100/min (profile) |
| Per-account | `normalize(email)` | Credential stuffing | 10/min |
| Per-user | `userId` | Authenticated abuse | 60/min |

### Summary

| Dimension | Detail |
|-----------|--------|
| **Estimation** | 3-4 days (implementation + testing) |
| **Infra cost** | Redis: ~$15-25/mo (Upstash) or ~$30-50/mo (ElastiCache) |
| **Maintenance** | Code-owned, version-controlled, locally testable |
| **Flexibility** | Full: custom multi-layer keys, per-account, per-user, business logic |
| **Deployment risk** | Low: no DNS/CDN changes, incremental rollout |
| **Observability** | Full: every decision logged, per-layer metrics |

### Benefits

- Multi-dimensional identity model that WAF cannot replicate (per-account, per-user)
- Locally testable with unit + E2E tests
- Incremental rollout: enable per-route, per-environment
- No DNS/CDN dependency
- Semantic rate limiting: different limits per business action

### Drawbacks

- Attacks reach the application layer before blocking (consumes compute)
- No L3/L4 DDoS protection
- Redis is a critical dependency
- Cannot block before TLS termination

### Possible Blockers

- JA4/JA3 headers require Vercel WAF/Firewall feature enabled
- Redis must be reachable from all Vercel function regions
- `proxyClientMaxBodySize` defaults to 10MB in Next.js 16

---

## Approach B: AWS WAF (on CloudFront or ALB)

**How it works:** AWS WAF inspects requests at the CDN/LB edge and blocks before they reach the origin. Rate-based rules can combine up to 5 custom aggregation keys.

### Current WAF Capabilities (as of 2025)

AWS WAF supports **11 custom aggregation key types** for rate-based rules:

- Source IP, Forwarded IP, ASN
- HTTP header (named), Cookie (named), Query argument (named)
- Query string, URI path, HTTP method
- Label namespace (from upstream rules)
- **JA3 and JA4 fingerprints** (since March 2025)

Up to **5 keys can be combined** per rate-based rule. Geo-scoping via scope-down statements.

### Summary

| Dimension | Detail |
|-----------|--------|
| **Estimation** | 4-6 days (WAF rules + CloudFront/ALB setup + DNS + testing) |
| **Infra cost** | $5/ACL + $1/rule + $0.60/M requests. Bot Control Targeted: $10/mo + $10/M after 1M |
| **Maintenance** | IaC (SST/CDK): declarative but verbose |
| **Flexibility** | Good for network-level signals. Cannot do per-account/per-user |
| **Deployment risk** | **HIGH if CloudFront in front of Vercel**. Low if on ALB |
| **Observability** | WAF logs to S3/CloudWatch: coarser than app-level |

### Benefits

- Blocks at edge BEFORE request reaches origin (saves compute)
- L3/L4/L7 DDoS protection (Shield Standard free)
- Managed rule groups: Bot Control, Known Bad Inputs, IP reputation
- JA4 + IP + header composite rate limiting at the edge
- No application code changes for basic protection

### Drawbacks

- **Cannot do per-account limiting** (email/username): no application context at edge
- **Cannot do per-user limiting** (session/JWT): cookie-based key is fragile
- Max **10 rate-based rules per ACL** (hard limit)
- Bot Control Targeted is expensive ($10/M = $990/mo at 100M req)
- ML rules take **24 hours to initialize**
- **CloudFront + Vercel double-CDN**: ISR, image optimization, edge functions may break
- **DNS migration risk**: single misconfiguration = site-wide outage
- Testing requires deployed infrastructure
- WAF charges per request even for blocked attacks ($0.60/M)
- Missing aggregation key = request excluded from rate counting

### Possible Blockers

- JA4 aggregation unavailable in GovCloud, China, some AP regions
- Rule priority ordering errors silently block legitimate traffic
- SST/CDK WAF constructs are deeply nested: high configuration surface for mistakes
- **DNS outage risk**: changing DNS from Vercel to CloudFront requires simultaneous correct TTL propagation, ACM cert validation, and origin configuration

---

## Side-by-Side Comparison

| Capability | App-Level (This Project) | AWS WAF |
|------------|-------------------------|---------|
| Per-IP limiting | Yes | Yes |
| JA4/JA3 fingerprint | Yes (via Vercel headers) | Yes (native since 2025) |
| Per-account (email) | **Yes** | No (no app context) |
| Per-user (auth'd) | **Yes** | Limited (cookie key) |
| Composite keys | Unlimited layers | Max 5 keys, 10 rules |
| Block before origin | No (L7 only) | **Yes (edge)** |
| DDoS protection | No | **Yes (Shield)** |
| Local testing | **Yes** | No |
| DNS risk | None | **High** |
| Cost at 100M req/mo | ~$25/mo (Redis) | ~$65/mo (WAF) + ~$990/mo (Bot Control) |
| Implementation time | 3-4 days | 4-6 days |

---

## Recommendation

**Layer both, sequenced:**

| Priority | Layer | What | When |
|----------|-------|------|------|
| **Now** | Vercel Edge | Enable Vercel Firewall for DDoS + JA4 headers | Config only (1 hour) |
| **Now** | Application | This project: multi-layer rate limiting | 3-4 days |
| **Later** | AWS WAF on ALB | When NestJS deploys to AWS (ECS/Lambda via SST) | When infra moves to AWS |

### Why NOT put CloudFront in front of Vercel

1. **Double-CDN problem**: Vercel already has a CDN. CloudFront in front creates double-proxying, adding latency and potential header conflicts
2. **Vercel feature breakage**: ISR, image optimization, edge functions, and proxy.ts assume Vercel controls the CDN layer
3. **DNS migration risk**: the single highest-risk operation. Misconfiguration = total outage
4. **Marginal gain**: Vercel already provides L3/L4 DDoS protection and JA4 headers

### When AWS WAF makes sense

- NestJS API moves to AWS (ECS/Fargate via SST): attach WAF to ALB directly
- Need compliance-grade WAF logging (PCI-DSS, SOC2)
- Need managed Bot Control with browser challenges
- Need geo-blocking at scale (entire countries)

### Vision alignment

For the stated vision (real security for apps using REST, Swagger, Next.js, Vercel, SST, AWS):

1. **Frontend (Vercel)**: Vercel Firewall + this project's proxy layer with HMAC trust boundary
2. **Backend (AWS via SST)**: Application rate limiting + AWS WAF on ALB as defense-in-depth
3. **Infrastructure**: Redis (Upstash Global or ElastiCache) for rate limit state
