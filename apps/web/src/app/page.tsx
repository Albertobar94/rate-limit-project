import type { ReactNode } from "react";

export default function HomePage(): ReactNode {
  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 720, margin: "0 auto", padding: 40 }}>
      <h1>Rate Limit Demo</h1>
      <p>
        This Next.js app proxies API requests to a NestJS backend with multi-layer
        rate limiting. All Vercel security headers (IP, JA4 TLS fingerprint, geo)
        are forwarded via HMAC-signed requests.
      </p>
      <h2>Test Endpoints</h2>
      <ul>
        <li><code>GET /api/demo/public</code> — relaxed (100/min)</li>
        <li><code>GET /api/demo/standard</code> — standard (30/min)</li>
        <li><code>POST /api/demo/login</code> — strict (5/min) + per-account (10/min)</li>
        <li><code>GET /api/demo/protected</code> — per-user (60/min when auth)</li>
        <li><code>GET /api/demo/info</code> — rate limit info (not limited)</li>
        <li><code>GET /api/health</code> — liveness check</li>
        <li><code>GET /api/ready</code> — readiness check (pings Redis)</li>
      </ul>
    </main>
  );
}
