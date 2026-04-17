import { createHmac } from "node:crypto";
import { PROXY_HEADERS } from "@repo/shared-types";

function getSecret(): string {
  const value = process.env["PROXY_SIGNING_SECRET"];
  if (!value) {
    throw new Error("PROXY_SIGNING_SECRET environment variable is required");
  }
  return value;
}

const secret = getSecret();

export function signRequest(path: string): Record<string, string> {
  const timestamp = String(Date.now());
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}:${path}`)
    .digest("hex");

  return {
    [PROXY_HEADERS.signature]: signature,
    [PROXY_HEADERS.timestamp]: timestamp,
  };
}
