/**
 * Outbound proxy security helpers:
 * - Strict HTTPS host allowlist preventing unexpected upstream destinations
 * - Private/loopback/metadata IP guard
 * - Bounded in-memory cache insertion to prevent unbounded RAM growth
 */

export const ALLOWED_UPSTREAM_HOSTS = new Set<string>([
  'api.open-meteo.com',
  'flood-api.open-meteo.com',
  'api.actigator.com',
  'valhalla1.openstreetmap.de',
  'router.project-osrm.org',
  'api.openrouteservice.org',
  'api.routing.yandex.net',
  'nominatim.openstreetmap.org',
  'photon.komoot.io',
  'overpass-api.de',
  'overpass.kumi.systems',
  'overpass.private.coffee',
  'places.googleapis.com',
]);

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host === '::1' || host.endsWith('.local')) {
    return true;
  }
  // Check IPv4 literal ranges
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function isAllowedUpstreamUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrLoopbackHost(host)) return false;
    return ALLOWED_UPSTREAM_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function assertAllowedUpstreamUrl(rawUrl: string): URL {
  if (!isAllowedUpstreamUrl(rawUrl)) {
    throw new Error(`Blocked upstream URL outside allowlist: ${rawUrl}`);
  }
  return new URL(rawUrl);
}

export async function safeUpstreamFetch(
  rawUrl: string,
  init?: RequestInit
): Promise<Response> {
  const url = assertAllowedUpstreamUrl(rawUrl);
  return fetch(url.toString(), init);
}

/**
 * Inserts an entry into a JS Map while capping total size via FIFO/LRU eviction.
 */
export function setBoundedCacheEntry<K, V>(
  cache: Map<K, V>,
  key: K,
  value: V,
  maxEntries = 500
): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
