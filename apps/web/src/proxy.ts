import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function proxy(_request: NextRequest): NextResponse {
  // Lightweight pre-route checks only.
  // Header forwarding is handled by the route handler (BFF proxy),
  // not here — Vercel headers are readable directly in route handlers.
  return NextResponse.next();
}

export const config = {
  matcher: [
    // Skip static files and Next.js internals
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
