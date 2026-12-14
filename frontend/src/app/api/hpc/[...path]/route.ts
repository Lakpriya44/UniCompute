import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE } from "@/lib/auth";

/**
 * Same-origin relay from the browser to the NestJS API.
 *
 * The access token lives in an httpOnly cookie, so browser code cannot read it.
 * This route attaches it server-side. Only the endpoints the job screens need are
 * forwarded; everything else returns 404.
 */
const ALLOWED: Array<{ method: "GET" | "POST"; pattern: RegExp }> = [
  { method: "GET", pattern: /^jobs$/ },
  { method: "POST", pattern: /^jobs$/ },
  { method: "GET", pattern: /^jobs\/[\w-]+$/ },
  { method: "GET", pattern: /^jobs\/[\w-]+\/results$/ },
  { method: "POST", pattern: /^jobs\/[\w-]+\/cancel$/ },
  { method: "GET", pattern: /^resources\/availability$/ },
  { method: "GET", pattern: /^wallet$/ },
  { method: "POST", pattern: /^wallet\/demo-topup$/ },
  { method: "GET", pattern: /^users\/me$/ },
];

const json = (status: number, message: string) => NextResponse.json({ statusCode: status, message }, { status, headers: { "Cache-Control": "no-store" } });

async function relay(request: NextRequest, params: Promise<{ path: string[] }>, method: "GET" | "POST") {
  const path = (await params).path.join("/");
  if (!ALLOWED.some(rule => rule.method === method && rule.pattern.test(path))) return json(404, "Not found.");

  // JSON-only POSTs: an HTML form on another site cannot send this content type, which blocks CSRF.
  if (method === "POST" && !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return json(415, "Requests must be sent as JSON.");
  }

  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  if (!token) return json(401, "Your session has ended. Please sign in again.");

  const base = (process.env.BACKEND_API_URL || "http://localhost:4000/api/v1").replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${base}/${path}`, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${token}`, ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
      body: method === "POST" ? (await request.text()) || "{}" : undefined,
    });
  } catch {
    return json(503, "The UniCompute API is unavailable. Check that the backend is running.");
  }

  const body = await response.text();
  return new NextResponse(body || null, {
    status: response.status,
    headers: { "Content-Type": response.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" },
  });
}

export function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return relay(request, params, "GET");
}

export function POST(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return relay(request, params, "POST");
}
