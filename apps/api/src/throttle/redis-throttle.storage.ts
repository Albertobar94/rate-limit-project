import { Inject, Injectable, Logger } from "@nestjs/common";
import type Redis from "ioredis";
import { REDIS_CLIENT } from "../redis/redis.provider.js";
import { FallbackStorage } from "./fallback.storage.js";
import type { ThrottlerRecord } from "./throttler-record.interface.js";

const INCREMENT_LUA = `
local counterKey = KEYS[1]
local blockKey = KEYS[2]
local ttlSeconds = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockSeconds = tonumber(ARGV[3])

local blocked = redis.call("EXISTS", blockKey)
if blocked == 1 then
  local blockTtl = redis.call("TTL", blockKey)
  local hits = tonumber(redis.call("GET", counterKey) or "0")
  return {hits, blockTtl, 1, blockTtl}
end

local hits = redis.call("INCR", counterKey)
if hits == 1 then
  redis.call("EXPIRE", counterKey, ttlSeconds)
end

local timeToExpire = redis.call("TTL", counterKey)

if hits > limit then
  redis.call("SETEX", blockKey, blockSeconds, "1")
  redis.call("DEL", counterKey)
  return {hits, timeToExpire, 1, blockSeconds}
end

return {hits, timeToExpire, 0, 0}
`;

@Injectable()
export class RedisThrottleStorage {
  private readonly logger = new Logger(RedisThrottleStorage.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly fallback: FallbackStorage,
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): Promise<ThrottlerRecord> {
    const ttlSeconds = Math.ceil(ttl / 1000);
    const blockSeconds = Math.ceil(blockDuration / 1000);
    const blockKey = `${key}:blocked`;

    try {
      const result = (await this.redis.eval(
        INCREMENT_LUA,
        2,
        key,
        blockKey,
        ttlSeconds.toString(),
        limit.toString(),
        blockSeconds.toString(),
      )) as [number, number, number, number];

      return {
        totalHits: result[0] ?? 0,
        timeToExpire: result[1] ?? ttlSeconds,
        isBlocked: result[2] === 1,
        timeToBlockExpire: result[3] ?? 0,
      };
    } catch (error) {
      this.logger.warn(
        `Redis throttle error, falling back to in-memory: ${error instanceof Error ? error.message : "unknown"}`,
      );
      return this.fallback.increment(key, ttl, limit, blockDuration);
    }
  }
}
