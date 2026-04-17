import { type Provider, Logger } from "@nestjs/common";
import Redis from "ioredis";
import { EnvService } from "../config/env.service.js";

export const REDIS_CLIENT = Symbol("REDIS_CLIENT");

export const redisProvider: Provider = {
  provide: REDIS_CLIENT,
  useFactory: (envService: EnvService): Redis => {
    const logger = new Logger("RedisProvider");
    const redis = new Redis(envService.redisUrl, {
      tls: envService.redisTlsEnabled ? {} : undefined,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 3,
      retryStrategy(times: number): number | null {
        if (times > 5) {
          logger.error("Redis connection lost — max retries exceeded");
          return null;
        }
        return Math.min(times * 200, 5_000);
      },
    });

    redis.on("connect", () => {
      logger.log("Redis connected");
    });

    redis.on("error", (error: Error) => {
      logger.error(`Redis error: ${error.message}`);
    });

    return redis;
  },
  inject: [EnvService],
};
