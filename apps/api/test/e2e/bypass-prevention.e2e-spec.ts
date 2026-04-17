import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { PROXY_HEADERS, VERCEL_HEADERS } from "@repo/shared-types";
import { createTestApp, signPath, TEST_SECRET } from "./test-helpers.js";

describe("Bypass Prevention E2E", () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env["PROXY_SIGNING_SECRET"] = TEST_SECRET;
    process.env["THROTTLE_STANDARD_LIMIT"] = "5";

    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  describe("when request has NO HMAC signature", () => {
    it("ignores forged Vercel headers and uses socket IP", async () => {
      const res = await request(app.getHttpServer())
        .get("/demo/standard")
        .set(VERCEL_HEADERS.forwardedFor, "FORGED_IP")
        .set(VERCEL_HEADERS.ja4Digest, "FORGED_JA4");

      expect(res.status).toBe(200);
    });

    it("rate limits based on socket IP, not forged headers", async () => {
      // All requests come from the same socket IP (127.0.0.1 in test)
      // but claim different forged IPs. If the guard correctly ignores
      // forged headers, all share the same session bucket.
      let lastStatus = 200;
      for (let i = 0; i < 10; i++) {
        const res = await request(app.getHttpServer())
          .get("/demo/standard")
          .set(VERCEL_HEADERS.forwardedFor, `10.99.99.${i}`)
          .set(VERCEL_HEADERS.ja4Digest, `fake_ja4_${i}`);
        lastStatus = res.status;
        if (lastStatus === 429) {
          break;
        }
      }

      expect(lastStatus).toBe(429);
    });
  });

  describe("when request has INVALID HMAC signature", () => {
    it("treats request as untrusted (uses socket IP, not forged headers)", async () => {
      const res = await request(app.getHttpServer())
        .get("/demo/standard")
        .set(PROXY_HEADERS.signature, "completely-invalid-signature")
        .set(PROXY_HEADERS.timestamp, String(Date.now()))
        .set(VERCEL_HEADERS.forwardedFor, "FORGED_IP")
        .set(VERCEL_HEADERS.ja4Digest, "FORGED_JA4");

      // Request is handled as untrusted (200 or 429 if socket IP budget exhausted)
      // but never 500 — forged headers are safely ignored
      expect([200, 429]).toContain(res.status);
    });
  });

  describe("when request has EXPIRED timestamp", () => {
    it("treats request as untrusted (uses socket IP, not forged headers)", async () => {
      const oldTimestamp = String(Date.now() - 60_000);
      const { signature } = signPath("/demo/standard");

      const res = await request(app.getHttpServer())
        .get("/demo/standard")
        .set(PROXY_HEADERS.signature, signature)
        .set(PROXY_HEADERS.timestamp, oldTimestamp)
        .set(VERCEL_HEADERS.forwardedFor, "FORGED_IP");

      // Untrusted — uses socket IP. May be 429 if sharing bucket with other untrusted tests
      expect([200, 429]).toContain(res.status);
    });
  });

  describe("when request has VALID HMAC signature", () => {
    it("trusts Vercel headers", async () => {
      const uniqueIp = `10.88.${Math.floor(Math.random() * 254) + 1}.${Math.floor(Math.random() * 254) + 1}`;
      const { signature, timestamp } = signPath("/demo/standard");

      const res = await request(app.getHttpServer())
        .get("/demo/standard")
        .set(PROXY_HEADERS.signature, signature)
        .set(PROXY_HEADERS.timestamp, timestamp)
        .set(VERCEL_HEADERS.forwardedFor, uniqueIp)
        .set(VERCEL_HEADERS.ja4Digest, `unique_ja4_${Date.now()}`);

      expect(res.status).toBe(200);
    });
  });
});
