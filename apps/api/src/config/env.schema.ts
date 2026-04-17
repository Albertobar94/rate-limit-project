import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().default(3001),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  REDIS_TLS_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  PROXY_SIGNING_SECRET: z.string().min(1),
  THROTTLE_STRICT_TTL: z.coerce.number().default(60_000),
  THROTTLE_STRICT_LIMIT: z.coerce.number().default(5),
  THROTTLE_STANDARD_TTL: z.coerce.number().default(60_000),
  THROTTLE_STANDARD_LIMIT: z.coerce.number().default(30),
  THROTTLE_RELAXED_TTL: z.coerce.number().default(60_000),
  THROTTLE_RELAXED_LIMIT: z.coerce.number().default(100),
});

export type Env = z.infer<typeof envSchema>;
