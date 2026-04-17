import { type NextRequest, NextResponse } from "next/server";
import { SECURITY_HEADERS_TO_FORWARD } from "@repo/shared-types";
import { signRequest } from "@/lib/proxy-signer";

const API_BASE_URL = process.env["API_BASE_URL"] ?? "http://localhost:3001";

async function forwardRequest(
  request: NextRequest,
  method: string,
): Promise<NextResponse> {
  const { pathname, search } = new URL(request.url);
  const backendPath = pathname.replace(/^\/api/, "");
  const backendUrl = `${API_BASE_URL}${backendPath}${search}`;

  const forwardedHeaders = new Headers();

  for (const header of SECURITY_HEADERS_TO_FORWARD) {
    const value = request.headers.get(header);
    if (value !== null) {
      forwardedHeaders.set(header, value);
    }
  }

  const browserHeaders = ["user-agent", "accept-language", "accept-encoding", "sec-ch-ua"];
  for (const header of browserHeaders) {
    const value = request.headers.get(header);
    if (value !== null) {
      forwardedHeaders.set(header, value);
    }
  }

  const contentType = request.headers.get("content-type");
  if (contentType !== null) {
    forwardedHeaders.set("content-type", contentType);
  }

  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    forwardedHeaders.set("authorization", authorization);
  }

  const hmacHeaders = signRequest(backendPath);
  for (const [key, value] of Object.entries(hmacHeaders)) {
    forwardedHeaders.set(key, value);
  }

  const hasBody = method !== "GET" && method !== "HEAD";

  const backendResponse = await fetch(backendUrl, {
    method,
    headers: forwardedHeaders,
    body: hasBody ? request.body : null,
    duplex: hasBody ? "half" : undefined,
  } as RequestInit);

  const responseHeaders = new Headers();
  const headersToPreserve = [
    "content-type",
    "retry-after",
    "x-ratelimit-limit",
    "x-ratelimit-remaining",
    "x-ratelimit-reset",
  ];
  for (const header of headersToPreserve) {
    const value = backendResponse.headers.get(header);
    if (value !== null) {
      responseHeaders.set(header, value);
    }
  }

  return new NextResponse(backendResponse.body, {
    status: backendResponse.status,
    headers: responseHeaders,
  });
}

export function GET(request: NextRequest): Promise<NextResponse> {
  return forwardRequest(request, "GET");
}

export function POST(request: NextRequest): Promise<NextResponse> {
  return forwardRequest(request, "POST");
}

export function PUT(request: NextRequest): Promise<NextResponse> {
  return forwardRequest(request, "PUT");
}

export function PATCH(request: NextRequest): Promise<NextResponse> {
  return forwardRequest(request, "PATCH");
}

export function DELETE(request: NextRequest): Promise<NextResponse> {
  return forwardRequest(request, "DELETE");
}
