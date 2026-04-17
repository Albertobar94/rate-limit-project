import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Logger } from "@nestjs/common";
import { AppModule } from "./app.module.js";
import { envSchema } from "./config/env.schema.js";

async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");

  const envResult = envSchema.safeParse(process.env);
  if (!envResult.success) {
    logger.error("Invalid environment variables — refusing to start");
    logger.error(JSON.stringify(envResult.error.flatten().fieldErrors, null, 2));
    process.exit(1);
  }

  const app = await NestFactory.create(AppModule);
  app.enableCors({
    origin: envResult.data.NODE_ENV === "production"
      ? false
      : ["http://localhost:3000"],
    credentials: true,
  });

  const port = envResult.data.PORT;
  await app.listen(port);
  logger.log(`API running on http://localhost:${String(port)}`);
}

void bootstrap();
