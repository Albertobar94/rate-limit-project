import { Injectable } from "@nestjs/common";
import { type Env, envSchema } from "./env.schema.js";

@Injectable()
export class EnvService {
  private readonly env: Env;

  constructor() {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      const formatted = parsed.error.flatten().fieldErrors;
      throw new Error(
        `Invalid environment variables:\n${JSON.stringify(formatted, null, 2)}`,
      );
    }
    this.env = parsed.data;
  }

  get nodeEnv(): string {
    return this.env.NODE_ENV;
  }

  get port(): number {
    return this.env.PORT;
  }

  get redisUrl(): string {
    return this.env.REDIS_URL;
  }

  get redisTlsEnabled(): boolean {
    return this.env.REDIS_TLS_ENABLED;
  }

  get proxySigningSecret(): string {
    return this.env.PROXY_SIGNING_SECRET;
  }

  get throttleStrictTtl(): number {
    return this.env.THROTTLE_STRICT_TTL;
  }

  get throttleStrictLimit(): number {
    return this.env.THROTTLE_STRICT_LIMIT;
  }

  get throttleStandardTtl(): number {
    return this.env.THROTTLE_STANDARD_TTL;
  }

  get throttleStandardLimit(): number {
    return this.env.THROTTLE_STANDARD_LIMIT;
  }

  get throttleRelaxedTtl(): number {
    return this.env.THROTTLE_RELAXED_TTL;
  }

  get throttleRelaxedLimit(): number {
    return this.env.THROTTLE_RELAXED_LIMIT;
  }
}
