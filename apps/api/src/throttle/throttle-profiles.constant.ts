export const THROTTLE_PROFILES = {
  strict: "strict",
  standard: "standard",
  relaxed: "relaxed",
} as const;

export type ThrottleProfileName =
  (typeof THROTTLE_PROFILES)[keyof typeof THROTTLE_PROFILES];

export const PER_IP_LIMIT = 100;
export const PER_IP_TTL = 60_000;

export const PER_JA4_LIMIT = 200;
export const PER_JA4_TTL = 60_000;

export const PER_ACCOUNT_LIMIT = 10;
export const PER_ACCOUNT_TTL = 60_000;

export const PER_USER_LIMIT = 60;
export const PER_USER_TTL = 60_000;
