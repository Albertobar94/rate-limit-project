import { describe, it, expect, beforeEach, vi } from "vitest";
import { HttpException, HttpStatus } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { MultiLayerGuard, THROTTLE_PROFILE_KEY, THROTTLE_ACCOUNT_FIELD_KEY, SKIP_THROTTLE_KEY } from "../../src/throttle/multi-layer.guard.js";
import { FingerprintExtractor } from "../../src/throttle/fingerprint.extractor.js";
import type { RawFingerprint } from "../../src/throttle/fingerprint.extractor.js";
import { FingerprintService } from "../../src/throttle/fingerprint.service.js";
import { RedisThrottleStorage } from "../../src/throttle/redis-throttle.storage.js";
import { REQUEST_TRUSTED_KEY } from "../../src/throttle/trusted-origin.guard.js";
import type { EnvService } from "../../src/config/env.service.js";
import type { ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import type { ThrottlerRecord } from "../../src/throttle/throttler-record.interface.js";

const DEFAULT_RAW: RawFingerprint = {
  clientIp: "203.0.113.42",
  ja4Digest: "t13d_chrome",
  ja3Digest: null,
  userAgent: "Mozilla/5.0",
  acceptLanguage: "en-US",
  acceptEncoding: "gzip",
  secChUa: null,
  country: "US",
  continent: "NA",
};

function ok(hits = 1, _limit = 100): ThrottlerRecord {
  return {
    totalHits: hits,
    timeToExpire: 60,
    isBlocked: false,
    timeToBlockExpire: 0,
  };
}

function blocked(): ThrottlerRecord {
  return {
    totalHits: 101,
    timeToExpire: 60,
    isBlocked: true,
    timeToBlockExpire: 42,
  };
}

function createMockEnvService(): EnvService {
  return {
    proxySigningSecret: "test-secret",
    throttleStrictTtl: 60_000,
    throttleStrictLimit: 5,
    throttleStandardTtl: 60_000,
    throttleStandardLimit: 30,
    throttleRelaxedTtl: 60_000,
    throttleRelaxedLimit: 100,
  } as EnvService;
}

function createMockContext(overrides: {
  body?: Record<string, unknown>;
  user?: { id: string };
  isTrusted?: boolean;
  headers?: Record<string, string>;
}): { context: ExecutionContext; req: Request; responseHeaders: Map<string, string> } {
  const responseHeaders = new Map<string, string>();

  const req = {
    headers: overrides.headers ?? {},
    body: overrides.body,
    path: "/demo/standard",
    socket: { remoteAddress: "127.0.0.1" },
    [REQUEST_TRUSTED_KEY]: overrides.isTrusted ?? true,
    user: overrides.user,
  } as unknown as Request;

  const handler = vi.fn();
  const classRef = vi.fn();

  const context = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({
        setHeader: (name: string, value: string) => {
          responseHeaders.set(name, value);
        },
      }),
    }),
    getHandler: () => handler,
    getClass: () => classRef,
  } as unknown as ExecutionContext;

  return { context, req, responseHeaders };
}

