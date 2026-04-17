import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { PROXY_HEADERS, VERCEL_HEADERS } from "@repo/shared-types";
import { createTestApp, signPath, TEST_SECRET } from "./test-helpers.js";

describe("Rate Limit E2E", () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env["PROXY_SIGNING_SECRET"] = TEST_SECRET;
    process.env["THROTTLE_STANDARD_LIMIT"] = "5";
    process.env["THROTTLE_STRICT_LIMIT"] = "3";
    process.env["THROTTLE_RELAXED_LIMIT"] = "10";

    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  function trustedGet(path: string, ip = "203.0.113.42", ja4 = "t13d_chrome") {
    const { signature, timestamp } = signPath(path);
    return request(app.getHttpServer())
      .get(path)
      .set(PROXY_HEADERS.signature, signature)
      .set(PROXY_HEADERS.timestamp, timestamp)
      .set(VERCEL_HEADERS.forwardedFor, ip)
      .set(VERCEL_HEADERS.ja4Digest, ja4);
  }

  function trustedPost(
    path: string,
    body: Record<string, unknown>,
    ip = "203.0.113.42",
    ja4 = "t13d_chrome",
  ) {
    const { signature, timestamp } = signPath(path);
    return request(app.getHttpServer())
      .post(path)
      .set(PROXY_HEADERS.signature, signature)
      .set(PROXY_HEADERS.timestamp, timestamp)
      .set(VERCEL_HEADERS.forwardedFor, ip)
      .set(VERCEL_HEADERS.ja4Digest, ja4)
      .set("Content-Type", "application/json")
      .send(body);
  }

  describe("GET /demo/standard (standard profile, limit=5 for test)", () => {
    it("allows requests under the limit", async () => {
      const ip = `10.0.1.${Math.floor(Math.random() * 254) + 1}`;
      const ja4 = `ja4_std_${Date.now()}`;
      const res = await trustedGet("/demo/standard", ip, ja4);
      expect(res.status).toBe(200);
    });

    it("returns 429 when session limit is exceeded", async () => {
      const ip = `10.0.2.${Math.floor(Math.random() * 254) + 1}`;
      const ja4 = `ja4_flood_${Date.now()}`;

      let lastStatus = 200;
      for (let i = 0; i < 10; i++) {
        const res = await trustedGet("/demo/standard", ip, ja4);
        lastStatus = res.status;
        if (lastStatus === 429) {
          break;
        }
      }

      expect(lastStatus).toBe(429);
    });

    it("includes Retry-After header on 429", async () => {
      const ip = `10.0.3.${Math.floor(Math.random() * 254) + 1}`;
      const ja4 = `ja4_retry_${Date.now()}`;

      let lastRes = await trustedGet("/demo/standard", ip, ja4);
      for (let i = 0; i < 10 && lastRes.status !== 429; i++) {
        lastRes = await trustedGet("/demo/standard", ip, ja4);
      }

      expect(lastRes.status).toBe(429);
      expect(lastRes.headers["retry-after"]).toBeDefined();
      expect(Number(lastRes.headers["retry-after"])).toBeGreaterThan(0);
    });

    it("includes rate limit headers on successful responses", async () => {
      const ip = `10.0.4.${Math.floor(Math.random() * 254) + 1}`;
      const ja4 = `ja4_headers_${Date.now()}`;

      const res = await trustedGet("/demo/standard", ip, ja4);
      expect(res.status).toBe(200);
      expect(res.headers["x-ratelimit-limit"]).toBeDefined();
      expect(res.headers["x-ratelimit-remaining"]).toBeDefined();
    });
  });

  describe("POST /demo/login (strict profile, limit=3 for test)", () => {
    it("blocks after strict limit", async () => {
      const ip = `10.0.5.${Math.floor(Math.random() * 254) + 1}`;
      const ja4 = `ja4_login_${Date.now()}`;

      let lastStatus = 200;
      for (let i = 0; i < 8; i++) {
        const res = await trustedPost(
          "/demo/login",
          { email: `unique-${Date.now()}-${i}@example.com`, password: "test" },
          ip,
          ja4,
        );
        lastStatus = res.status;
        if (lastStatus === 429) {
          break;
        }
      }

      expect(lastStatus).toBe(429);
    });
  });

  describe("GET /demo/info (skip throttle)", () => {
    it("is never rate limited", async () => {
      for (let i = 0; i < 15; i++) {
        const res = await request(app.getHttpServer()).get("/demo/info");
        expect(res.status).toBe(200);
      }
    });
  });
});
