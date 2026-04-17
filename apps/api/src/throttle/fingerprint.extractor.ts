import { Injectable } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { VERCEL_HEADERS } from "@repo/shared-types";

const rawFingerprintSchema = z.object({
  clientIp: z.string().min(1),
  ja4Digest: z.string().nullable(),
  ja3Digest: z.string().nullable(),
  userAgent: z.string().nullable(),
  acceptLanguage: z.string().nullable(),
  acceptEncoding: z.string().nullable(),
  secChUa: z.string().nullable(),
  country: z.string().nullable(),
  continent: z.string().nullable(),
});

export type RawFingerprint = z.infer<typeof rawFingerprintSchema>;

@Injectable()
export class FingerprintExtractor {
  extractTrusted(req: Request): RawFingerprint {
    return rawFingerprintSchema.parse({
      clientIp:
        this.getHeader(req, VERCEL_HEADERS.forwardedFor) ??
        this.getHeader(req, VERCEL_HEADERS.realIp) ??
        req.socket.remoteAddress ??
        "unknown",
      ja4Digest: this.getHeader(req, VERCEL_HEADERS.ja4Digest),
      ja3Digest: this.getHeader(req, VERCEL_HEADERS.ja3Digest),
      userAgent: this.getHeader(req, "user-agent"),
      acceptLanguage: this.getHeader(req, "accept-language"),
      acceptEncoding: this.getHeader(req, "accept-encoding"),
      secChUa: this.getHeader(req, "sec-ch-ua"),
      country: this.getHeader(req, VERCEL_HEADERS.ipCountry),
      continent: this.getHeader(req, VERCEL_HEADERS.ipContinent),
    });
  }

  extractUntrusted(req: Request): RawFingerprint {
    return rawFingerprintSchema.parse({
      clientIp: req.socket.remoteAddress ?? "unknown",
      ja4Digest: null,
      ja3Digest: null,
      userAgent: this.getHeader(req, "user-agent"),
      acceptLanguage: this.getHeader(req, "accept-language"),
      acceptEncoding: this.getHeader(req, "accept-encoding"),
      secChUa: this.getHeader(req, "sec-ch-ua"),
      country: null,
      continent: null,
    });
  }

  private getHeader(req: Request, name: string): string | null {
    const value = req.headers[name];
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
    return null;
  }
}