describe("MultiLayerGuard", () => {
  let guard: MultiLayerGuard;
  let reflector: Reflector;
  let extractor: FingerprintExtractor;
  let fingerprint: FingerprintService;
  let storage: RedisThrottleStorage;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(undefined),
      get: vi.fn().mockReturnValue(undefined),
    } as unknown as Reflector;

    extractor = {
      extractTrusted: vi.fn().mockReturnValue(DEFAULT_RAW),
      extractUntrusted: vi.fn().mockReturnValue({
        ...DEFAULT_RAW,
        clientIp: "127.0.0.1",
        ja4Digest: null,
        ja3Digest: null,
      }),
    } as unknown as FingerprintExtractor;

    fingerprint = new FingerprintService();

    storage = {
      increment: vi.fn().mockResolvedValue(ok()),
    } as unknown as RedisThrottleStorage;

    guard = new MultiLayerGuard(
      reflector,
      extractor,
      fingerprint,
      storage,
      createMockEnvService(),
    );
  });

  describe("when skip decorator is set", () => {
    it("skips throttling entirely", async () => {
      vi.mocked(reflector.getAllAndOverride).mockImplementation(
        (key: string) => key === SKIP_THROTTLE_KEY ? true : undefined,
      );

      const { context } = createMockContext({});
      const result = await guard.canActivate(context);

      expect(result).toBe(true);
      expect(storage.increment).not.toHaveBeenCalled();
    });
  });

  describe("when all layers pass", () => {
    it("allows the request", async () => {
      const { context } = createMockContext({ isTrusted: true });
      const result = await guard.canActivate(context);

      expect(result).toBe(true);
    });

    it("sets X-RateLimit headers from tightest budget", async () => {
      const { context, responseHeaders } = createMockContext({ isTrusted: true });
      await guard.canActivate(context);

      expect(responseHeaders.has("X-RateLimit-Limit")).toBe(true);
      expect(responseHeaders.has("X-RateLimit-Remaining")).toBe(true);
    });

    it("calls storage.increment for IP, session, and JA4 layers", async () => {
      const { context } = createMockContext({ isTrusted: true });
      await guard.canActivate(context);

      // Per-IP + Per-Session + Per-JA4 = 3 layers
      expect(storage.increment).toHaveBeenCalledTimes(3);

      const calls = vi.mocked(storage.increment).mock.calls;
      const keys = calls.map((c) => c[0]);
      expect(keys).toContain("rl:ip:203.0.113.42");
      expect(keys).toContain("rl:ja4:t13d_chrome");
      expect(keys.some((k) => k.startsWith("rl:session:"))).toBe(true);
    });
  });

  describe("when any layer is blocked", () => {
    it("throws 429 HttpException", async () => {
      // One of the layers returns blocked
      vi.mocked(storage.increment)
        .mockResolvedValueOnce(ok())
        .mockResolvedValueOnce(blocked())
        .mockResolvedValueOnce(ok());

      const { context } = createMockContext({ isTrusted: true });

      try {
        await guard.canActivate(context);
        expect.fail("Expected HttpException to be thrown");
      } catch (error) {
        expect(error).toBeInstanceOf(HttpException);
        expect((error as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      }
    });

    it("sets Retry-After header on 429 response", async () => {
      vi.mocked(storage.increment).mockResolvedValue(blocked());

      const { context, responseHeaders } = createMockContext({ isTrusted: true });

      try {
        await guard.canActivate(context);
      } catch {
        // expected
      }

      expect(responseHeaders.get("Retry-After")).toBe("42");
      expect(responseHeaders.get("X-RateLimit-Remaining")).toBe("0");
    });
  });

  describe("when request is untrusted", () => {
    it("uses extractUntrusted instead of extractTrusted", async () => {
      const { context } = createMockContext({ isTrusted: false });
      await guard.canActivate(context);

      expect(extractor.extractUntrusted).toHaveBeenCalled();
      expect(extractor.extractTrusted).not.toHaveBeenCalled();
    });

    it("skips JA4 layer when JA4 is null", async () => {
      const { context } = createMockContext({ isTrusted: false });
      await guard.canActivate(context);

      // Only IP + Session (no JA4 for untrusted)
      expect(storage.increment).toHaveBeenCalledTimes(2);
      const keys = vi.mocked(storage.increment).mock.calls.map((c) => c[0]);
      expect(keys.every((k) => !k.startsWith("rl:ja4:"))).toBe(true);
    });
  });

  describe("per-account layer", () => {
    it("adds account layer when decorator is set and body field exists", async () => {
      vi.mocked(reflector.get).mockImplementation(
        (key: string) => key === THROTTLE_ACCOUNT_FIELD_KEY ? "email" : undefined,
      );

      const { context } = createMockContext({
        isTrusted: true,
        body: { email: "user@example.com" },
      });

      await guard.canActivate(context);

      const keys = vi.mocked(storage.increment).mock.calls.map((c) => c[0]);
      expect(keys).toContain("rl:account:user@example.com");
    });

    it("skips account layer when body field is missing", async () => {
      vi.mocked(reflector.get).mockImplementation(
        (key: string) => key === THROTTLE_ACCOUNT_FIELD_KEY ? "email" : undefined,
      );

      const { context } = createMockContext({
        isTrusted: true,
        body: { username: "user" },
      });

      await guard.canActivate(context);

      const keys = vi.mocked(storage.increment).mock.calls.map((c) => c[0]);
      expect(keys.every((k) => !k.startsWith("rl:account:"))).toBe(true);
    });

    it("skips account layer when decorator is not set", async () => {
      const { context } = createMockContext({
        isTrusted: true,
        body: { email: "user@example.com" },
      });

      await guard.canActivate(context);

      const keys = vi.mocked(storage.increment).mock.calls.map((c) => c[0]);
      expect(keys.every((k) => !k.startsWith("rl:account:"))).toBe(true);
    });
  });

  describe("per-user layer", () => {
    it("adds user layer when req.user.id exists", async () => {
      const { context } = createMockContext({
        isTrusted: true,
        user: { id: "usr_123" },
      });

      await guard.canActivate(context);

      const keys = vi.mocked(storage.increment).mock.calls.map((c) => c[0]);
      expect(keys).toContain("rl:user:usr_123");
    });

    it("skips user layer when no user on request", async () => {
      const { context } = createMockContext({ isTrusted: true });

      await guard.canActivate(context);

      const keys = vi.mocked(storage.increment).mock.calls.map((c) => c[0]);
      expect(keys.every((k) => !k.startsWith("rl:user:"))).toBe(true);
    });
  });

  describe("throttle profiles", () => {
    it("uses standard profile by default", async () => {
      const { context } = createMockContext({ isTrusted: true });
      await guard.canActivate(context);

      // Session layer should use standard TTL (60000) and limit (30)
      const sessionCall = vi.mocked(storage.increment).mock.calls.find(
        (c) => (c[0] as string).startsWith("rl:session:"),
      );
      expect(sessionCall).toBeDefined();
      expect(sessionCall![1]).toBe(60_000);
      expect(sessionCall![2]).toBe(30);
    });

    it("uses strict profile when decorator specifies it", async () => {
      vi.mocked(reflector.getAllAndOverride).mockImplementation(
        (key: string) => key === THROTTLE_PROFILE_KEY ? "strict" : undefined,
      );

      const { context } = createMockContext({ isTrusted: true });
      await guard.canActivate(context);

      const sessionCall = vi.mocked(storage.increment).mock.calls.find(
        (c) => (c[0] as string).startsWith("rl:session:"),
      );
      expect(sessionCall).toBeDefined();
      expect(sessionCall![2]).toBe(5);
    });
  });
});
