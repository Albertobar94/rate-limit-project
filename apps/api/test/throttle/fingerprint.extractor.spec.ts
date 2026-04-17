import { describe, it, expect, beforeEach } from "vitest";
import { FingerprintExtractor } from "../../src/throttle/fingerprint.extractor.js";
import { VERCEL_HEADERS } from "@repo/shared-types";
import type { Request } from "express";

function createMockRequest(
  headers: Record<string, string> = {},
  socketIp = "127.0.0.1",
): Request {
  return {
    headers,
    socket: { remoteAddress: socketIp },
  } as unknown as Request;
}

describe("FingerprintExtractor", () => {
  let extractor: FingerprintExtractor;

  beforeEach(() => {
    extractor = new FingerprintExtractor();
  });

  describe("extractTrusted", () => {
    it("extracts IP from x-forwarded-for header", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.forwardedFor]: "203.0.113.42",
      });
      const result = extractor.extractTrusted(req);
      expect(result.clientIp).toBe("203.0.113.42");
    });

    it("falls back to x-real-ip when x-forwarded-for is missing", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.realIp]: "198.51.100.5",
      });
      const result = extractor.extractTrusted(req);
      expect(result.clientIp).toBe("198.51.100.5");
    });

    it("falls back to socket remoteAddress when no proxy headers present", () => {
      const req = createMockRequest({}, "10.0.0.99");
      const result = extractor.extractTrusted(req);
      expect(result.clientIp).toBe("10.0.0.99");
    });

    it("extracts JA4 and JA3 digests", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.forwardedFor]: "10.0.0.1",
        [VERCEL_HEADERS.ja4Digest]: "t13d_chrome",
        [VERCEL_HEADERS.ja3Digest]: "ja3_hash",
      });
      const result = extractor.extractTrusted(req);
      expect(result.ja4Digest).toBe("t13d_chrome");
      expect(result.ja3Digest).toBe("ja3_hash");
    });

    it("returns null for missing optional headers", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.forwardedFor]: "10.0.0.1",
      });
      const result = extractor.extractTrusted(req);
      expect(result.ja4Digest).toBeNull();
      expect(result.ja3Digest).toBeNull();
      expect(result.country).toBeNull();
      expect(result.continent).toBeNull();
    });

    it("extracts browser headers", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.forwardedFor]: "10.0.0.1",
        "user-agent": "Mozilla/5.0",
        "accept-language": "en-US",
        "accept-encoding": "gzip",
        "sec-ch-ua": '"Chromium"',
      });
      const result = extractor.extractTrusted(req);
      expect(result.userAgent).toBe("Mozilla/5.0");
      expect(result.acceptLanguage).toBe("en-US");
      expect(result.acceptEncoding).toBe("gzip");
      expect(result.secChUa).toBe('"Chromium"');
    });

    it("extracts geo headers", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.forwardedFor]: "10.0.0.1",
        [VERCEL_HEADERS.ipCountry]: "US",
        [VERCEL_HEADERS.ipContinent]: "NA",
      });
      const result = extractor.extractTrusted(req);
      expect(result.country).toBe("US");
      expect(result.continent).toBe("NA");
    });

    it("treats empty string headers as null", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.forwardedFor]: "10.0.0.1",
        [VERCEL_HEADERS.ja4Digest]: "",
      });
      const result = extractor.extractTrusted(req);
      expect(result.ja4Digest).toBeNull();
    });
  });

  describe("extractUntrusted", () => {
    it("uses socket remoteAddress as IP, ignoring forwarded headers", () => {
      const req = createMockRequest(
        { [VERCEL_HEADERS.forwardedFor]: "SPOOFED_IP" },
        "192.168.1.100",
      );
      const result = extractor.extractUntrusted(req);
      expect(result.clientIp).toBe("192.168.1.100");
    });

    it("sets JA4, JA3, country, and continent to null", () => {
      const req = createMockRequest({
        [VERCEL_HEADERS.ja4Digest]: "should_be_ignored",
        [VERCEL_HEADERS.ja3Digest]: "should_be_ignored",
        [VERCEL_HEADERS.ipCountry]: "XX",
        [VERCEL_HEADERS.ipContinent]: "XX",
      });
      const result = extractor.extractUntrusted(req);
      expect(result.ja4Digest).toBeNull();
      expect(result.ja3Digest).toBeNull();
      expect(result.country).toBeNull();
      expect(result.continent).toBeNull();
    });

    it("still extracts browser headers (they are not security-sensitive)", () => {
      const req = createMockRequest({
        "user-agent": "Mozilla/5.0",
        "accept-language": "en-US",
      });
      const result = extractor.extractUntrusted(req);
      expect(result.userAgent).toBe("Mozilla/5.0");
      expect(result.acceptLanguage).toBe("en-US");
    });

    it("uses 'unknown' when socket remoteAddress is undefined", () => {
      const req = {
        headers: {},
        socket: { remoteAddress: undefined },
      } as unknown as Request;
      const result = extractor.extractUntrusted(req);
      expect(result.clientIp).toBe("unknown");
    });
  });
});
