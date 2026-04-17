import { describe, it, expect, beforeEach } from "vitest";
import { FingerprintService } from "../../src/throttle/fingerprint.service.js";
import type { RawFingerprint } from "../../src/throttle/fingerprint.extractor.js";

function createFingerprint(overrides: Partial<RawFingerprint> = {}): RawFingerprint {
  return {
    clientIp: "203.0.113.42",
    ja4Digest: "t13d_chrome_fp",
    ja3Digest: "abc123",
    userAgent: "Mozilla/5.0 Chrome/120",
    acceptLanguage: "en-US",
    acceptEncoding: "gzip, deflate, br",
    secChUa: '"Chromium";v="120"',
    country: "US",
    continent: "NA",
    ...overrides,
  };
}

describe("FingerprintService", () => {
  let service: FingerprintService;

  beforeEach(() => {
    service = new FingerprintService();
  });

  describe("buildIpKey", () => {
    it("returns prefixed key with client IP", () => {
      const raw = createFingerprint({ clientIp: "10.0.0.1" });
      expect(service.buildIpKey(raw)).toBe("rl:ip:10.0.0.1");
    });

    it("handles IPv6 addresses", () => {
      const raw = createFingerprint({ clientIp: "::1" });
      expect(service.buildIpKey(raw)).toBe("rl:ip:::1");
    });
  });

  describe("buildJa4Key", () => {
    it("returns prefixed key when JA4 digest is present", () => {
      const raw = createFingerprint({ ja4Digest: "t13d_chrome_fp" });
      expect(service.buildJa4Key(raw)).toBe("rl:ja4:t13d_chrome_fp");
    });

    it("returns null when JA4 digest is null", () => {
      const raw = createFingerprint({ ja4Digest: null });
      expect(service.buildJa4Key(raw)).toBeNull();
    });
  });

  describe("buildSessionKey", () => {
    it("combines IP and JA4 with profile name", () => {
      const raw = createFingerprint({
        clientIp: "10.0.0.1",
        ja4Digest: "t13d_chrome_fp",
      });
      expect(service.buildSessionKey(raw, "standard")).toBe(
        "rl:session:standard:10.0.0.1:t13d_chrome_fp",
      );
    });

    it("falls back to JA3 when JA4 is null", () => {
      const raw = createFingerprint({
        clientIp: "10.0.0.1",
        ja4Digest: null,
        ja3Digest: "ja3_fallback",
      });
      expect(service.buildSessionKey(raw, "strict")).toBe(
        "rl:session:strict:10.0.0.1:ja3_fallback",
      );
    });

    it("uses 'no-tls' when both JA4 and JA3 are null", () => {
      const raw = createFingerprint({
        clientIp: "10.0.0.1",
        ja4Digest: null,
        ja3Digest: null,
      });
      expect(service.buildSessionKey(raw, "relaxed")).toBe(
        "rl:session:relaxed:10.0.0.1:no-tls",
      );
    });
  });

  describe("buildAccountKey", () => {
    it("normalizes email to lowercase and trims whitespace", () => {
      expect(service.buildAccountKey("  User@Example.COM  ")).toBe(
        "rl:account:user@example.com",
      );
    });

    it("handles already normalized email", () => {
      expect(service.buildAccountKey("user@example.com")).toBe(
        "rl:account:user@example.com",
      );
    });
  });

  describe("buildUserKey", () => {
    it("returns prefixed key with user ID", () => {
      expect(service.buildUserKey("usr_abc123")).toBe("rl:user:usr_abc123");
    });
  });

  describe("buildRequestFingerprint", () => {
    it("returns a 16-char hex hash", () => {
      const raw = createFingerprint();
      const fp = service.buildRequestFingerprint(raw);
      expect(fp).toHaveLength(16);
      expect(fp).toMatch(/^[0-9a-f]{16}$/);
    });

    it("produces different hashes for different user agents", () => {
      const raw1 = createFingerprint({ userAgent: "Chrome/120" });
      const raw2 = createFingerprint({ userAgent: "Firefox/120" });
      expect(service.buildRequestFingerprint(raw1)).not.toBe(
        service.buildRequestFingerprint(raw2),
      );
    });

    it("handles null header values without throwing", () => {
      const raw = createFingerprint({
        userAgent: null,
        acceptLanguage: null,
        acceptEncoding: null,
        secChUa: null,
      });
      const fp = service.buildRequestFingerprint(raw);
      expect(fp).toHaveLength(16);
    });
  });
});
