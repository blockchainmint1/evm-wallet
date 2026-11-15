// No script-src yet: Start hydration and platform scripts require a coordinated
// per-request nonce. These directives do not pretend to prevent script injection.
export function applySecurityHeaders(response: Response, request: Request): Response {
  if (!response.headers.get("content-type")?.includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cache-Control", "no-store");
  headers.set("Content-Security-Policy", "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self' https://lovable.dev https://*.lovable.dev https://*.lovable.app");
  headers.set("Permissions-Policy", "camera=(self), hid=(self), bluetooth=(self), microphone=(), geolocation=()");
  if (new URL(request.url).protocol === "https:") headers.set("Strict-Transport-Security", "max-age=31536000");
  return new Response(response.body, {status:response.status,statusText:response.statusText,headers});
}