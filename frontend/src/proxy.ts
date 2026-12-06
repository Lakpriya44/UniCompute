import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "./lib/auth";
import { AuthApiError, readUser } from "./lib/auth-api";

export async function proxy(request: NextRequest) {
  // Each auth action validates its own credentials/cookies. In particular, logout
  // must be able to clear local cookies even when the backend is unreachable.
  if (request.method === "POST" && request.headers.has("next-action")) return NextResponse.next();
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  const retry = () => {
    const url = new URL(request.cookies.has(REFRESH_COOKIE) ? "/session" : "/login", request.url);
    if (url.pathname === "/session") url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  };
  if (!token) return retry();
  try {
    const user = await readUser(token);
    if (request.nextUrl.pathname.startsWith("/admin") && user.role !== "ADMIN") return NextResponse.redirect(new URL("/dashboard", request.url));
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 401) return retry();
    const url = new URL("/session", request.url);
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
}

export const config = { matcher: ["/dashboard/:path*", "/admin/:path*", "/jobs/:path*", "/resources/:path*", "/credits/:path*", "/analytics/:path*", "/notifications/:path*", "/profile/:path*", "/files/:path*", "/docs/:path*", "/support/:path*"] };
