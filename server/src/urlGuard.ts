import dns from 'node:dns/promises';
import net from 'node:net';

/** Escape hatch for fully self-hosted installs that must reach LAN services. */
function allowPrivateNetwork(): boolean {
  return process.env.ALLOW_PRIVATE_NETWORK === 'true';
}

function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('::ffff:')) return isPrivateAddress(lower.slice('::ffff:'.length));
  return false;
}

/** Throws when a URL would reach loopback, private, link-local or metadata hosts. */
export async function assertSafeUrl(rawUrl: string): Promise<void> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http(s) URLs are allowed');
  }
  if (allowPrivateNetwork()) return;

  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`Blocked outbound request to internal host "${host}"`);
  }

  if (net.isIP(host)) {
    if (isPrivateAddress(host)) {
      throw new Error(`Blocked outbound request to private address ${host}`);
    }
    return;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve outbound host "${host}"`);
  }
  const unsafe = records.find((record) => isPrivateAddress(record.address));
  if (unsafe) {
    throw new Error(`Blocked outbound request to private address ${unsafe.address} (${host})`);
  }
}

/**
 * Fetches a user-supplied URL, re-validating every redirect hop so a public
 * URL cannot bounce into the internal network.
 */
export async function safeFetch(
  input: string,
  init: RequestInit = {},
  maxRedirects = 3
): Promise<Response> {
  let current = input;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertSafeUrl(current);
    const res = await fetch(current, { ...init, redirect: 'manual' });
    if (res.status < 300 || res.status >= 400) return res;
    const location = res.headers.get('location');
    if (!location) return res;
    current = new URL(location, current).toString();
  }
  throw new Error('Too many redirects');
}
