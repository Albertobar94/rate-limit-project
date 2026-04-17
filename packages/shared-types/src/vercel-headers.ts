export const VERCEL_HEADERS = {
  forwardedFor: "x-forwarded-for",
  realIp: "x-real-ip",
  ja4Digest: "x-vercel-ja4-digest",
  ja3Digest: "x-vercel-ja3-digest",
  ipCountry: "x-vercel-ip-country",
  ipCountryRegion: "x-vercel-ip-country-region",
  ipCity: "x-vercel-ip-city",
  ipContinent: "x-vercel-ip-continent",
  ipLatitude: "x-vercel-ip-latitude",
  ipLongitude: "x-vercel-ip-longitude",
  ipTimezone: "x-vercel-ip-timezone",
  vercelId: "x-vercel-id",
} as const;

export const PROXY_HEADERS = {
  signature: "x-proxy-signature",
  timestamp: "x-proxy-timestamp",
} as const;

export const SECURITY_HEADERS_TO_FORWARD = [
  VERCEL_HEADERS.forwardedFor,
  VERCEL_HEADERS.realIp,
  VERCEL_HEADERS.ja4Digest,
  VERCEL_HEADERS.ja3Digest,
  VERCEL_HEADERS.ipCountry,
  VERCEL_HEADERS.ipCountryRegion,
  VERCEL_HEADERS.ipCity,
  VERCEL_HEADERS.ipContinent,
  VERCEL_HEADERS.ipLatitude,
  VERCEL_HEADERS.ipLongitude,
  VERCEL_HEADERS.ipTimezone,
  VERCEL_HEADERS.vercelId,
] as const;
