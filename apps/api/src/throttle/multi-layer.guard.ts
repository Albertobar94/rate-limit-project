import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { FingerprintExtractor, type RawFingerprint } from "./fingerprint.extractor.js";
import { FingerprintService } from "./fingerprint.service.js";
import { RedisThrottleStorage } from "./redis-throttle.storage.js";
import {
  THROTTLE_PROFILES,
  PER_IP_LIMIT,
  PER_IP_TTL,
  PER_JA4_LIMIT,
  PER_JA4_TTL,
  PER_ACCOUNT_LIMIT,
  PER_ACCOUNT_TTL,
  PER_USER_LIMIT,
  PER_USER_TTL,
  type ThrottleProfileName,
} from "./throttle-profiles.constant.js";
import { REQUEST_TRUSTED_KEY } from "./trusted-origin.guard.js";
import { EnvService } from "../config/env.service.js";

export const THROTTLE_PROFILE_KEY = "throttle:profile";
export const THROTTLE_ACCOUNT_FIELD_KEY = "throttle:accountField";
export const SKIP_THROTTLE_KEY = "throttle:skip";

export function ThrottleProfile(profile: ThrottleProfileName): MethodDecorator & ClassDecorator {
  return SetMetadata(THROTTLE_PROFILE_KEY, profile);
}

export function ThrottleAccountField(field: string): MethodDecorator {
  return SetMetadata(THROTTLE_ACCOUNT_FIELD_KEY, field);
}

export function SkipMultiLayerThrottle(): MethodDecorator & ClassDecorator {
  return SetMetadata(SKIP_THROTTLE_KEY, true);
}

interface LayerCheck {
  readonly key: string;
  readonly ttl: number;
  readonly limit: number;
  readonly blockDuration: number;
}

@Injectable()
export class MultiLayerGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly extractor: FingerprintExtractor,
    private readonly fingerprint: FingerprintService,
    private readonly storage: RedisThrottleStorage,
    private readonly envService: EnvService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const shouldSkip = this.reflector.getAllAndOverride<boolean | undefined>(
      SKIP_THROTTLE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (shouldSkip === true) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const isTrusted = (req as unknown as Record<string, unknown>)[REQUEST_TRUSTED_KEY] === true;

    const raw = isTrusted
      ? this.extractor.extractTrusted(req)
      : this.extractor.extractUntrusted(req);

    const profile = this.resolveProfile(context);
    const { ttl, limit, blockDuration } = this.getProfileConfig(profile);

    const layers: LayerCheck[] = this.buildLayers(
      raw,
      profile,
      ttl,
      limit,
      blockDuration,
      context,
      req,
    );

    const results = await Promise.all(
      layers.map((layer) =>
        this.storage.increment(layer.key, layer.ttl, layer.limit, layer.blockDuration),
      ),
    );

    let tightestRemaining = Infinity;
    let tightestLimit = 0;

    for (let i = 0; i < results.length; i++) {
      const result = results[i]!;
      const layer = layers[i]!;

      if (result.isBlocked) {
        const retryAfter = result.timeToBlockExpire;
        const res = context.switchToHttp().getResponse<{
          setHeader(name: string, value: string): void;
        }>();
        res.setHeader("Retry-After", String(retryAfter));
        res.setHeader("X-RateLimit-Limit", String(layer.limit));
        res.setHeader("X-RateLimit-Remaining", "0");
        res.setHeader(
          "X-RateLimit-Reset",
          String(Math.ceil(Date.now() / 1000) + retryAfter),
        );

        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: "Rate limit exceeded. Please slow down.",
            retryAfter,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const remaining = layer.limit - result.totalHits;
      if (remaining < tightestRemaining) {
        tightestRemaining = remaining;
        tightestLimit = layer.limit;
      }
    }

    const res = context.switchToHttp().getResponse<{
      setHeader(name: string, value: string): void;
    }>();
    res.setHeader("X-RateLimit-Limit", String(tightestLimit));
    res.setHeader(
      "X-RateLimit-Remaining",
      String(Math.max(0, tightestRemaining)),
    );

    return true;
  }

  private buildLayers(
    raw: RawFingerprint,
    profile: ThrottleProfileName,
    sessionTtl: number,
    sessionLimit: number,
    sessionBlockDuration: number,
    context: ExecutionContext,
    req: Request,
  ): LayerCheck[] {
    const layers: LayerCheck[] = [
      {
        key: this.fingerprint.buildIpKey(raw),
        ttl: PER_IP_TTL,
        limit: PER_IP_LIMIT,
        blockDuration: 60_000,
      },
      {
        key: this.fingerprint.buildSessionKey(raw, profile),
        ttl: sessionTtl,
        limit: sessionLimit,
        blockDuration: sessionBlockDuration,
      },
    ];

    const ja4Key = this.fingerprint.buildJa4Key(raw);
    if (ja4Key !== null) {
      layers.push({
        key: ja4Key,
        ttl: PER_JA4_TTL,
        limit: PER_JA4_LIMIT,
        blockDuration: 60_000,
      });
    }

    const accountField = this.reflector.get<string | undefined>(
      THROTTLE_ACCOUNT_FIELD_KEY,
      context.getHandler(),
    );
    if (accountField !== undefined) {
      const body = req.body as Record<string, unknown> | undefined;
      const target = body?.[accountField];
      if (typeof target === "string" && target.length > 0) {
        layers.push({
          key: this.fingerprint.buildAccountKey(target),
          ttl: PER_ACCOUNT_TTL,
          limit: PER_ACCOUNT_LIMIT,
          blockDuration: 300_000,
        });
      }
    }

    const user = (req as unknown as Record<string, unknown>)["user"] as
      | { id?: string }
      | undefined;
    if (user?.id !== undefined) {
      layers.push({
        key: this.fingerprint.buildUserKey(user.id),
        ttl: PER_USER_TTL,
        limit: PER_USER_LIMIT,
        blockDuration: 60_000,
      });
    }

    return layers;
  }

  private resolveProfile(context: ExecutionContext): ThrottleProfileName {
    const profile = this.reflector.getAllAndOverride<ThrottleProfileName | undefined>(
      THROTTLE_PROFILE_KEY,
      [context.getHandler(), context.getClass()],
    );
    return profile ?? THROTTLE_PROFILES.standard;
  }

  private getProfileConfig(profile: ThrottleProfileName): {
    ttl: number;
    limit: number;
    blockDuration: number;
  } {
    switch (profile) {
      case THROTTLE_PROFILES.strict:
        return {
          ttl: this.envService.throttleStrictTtl,
          limit: this.envService.throttleStrictLimit,
          blockDuration: 300_000,
        };
      case THROTTLE_PROFILES.relaxed:
        return {
          ttl: this.envService.throttleRelaxedTtl,
          limit: this.envService.throttleRelaxedLimit,
          blockDuration: 60_000,
        };
      default:
        return {
          ttl: this.envService.throttleStandardTtl,
          limit: this.envService.throttleStandardLimit,
          blockDuration: 60_000,
        };
    }
  }
}
