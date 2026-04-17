import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { FingerprintExtractor } from "./fingerprint.extractor.js";
import { FingerprintService } from "./fingerprint.service.js";
import { RedisThrottleStorage } from "./redis-throttle.storage.js";
import { FallbackStorage } from "./fallback.storage.js";
import { TrustedOriginGuard } from "./trusted-origin.guard.js";
import { MultiLayerGuard } from "./multi-layer.guard.js";
import { EnvService } from "../config/env.service.js";

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [EnvService],
      useFactory: (envService: EnvService) => ({
        throttlers: [
          {
            name: "strict",
            ttl: envService.throttleStrictTtl,
            limit: envService.throttleStrictLimit,
          },
          {
            name: "standard",
            ttl: envService.throttleStandardTtl,
            limit: envService.throttleStandardLimit,
          },
          {
            name: "relaxed",
            ttl: envService.throttleRelaxedTtl,
            limit: envService.throttleRelaxedLimit,
          },
        ],
      }),
    }),
  ],
  providers: [
    FingerprintExtractor,
    FingerprintService,
    FallbackStorage,
    RedisThrottleStorage,
    TrustedOriginGuard,
    MultiLayerGuard,
    {
      provide: APP_GUARD,
      useExisting: TrustedOriginGuard,
    },
    {
      provide: APP_GUARD,
      useExisting: MultiLayerGuard,
    },
  ],
  exports: [RedisThrottleStorage, FingerprintExtractor, FingerprintService],
})
export class RateLimitModule {}
