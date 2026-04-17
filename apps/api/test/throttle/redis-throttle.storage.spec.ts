import { describe, it, expect, beforeEach, vi } from "vitest";
import { RedisThrottleStorage } from "../../src/throttle/redis-throttle.storage.js";
import { FallbackStorage } from "../../src/throttle/fallback.storage.js";
import type Redis from "ioredis";

function createMockRedis(
  evalResult: [number, number, number, number] = [1, 60, 0, 0],
): Redis {
  return {
    eval: vi.fn().mockResolvedValue(evalResult),
  } as unknown as Redis;
}

function createMockFallback(): FallbackStorage {
  return {
    increment: vi.fn().mockReturnValue({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    }),
  } as unknown as FallbackStorage;
}

describe("RedisThrottleStorage", () => {
  let storage: RedisThrottleStorage;
  let redis: Redis;
  let fallback: FallbackStorage;

  beforeEach(() => {
    redis = createMockRedis();
    fallback = createMockFallback();
    storage = new RedisThrottleStorage(redis, fallback);
  });

  describe("increment", () => {
    it("calls Redis eval with correct Lua script parameters", async () => {
      await storage.increment("rl:ip:10.0.0.1", 60_000, 100, 60_000);

      expect(redis.eval).toHaveBeenCalledWith(
        expect.any(String),
        2,
        "rl:ip:10.0.0.1",
        "rl:ip:10.0.0.1:blocked",
        "60",
        "100",
        "60",
      );
    });

    it("returns parsed ThrottlerRecord from Redis response", async () => {
      redis = createMockRedis([5, 55, 0, 0]);
      storage = new RedisThrottleStorage(redis, fallback);

      const result = await storage.increment("key", 60_000, 100, 60_000);

      expect(result).toEqual({
        totalHits: 5,
        timeToExpire: 55,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
    });

    it("returns blocked state from Redis response", async () => {
      redis = createMockRedis([101, 45, 1, 60]);
      storage = new RedisThrottleStorage(redis, fallback);

      const result = await storage.increment("key", 60_000, 100, 60_000);

      expect(result).toEqual({
        totalHits: 101,
        timeToExpire: 45,
        isBlocked: true,
        timeToBlockExpire: 60,
      });
    });

    it("converts TTL from milliseconds to seconds", async () => {
      await storage.increment("key", 90_000, 50, 300_000);

      expect(redis.eval).toHaveBeenCalledWith(
        expect.any(String),
        2,
        "key",
        "key:blocked",
        "90",
        "50",
        "300",
      );
    });

    it("rounds TTL up when not evenly divisible", async () => {
      await storage.increment("key", 61_500, 50, 1_500);

      expect(redis.eval).toHaveBeenCalledWith(
        expect.any(String),
        2,
        "key",
        "key:blocked",
        "62",
        "50",
        "2",
      );
    });
  });

  describe("fallback on Redis error", () => {
    it("delegates to FallbackStorage when Redis throws", async () => {
      const failingRedis = {
        eval: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      } as unknown as Redis;
      storage = new RedisThrottleStorage(failingRedis, fallback);

      const result = await storage.increment("key", 60_000, 100, 60_000);

      expect(fallback.increment).toHaveBeenCalledWith("key", 60_000, 100, 60_000);
      expect(result).toEqual({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      });
    });

    it("does not throw when Redis is down", async () => {
      const failingRedis = {
        eval: vi.fn().mockRejectedValue(new Error("Connection closed")),
      } as unknown as Redis;
      storage = new RedisThrottleStorage(failingRedis, fallback);

      await expect(
        storage.increment("key", 60_000, 100, 60_000),
      ).resolves.not.toThrow();
    });
  });
});
