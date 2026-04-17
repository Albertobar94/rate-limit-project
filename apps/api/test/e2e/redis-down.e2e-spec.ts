import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import type Redis from "ioredis";
import { PROXY_HEADERS, VERCEL_HEADERS } from "@repo/shared-types";
import { REDIS_CLIENT } from "../../src/redis/redis.provider.js";
import { createTestApp, signPath, TEST_SECRET } from "./test-helpers.js";

describe("Redis Down E2E", () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env["PROXY_SIGNING_SECRET"] = TEST_SECRET;
    process.env["THROTTLE_STANDARD_LIMIT"] = "3";

    app = await createTestApp();
  });

  afterAll(async () => {
    // Reconnect Redis before closing so onModuleDestroy doesn't throw
    try {
      const redis = app.get<Redis>(REDIS_CLIENT);
      await redis.connect();
    } catch {
      // already connected or unable to connect — either way, proceed
    }
    await app.close();
  });

  describe("when Redis connection is interrupted", () => {
    it("falls back to in-memory storage and still rate limits (not fail-open)", async () => {
      const redis = app.get<Redis>(REDIS_CLIENT);
      redis.disconnect();

      const ip = `10.90.${Math.floor(Math.random() * 254) + 1}.1`;
      const ja4 = `fallback_${Date.now()}`;

      let lastStatus = 200;
      for (let i = 0; i < 8; i++) {
        const { signature, timestamp } = signPath("/demo/standard");
        const res = await request(app.getHttpServer())
          .get("/demo/standard")
          .set(PROXY_HEADERS.signature, signature)
          .set(PROXY_HEADERS.timestamp, timestamp)
          .set(VERCEL_HEADERS.forwardedFor, ip)
          .set(VERCEL_HEADERS.ja4Digest, ja4);
        lastStatus = res.status;
        if (lastStatus === 429) {
          break;
        }
      }

      expect(lastStatus).toBe(429);
    });

    it("does not throw 500 errors when Redis is down", async () => {
      const redis = app.get<Redis>(REDIS_CLIENT);
      redis.disconnect();

      const ip = `10.91.${Math.floor(Math.random() * 254) + 1}.1`;
      const ja4 = `no500_${Date.now()}`;
      const { signature, timestamp } = signPath("/demo/standard");

      const res = await request(app.getHttpServer())
        .get("/demo/standard")
        .set(PROXY_HEADERS.signature, signature)
        .set(PROXY_HEADERS.timestamp, timestamp)
        .set(VERCEL_HEADERS.forwardedFor, ip)
        .set(VERCEL_HEADERS.ja4Digest, ja4);

      expect([200, 429]).toContain(res.status);
    });
  });
});
