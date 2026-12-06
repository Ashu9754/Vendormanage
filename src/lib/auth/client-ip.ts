/**
 * The client address as seen by our own reverse proxy. The app is only reachable through
 * that proxy (Nginx or Caddy on the same host), which overwrites X-Real-IP with the peer
 * address and adds it as the LAST X-Forwarded-For entry. Earlier X-Forwarded-For entries come
 * from the client and can be forged, so they are never used: rate limits are keyed on this value.
 */
export function clientIp(h: Pick<Headers, "get">): string | null {
  const real = h.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const last = h.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return last ? last.slice(0, 64) : null;
}
