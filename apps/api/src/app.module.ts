import { Module } from "@nestjs/common";
import { ConfigModule } from "./config/config.module.js";
import { RedisModule } from "./redis/redis.module.js";
import { RateLimitModule } from "./throttle/throttle.module.js";
import { HealthModule } from "./health/health.module.js";
import { DemoModule } from "./demo/demo.module.js";

@Module({
  imports: [
    ConfigModule,
    RedisModule,
    RateLimitModule,
    HealthModule,
    DemoModule,
  ],
})
export class AppModule {}
