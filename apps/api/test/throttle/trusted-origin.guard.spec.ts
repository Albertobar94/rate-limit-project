import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { TrustedOriginGuard, REQUEST_TRUSTED_KEY } from "../../src/throttle/trusted-origin.guard.js";
import { PROXY_HEADERS } from "@repo/shared-types";
import type { ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import type { EnvService } from "../../src/config/env.service.js";

const TEST_SECRET = "test-hmac-secret-32chars-minimum!";

function createMockEnvService(): EnvService {
  return {
    proxySigningSecret: TEST_SECRET,
  } as EnvService;
}

function signRequest(path: string, timestamp: string): string {
  return createHmac("sha256", TEST_SECRET)
    .update(`${timestamp}:${path}`)
    .digest("hex");
}

function createMockContext(
  headers: Record<string, string>,
  path = "/demo/standard",
): { context: ExecutionContext; req: Request } {
  const req = {
    headers,
    path,
  } as unknown as Request;

  const context = {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;

  return { context, req };
}

describe("TrustedOriginGuard", () => {
  let guard: TrustedOriginGuard;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
    guard = new TrustedOriginGuard(createMockEnvService());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("when signature and timestamp are valid", () => {
    it("marks request as trusted", () => {
      const timestamp = String(Date.now());
      const signature = signRequest("/demo/standard", timestamp);

      const { context, req } = createMockContext({
        [PROXY_HEADERS.signature]: signature,
        [PROXY_HEADERS.timestamp]: timestamp,
      });

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(true);
    });
  });

  describe("when signature is missing", () => {
    it("marks request as untrusted and allows through", () => {
      const { context, req } = createMockContext({});

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(false);
    });
  });

  describe("when timestamp is missing", () => {
    it("marks request as untrusted", () => {
      const { context, req } = createMockContext({
        [PROXY_HEADERS.signature]: "some-signature",
      });

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(false);
    });
  });

  describe("when timestamp is expired (>30s drift)", () => {
    it("marks request as untrusted", () => {
      const oldTimestamp = String(Date.now() - 31_000);
      const signature = signRequest("/demo/standard", oldTimestamp);

      const { context, req } = createMockContext({
        [PROXY_HEADERS.signature]: signature,
        [PROXY_HEADERS.timestamp]: oldTimestamp,
      });

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(false);
    });
  });

  describe("when timestamp is from the future (>30s drift)", () => {
    it("marks request as untrusted", () => {
      const futureTimestamp = String(Date.now() + 31_000);
      const signature = signRequest("/demo/standard", futureTimestamp);

      const { context, req } = createMockContext({
        [PROXY_HEADERS.signature]: signature,
        [PROXY_HEADERS.timestamp]: futureTimestamp,
      });

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(false);
    });
  });

  describe("when timestamp is within 30s drift", () => {
    it("accepts a 29-second-old timestamp", () => {
      const recentTimestamp = String(Date.now() - 29_000);
      const signature = signRequest("/demo/standard", recentTimestamp);

      const { context, req } = createMockContext({
        [PROXY_HEADERS.signature]: signature,
        [PROXY_HEADERS.timestamp]: recentTimestamp,
      });

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(true);
    });
  });

  describe("when HMAC does not match", () => {
    it("marks request as untrusted", () => {
      const timestamp = String(Date.now());

      const { context, req } = createMockContext({
        [PROXY_HEADERS.signature]: "deadbeef".repeat(8),
        [PROXY_HEADERS.timestamp]: timestamp,
      });

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(false);
    });
  });

  describe("when signature was computed for a different path", () => {
    it("marks request as untrusted", () => {
      const timestamp = String(Date.now());
      const signature = signRequest("/demo/other", timestamp);

      const { context, req } = createMockContext(
        {
          [PROXY_HEADERS.signature]: signature,
          [PROXY_HEADERS.timestamp]: timestamp,
        },
        "/demo/standard",
      );

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(false);
    });
  });

  describe("when timestamp is not a number", () => {
    it("marks request as untrusted", () => {
      const { context, req } = createMockContext({
        [PROXY_HEADERS.signature]: "some-signature",
        [PROXY_HEADERS.timestamp]: "not-a-number",
      });

      const result = guard.canActivate(context);

      expect(result).toBe(true);
      expect((req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY]).toBe(false);
    });
  });
});
