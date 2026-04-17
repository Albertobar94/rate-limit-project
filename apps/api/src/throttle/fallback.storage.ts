import {
  Injectable,
  Logger,
  type OnModuleDestroy,
} from "@nestjs/common";
import type { ThrottlerRecord } from "./throttler-record.interface.js";

interface FallbackEntry {
  readonly totalHits: number;
  readonly expiresAt: number;
  readonly blockedUntil: number | null;
  lastAccessedAt: number;
}

const MAX_ENTRIES = 10_000;
const CLEANUP_INTERVAL_MS = 60_000;

@Injectable()
export class FallbackStorage implements OnModuleDestroy {
  private readonly logger = new Logger(FallbackStorage.name);
  private readonly store = new Map<string, FallbackEntry>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private fallbackActive = false;

  constructor() {
    this.cleanupTimer = setInterval(() => {
      this.evictExpired();
    }, CLEANUP_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer !== null) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): ThrottlerRecord {
    if (!this.fallbackActive) {
      this.fallbackActive = true;
      this.logger.warn({
        event: "rate-limit.fallback-active",
        message: "Redis unavailable — in-memory fallback activated",
      });
    }

    const now = Date.now();
    const existing = this.store.get(key);

    if (existing !== undefined && existing.blockedUntil !== null && existing.blockedUntil > now) {
      const timeToBlockExpire = Math.ceil((existing.blockedUntil - now) / 1000);
      existing.lastAccessedAt = now;
      return {
        totalHits: existing.totalHits,
        timeToExpire: timeToBlockExpire,
        isBlocked: true,
        timeToBlockExpire,
      };
    }

    if (existing === undefined || existing.expiresAt <= now) {
      this.enforceCapacity();
      const entry: FallbackEntry = {
        totalHits: 1,
        expiresAt: now + ttl,
        blockedUntil: null,
        lastAccessedAt: now,
      };
      this.store.set(key, entry);
      return {
        totalHits: 1,
        timeToExpire: Math.ceil(ttl / 1000),
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }

    const totalHits = existing.totalHits + 1;
    const timeToExpire = Math.ceil((existing.expiresAt - now) / 1000);

    if (totalHits > limit) {
      const blockedUntil = now + blockDuration;
      this.store.set(key, {
        totalHits,
        expiresAt: blockedUntil,
        blockedUntil,
        lastAccessedAt: now,
      });
      const blockExpire = Math.ceil(blockDuration / 1000);
      return {
        totalHits,
        timeToExpire,
        isBlocked: true,
        timeToBlockExpire: blockExpire,
      };
    }

    this.store.set(key, {
      ...existing,
      totalHits,
      lastAccessedAt: now,
    });

    return {
      totalHits,
      timeToExpire,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }

  markRecovered(): void {
    if (this.fallbackActive) {
      this.fallbackActive = false;
      this.logger.log({
        event: "rate-limit.fallback-deactivated",
        message: "Redis recovered — fallback deactivated",
      });
      this.store.clear();
    }
  }

  private enforceCapacity(): void {
    if (this.store.size < MAX_ENTRIES) {
      return;
    }

    let oldestKey: string | null = null;
    let oldestAccess = Infinity;

    for (const [key, entry] of this.store) {
      if (entry.lastAccessedAt < oldestAccess) {
        oldestAccess = entry.lastAccessedAt;
        oldestKey = key;
      }
    }

    if (oldestKey !== null) {
      this.store.delete(oldestKey);
    }
  }

  private evictExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.store) {
      if (entry.expiresAt <= now && (entry.blockedUntil === null || entry.blockedUntil <= now)) {
        this.store.delete(key);
      }
    }
  }
}
