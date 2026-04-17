import { Controller, Get, HttpCode, HttpStatus } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { RedisHealthService } from "../redis/redis.health.js";
import { SkipMultiLayerThrottle } from "../throttle/multi-layer.guard.js";

@SkipThrottle()
@SkipMultiLayerThrottle()
@Controller()
export class HealthController {
  constructor(private readonly redisHealth: RedisHealthService) {}

  @Get("health")
  @HttpCode(HttpStatus.OK)
  health(): { status: string } {
    return { status: "ok" };
  }

  @Get("ready")
  async ready(): Promise<{ status: string; redis: string }> {
    const redisOk = await this.redisHealth.isHealthy();
    if (!redisOk) {
      return { status: "degraded", redis: "disconnected" };
    }
    return { status: "ready", redis: "connected" };
  }
}
