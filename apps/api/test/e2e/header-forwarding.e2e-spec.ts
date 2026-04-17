import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { PROXY_HEADERS, VERCEL_HEADERS } from "@repo/shared-types";
import { createTestApp, signPath, TEST_SECRET } from "./test-helpers.js";

describe("Header Forwarding E2E", () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env["PROXY_SIGNING_SECRET"] = TEST_SECRET;
    process.env["THROTTLE_STANDARD_LIMIT"] = "100";

    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  describe("rate limit response headers", () => {
    it("returns X-RateLimit-Limit and X-RateLimit-Remaining on 200", async () => {
      const { signature, timestamp } = signPath("/demo/standard");

      const res = await request(app.getHttpServer())
        .get("/demo/standard")
        .set(PROXY_HEADERS.signature, signature)
        .set(PROXY_HEADERS.timestamp, timestamp)
        .set(VERCEL_HEADERS.forwardedFor, `10.77.${Math.floor(Math.random() * 254) + 1}.1`)
        .set(VERCEL_HEADERS.ja4Digest, `hf_ja4_${Date.now()}`);

      expect(res.status).toBe(200);
      expect(res.headers["x-ratelimit-limit"]).toBeDefined();
      expect(res.headers["x-ratelimit-remaining"]).toBeDefined();
      expect(Number(res.headers["x-ratelimit-remaining"])).toBeGreaterThanOrEqual(0);
    });
  });

  describe("429 response structure", () => {
    it("returns correct 429 body with retryAfter field", async () => {
      const ip = `10.78.${Math.floor(Math.random() * 254) + 1}.1`;
      const ja4 = `hf_429_${Date.now()}`;

      let lastRes = await request(app.getHttpServer()).get("/demo/standard");
      for (let i = 0; i < 110; i++) {
        const { signature, timestamp } = signPath("/demo/standard");
        lastRes = await request(app.getHttpServer())
          .get("/demo/standard")
          .set(PROXY_HEADERS.signature, signature)
          .set(PROXY_HEADERS.timestamp, timestamp)
          .set(VERCEL_HEADERS.forwardedFor, ip)
          .set(VERCEL_HEADERS.ja4Digest, ja4);

        if (lastRes.status === 429) {
          break;
        }
      }

      expect(lastRes.status).toBe(429);
      expect(lastRes.body).toHaveProperty("statusCode", 429);
      expect(lastRes.body).toHaveProperty("message");
      expect(lastRes.body).toHaveProperty("retryAfter");
      expect(lastRes.headers["retry-after"]).toBeDefined();
    });
  });

  describe("health endpoints bypass rate limiting", () => {
    it("GET /health is never rate limited", async () => {
      for (let i = 0; i < 20; i++) {
        const res = await request(app.getHttpServer()).get("/health");
        expect(res.status).toBe(200);
      }
    });

    it("GET /ready is never rate limited", async () => {
      for (let i = 0; i < 20; i++) {
        const res = await request(app.getHttpServer()).get("/ready");
        expect(res.status).not.toBe(429);
      }
    });
  });
});
