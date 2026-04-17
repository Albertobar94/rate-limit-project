import "reflect-metadata";
import { createHmac } from "node:crypto";
import { NestFactory } from "@nestjs/core";
import type { INestApplication } from "@nestjs/common";
import { AppModule } from "../../src/app.module.js";

export const TEST_SECRET = "e2e-test-secret-must-be-long-enough";

export async function createTestApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: false });
  await app.init();
  return app;
}

export function signPath(path: string): { signature: string; timestamp: string } {
  const timestamp = String(Date.now());
  const signature = createHmac("sha256", TEST_SECRET)
    .update(`${timestamp}:${path}`)
    .digest("hex");
  return { signature, timestamp };
}
