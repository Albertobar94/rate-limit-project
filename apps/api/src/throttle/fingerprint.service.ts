import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { RawFingerprint } from "./fingerprint.extractor.js";

@Injectable()
export class FingerprintService {
  buildIpKey(raw: RawFingerprint): string {
    return `rl:ip:${raw.clientIp}`;
  }

  buildJa4Key(raw: RawFingerprint): string | null {
    if (raw.ja4Digest === null) {
      return null;
    }
    return `rl:ja4:${raw.ja4Digest}`;
  }

  buildSessionKey(raw: RawFingerprint, profileName: string): string {
    const tlsSignal = raw.ja4Digest ?? raw.ja3Digest ?? "no-tls";
    return `rl:session:${profileName}:${raw.clientIp}:${tlsSignal}`;
  }

  buildAccountKey(target: string): string {
    const normalized = target.trim().toLowerCase();
    return `rl:account:${normalized}`;
  }

  buildUserKey(userId: string): string {
    return `rl:user:${userId}`;
  }

  buildRequestFingerprint(raw: RawFingerprint): string {
    const payload = [
      raw.userAgent ?? "",
      raw.acceptLanguage ?? "",
      raw.acceptEncoding ?? "",
      raw.secChUa ?? "",
    ].join("|");

    return createHash("sha256").update(payload).digest("hex").slice(0, 16);
  }
}
