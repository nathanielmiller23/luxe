/**
 * Cross-origin policy for the Worker. The chat app and the Worker usually run on different
 * origins (e.g. `luxe.example` and `luxe-chat-worker.example.workers.dev`), so the browser's token
 * request needs CORS.
 *
 * `ALLOWED_ORIGINS` is a comma-separated list of exact origins (scheme, host, and port), e.g.
 * `https://luxe.example,http://localhost:3000`. Secure default: when it's unset or empty, no
 * cross-origin browser request is allowed.
 *
 * A request with no `Origin` header (curl, the Node smoke test, server-to-server) isn't a
 * cross-origin browser request, so CORS doesn't apply to it and it is allowed. A request whose
 * `Origin` isn't on the list is refused: preflights and token requests get 403, and so do
 * WebSocket upgrades. Browsers don't apply CORS to WebSockets, so checking `Origin` there is the
 * only way to stop another site from opening one.
 */

export function parseAllowedOrigins(raw: string | undefined): ReadonlySet<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter((s) => s.length > 0),
  );
}

export type OriginDecision = { readonly kind: "no-origin" } | { readonly kind: "allowed"; readonly origin: string } | { readonly kind: "refused"; readonly origin: string };

export function decideOrigin(request: Request, allowed: ReadonlySet<string>): OriginDecision {
  const origin = request.headers.get("Origin");
  if (origin === null) return { kind: "no-origin" };
  return allowed.has(origin) ? { kind: "allowed", origin } : { kind: "refused", origin };
}

/** Headers for an allowed cross-origin response. `Vary: Origin` keeps caches per origin. */
export function corsHeaders(origin: string): Record<string, string> {
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
}

/** The answer to a CORS preflight. `methods` is what the route accepts, e.g. "POST" or "GET, POST". */
export function preflightResponse(decision: OriginDecision, methods = "POST"): Response {
  if (decision.kind !== "allowed") return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(decision.origin),
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Max-Age": "600",
    },
  });
}

/** Returns a copy of `response` with CORS headers for an allowed origin. */
export function withCors(response: Response, decision: OriginDecision): Response {
  if (decision.kind !== "allowed") return response;
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders(decision.origin))) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
