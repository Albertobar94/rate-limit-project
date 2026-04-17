import { Global, Module, type OnModuleDestroy, Inject } from "@nestjs/common";
import type Redis from "ioredis";
import { REDIS_CLIENT, redisProvider } from "./redis.provider.js";
import { RedisHealthService } from "./redis.health.js";

@Global()
@Module({
  providers: [redisProvider, RedisHealthService],
  exports: [REDIS_CLIENT, RedisHealthService],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      // Redis already disconnected — safe to ignore
    }
  }
}
