import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { FallbackStorage } from "../../src/throttle/fallback.storage.js";

describe("FallbackStorage", () => {
  let storage: FallbackStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = new FallbackStorage();
  });

  afterEach(() => {
    storage.onModuleDestroy();
    vi.useRealTimers();
  });

  describe("increment", () => {
    it("returns totalHits=1 on first request", () => {
      const result = storage.increment("key1", 60_000, 10, 60_000);
      expect(result.totalHits).toBe(1);
      expect(result.isBlocked).toBe(false);
      expect(result.timeToBlockExpire).toBe(0);
    });

    it("increments hits on subsequent requests", () => {
      storage.increment("key1", 60_000, 10, 60_000);
      const result = storage.increment("key1", 60_000, 10, 60_000);
      expect(result.totalHits).toBe(2);
      expect(result.isBlocked).toBe(false);
    });

    it("blocks when hits exceed limit", () => {
      for (let i = 0; i < 10; i++) {
        storage.increment("key1", 60_000, 10, 60_000);
      }
      const result = storage.increment("key1", 60_000, 10, 60_000);
      expect(result.totalHits).toBe(11);
      expect(result.isBlocked).toBe(true);
      expect(result.timeToBlockExpire).toBe(60);
    });

    it("remains blocked during block duration", () => {
      for (let i = 0; i < 11; i++) {
        storage.increment("key1", 60_000, 10, 60_000);
      }

      vi.advanceTimersByTime(30_000);

      const result = storage.increment("key1", 60_000, 10, 60_000);
      expect(result.isBlocked).toBe(true);
      expect(result.timeToBlockExpire).toBe(30);
    });

    it("resets after block duration expires", () => {
      for (let i = 0; i < 11; i++) {
        storage.increment("key1", 60_000, 10, 60_000);
      }

      vi.advanceTimersByTime(61_000);

      const result = storage.increment("key1", 60_000, 10, 60_000);
      expect(result.totalHits).toBe(1);
      expect(result.isBlocked).toBe(false);
    });

    it("resets counter after TTL window expires", () => {
      storage.increment("key1", 60_000, 100, 60_000);
      storage.increment("key1", 60_000, 100, 60_000);

      vi.advanceTimersByTime(61_000);

      const result = storage.increment("key1", 60_000, 100, 60_000);
      expect(result.totalHits).toBe(1);
    });
  });

  describe("LRU eviction", () => {
    it("evicts oldest entry when at capacity", () => {
      for (let i = 0; i < 10_000; i++) {
        storage.increment(`key-${i}`, 60_000, 100, 60_000);
        vi.advanceTimersByTime(1);
      }

      // Advance time so key-0's re-access has a newer timestamp
      vi.advanceTimersByTime(100);
      storage.increment("key-0", 60_000, 100, 60_000);

      // Adding one more should evict key-1 (the least recently accessed)
      vi.advanceTimersByTime(1);
      storage.increment("new-key", 60_000, 100, 60_000);

      // key-1 was evicted, so it starts fresh
      const result = storage.increment("key-1", 60_000, 100, 60_000);
      expect(result.totalHits).toBe(1);

      // key-0 was accessed recently, so it should have 3 hits
      const result0 = storage.increment("key-0", 60_000, 100, 60_000);
      expect(result0.totalHits).toBe(3);
    });
  });

  describe("markRecovered", () => {
    it("clears all stored entries", () => {
      storage.increment("key1", 60_000, 10, 60_000);
      storage.increment("key2", 60_000, 10, 60_000);

      storage.markRecovered();

      const result = storage.increment("key1", 60_000, 10, 60_000);
      expect(result.totalHits).toBe(1);
    });

    it("does nothing when not in fallback mode", () => {
      // markRecovered without any prior increment (fallbackActive = false)
      expect(() => storage.markRecovered()).not.toThrow();
    });
  });

  describe("evictExpired", () => {
    it("removes expired entries during periodic cleanup", () => {
      storage.increment("short-lived", 5_000, 100, 60_000);

      // Advance past TTL + cleanup interval
      vi.advanceTimersByTime(65_000);

      // Entry was cleaned up — starts fresh
      const result = storage.increment("short-lived", 5_000, 100, 60_000);
      expect(result.totalHits).toBe(1);
    });
  });

  describe("onModuleDestroy", () => {
    it("clears cleanup timer without throwing", () => {
      expect(() => storage.onModuleDestroy()).not.toThrow();
    });

    it("is safe to call twice", () => {
      storage.onModuleDestroy();
      expect(() => storage.onModuleDestroy()).not.toThrow();
    });
  });
});
