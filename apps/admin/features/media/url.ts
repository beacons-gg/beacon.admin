/**
 * Where a server serves media `hash`: its public `GET /media/:hash` route. The hash is
 * URL-encoded, so a value from a feed or a typed body can't reach another path.
 */
export function mediaUrl(origin: string, hash: string): string {
  return `${origin}/media/${encodeURIComponent(hash)}`;
}
