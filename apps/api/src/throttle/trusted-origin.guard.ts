import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
} from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { PROXY_HEADERS } from "@repo/shared-types";
import { EnvService } from "../config/env.service.js";

const MAX_TIMESTAMP_DRIFT_MS = 30_000;

export const REQUEST_TRUSTED_KEY = "isTrustedOrigin";

@Injectable()
export class TrustedOriginGuard implements CanActivate {
  private readonly logger = new Logger(TrustedOriginGuard.name);

  constructor(private readonly envService: EnvService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const signature = req.headers[PROXY_HEADERS.signature];
    const timestamp = req.headers[PROXY_HEADERS.timestamp];

    if (typeof signature !== "string" || typeof timestamp !== "string") {
      this.markUntrusted(req);
      return true;
    }

    const timestampMs = Number(timestamp);
    if (Number.isNaN(timestampMs) || Math.abs(Date.now() - timestampMs) > MAX_TIMESTAMP_DRIFT_MS) {
      this.logger.warn("Proxy signature rejected: timestamp expired or invalid");
      this.markUntrusted(req);
      return true;
    }

    const expectedSignature = this.computeSignature(timestamp, req.path);
    if (!this.constantTimeEquals(signature, expectedSignature)) {
      this.logger.warn("Proxy signature rejected: HMAC mismatch");
      this.markUntrusted(req);
      return true;
    }

    (req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY] = true;
    return true;
  }

  private computeSignature(timestamp: string, path: string): string {
    return createHmac("sha256", this.envService.proxySigningSecret)
      .update(`${timestamp}:${path}`)
      .digest("hex");
  }

  private constantTimeEquals(a: string, b: string): boolean {
    if (a.length !== b.length) {
      return false;
    }
    return timingSafeEqual(Buffer.from(a), Buffer.from(b));
  }

  private markUntrusted(req: Request): void {
    (req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY] = false;
  }
}
