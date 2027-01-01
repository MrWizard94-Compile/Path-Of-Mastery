import dns from 'node:dns/promises';
import net from 'node:net';
import type express from 'express';
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from 'undici';

export const RESOURCE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidResourceId(id: string): boolean {
  return typeof id === 'string' && RESOURCE_ID_REGEX.test(id);
}

/**
 * Scrubs API keys, Bearer tokens, OAuth secrets, and credential query params from logs and error strings.
 */
export function redactSecrets(input: unknown): string {
  const raw = input instanceof Error ? input.message : String(input ?? '');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{10,})\b/g, '[REDACTED_KEY]')
    .replace(/(api[_-]?key|access[_-]?token|client[_-]?secret|authorization|x-api-key)\s*[:=]\s*["']?[^\s"',;}{]+["']?/gi, '$1=[REDACTED]')
    .slice(0, 600);
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    val = (val * 256) + n;
  }
  return val >>> 0;
}

function isBlockedIpv4(ip: string, allowLoopback: boolean): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  const inCidr = (baseIp: string, prefixLen: number): boolean => {
    const base = ipv4ToInt(baseIp)!;
    const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
    return (n & mask) === (base & mask);
  };

  if (inCidr('127.0.0.0', 8)) return !allowLoopback;
  return (
    inCidr('0.0.0.0', 8) ||
    inCidr('10.0.0.0', 8) ||
    inCidr('100.64.0.0', 10) || // CGNAT
    inCidr('169.254.0.0', 16) || // Link-local / Cloud Metadata
    inCidr('172.16.0.0', 12) || // RFC1918
    inCidr('192.0.0.0', 24) ||
    inCidr('192.0.2.0', 24) ||
    inCidr('192.168.0.0', 16) || // RFC1918
    inCidr('198.18.0.0', 15) ||
    inCidr('224.0.0.0', 4) || // Multicast
    inCidr('240.0.0.0', 4) // Reserved
  );
}

function extractIpv4FromMappedIpv6(ip: string): string | null {
  const lower = ip.toLowerCase();
  // Dotted IPv4-mapped IPv6: ::ffff:169.254.169.254
  const dotted = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return dotted[1];

  // Hex IPv4-mapped IPv6: ::ffff:a9fe:a9fe or 0:0:0:0:0:ffff:a9fe:a9fe
  const hex = lower.match(/^(?:::ffff:|(?:0{1,4}:){5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

export function isBlockedIp(rawIp: string, allowLoopback = false): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 4) {
    return isBlockedIpv4(ip, allowLoopback);
  }
  if (version === 6) {
    const mappedV4 = extractIpv4FromMappedIpv6(ip);
    if (mappedV4) {
      return isBlockedIpv4(mappedV4, allowLoopback);
    }
    if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') return !allowLoopback;
    if (
      ip === '::' ||
      ip === '0:0:0:0:0:0:0:0' ||
      ip.startsWith('fc') ||
      ip.startsWith('fd') || // ULA including fd00:ec2::254
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb') || // fe80::/10 link-local
      ip.startsWith('ff') // multicast
    ) {
      return true;
    }
    return false;
  }
  return true;
}

/**
 * Rejects alternate IP encodings (hex 0x..., octal 0177..., integer-only 2130706433) before URL parsing.
 */
function hasSuspiciousRawHostEncoding(rawUrl: string): boolean {
  const m = rawUrl.trim().match(/^https?:\/\/([^/?#]+)/i);
  if (!m) return true;
  const authority = m[1];
  if (authority.includes('@')) return true; // Reject userinfo
  const hostOnly = authority.startsWith('[')
    ? authority.slice(1, authority.indexOf(']'))
    : authority.split(':')[0];
  if (!hostOnly) return true;
  // Pure integer decimal IP (e.g., 2130706433) or hex IP (0x7f000001)
  if (/^\d+$/.test(hostOnly) || /^0x[0-9a-f]+$/i.test(hostOnly)) return true;
  // Octal / hex dotted segments (e.g., 0177.0.0.1 or 0x7f.0.0.1)
  const parts = hostOnly.split('.');
  if (parts.length >= 2 && parts.every((p) => /^(?:0x[0-9a-f]+|\d+)$/i.test(p))) {
    if (parts.some((p) => /^0x/i.test(p) || (p.length > 1 && p.startsWith('0')))) {
      return true;
    }
  }
  return false;
}

export function isLocalAiLoopbackAllowed(): boolean {
  if (process.env['ALLOW_LOCAL_AI_LOOPBACK'] === 'true') return true;
  if (process.env['ALLOW_LOCAL_AI_LOOPBACK'] === 'false') return false;
  // Default false in production; explicit opt-in required
  return false;
}

/**
 * Synchronous static validation of an AI provider base URL (blocks metadata, private CIDRs,
 * alternate IP encodings, userinfo, and unpermitted loopback).
 */
export function validateSafeExternalUrl(
  rawUrl: string | undefined,
  options: { allowLoopback?: boolean } = {},
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (hasSuspiciousRawHostEncoding(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const allowLoopback = Boolean(options.allowLoopback);

    if (
      !host ||
      host === 'metadata' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.internal') ||
      host.endsWith('.local') ||
      host === '0.0.0.0'
    ) {
      return null;
    }

    if (host === 'localhost' || host.endsWith('.localhost')) {
      if (!allowLoopback) return null;
      return parsed.toString().replace(/\/+$/, '');
    }

    if (net.isIP(host) !== 0) {
      if (isBlockedIp(host, allowLoopback)) return null;
    }

    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export interface PinnedFetchTarget {
  url: string;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
  dispatcher: Agent;
}

/**
 * Guardrail #2: Post-DNS CIDR verification + pinned undici Agent lookup callback so fetch
 * CANNOT perform a second unvalidated DNS lookup (eliminating DNS-rebinding TOCTOU).
 */
export async function resolveAndPinExternalUrl(
  rawUrl: string,
  options: { allowLoopback?: boolean } = {},
): Promise<PinnedFetchTarget> {
  const safeUrl = validateSafeExternalUrl(rawUrl, options);
  if (!safeUrl) {
    throw new Error('Blocked or invalid external endpoint URL.');
  }

  const parsed = new URL(safeUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowLoopback = Boolean(options.allowLoopback);

  let resolved: { address: string; family: number }[];
  if (net.isIP(host) !== 0) {
    resolved = [{ address: host, family: net.isIP(host) }];
  } else {
    resolved = await dns.lookup(host, { all: true, verbatim: true });
  }

  if (!resolved || resolved.length === 0) {
    throw new Error('DNS resolution returned no addresses for external endpoint.');
  }

  // Every resolved address must pass CIDR verification
  for (const entry of resolved) {
    if (isBlockedIp(entry.address, allowLoopback)) {
      throw new Error('External endpoint resolved to a blocked private or link-local IP address.');
    }
  }

  const primary = resolved[0];
  const pinnedFamily: 4 | 6 = primary.family === 6 ? 6 : 4;
  const pinnedAddress = primary.address;

  const dispatcher = new Agent({
    connect: {
      lookup: (_hostname, opts, callback) => {
        if (opts && typeof opts === 'object' && 'all' in opts && opts.all) {
          callback(null, [{ address: pinnedAddress, family: pinnedFamily }]);
        } else {
          callback(null, pinnedAddress, pinnedFamily);
        }
      },
    },
  });

  return {
    url: safeUrl,
    pinnedAddress,
    pinnedFamily,
    dispatcher,
  };
}

/**
 * Performs an SSRF-hardened, DNS-pinned fetch with `redirect: 'error'` and automatic Agent cleanup.
 */
export async function safePinnedFetch(
  rawUrl: string,
  init: Omit<UndiciRequestInit, 'dispatcher' | 'redirect'>,
  options: { allowLoopback?: boolean } = {},
) {
  const target = await resolveAndPinExternalUrl(rawUrl, options);
  try {
    return await undiciFetch(target.url, {
      ...init,
      redirect: 'error',
      dispatcher: target.dispatcher,
    });
  } finally {
    await target.dispatcher.close().catch(() => undefined);
  }
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  maxEntries?: number;
}

/**
 * Bounded-memory sliding-window per-IP rate limiter middleware (evicts expired & oldest keys).
 */
export function createBoundedRateLimiter(opts: RateLimiterOptions): express.RequestHandler {
  const maxEntries = opts.maxEntries ?? 2000;
  const buckets = new Map<string, number[]>();

  return (req, res, next) => {
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const key = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);

    // Opportunistic sweep when map grows
    if (buckets.size >= maxEntries) {
      for (const [k, times] of buckets.entries()) {
        const fresh = times.filter((t) => t > cutoff);
        if (fresh.length === 0) buckets.delete(k);
        else buckets.set(k, fresh);
      }
      while (buckets.size >= maxEntries) {
        const oldest = buckets.keys().next().value;
        if (!oldest) break;
        buckets.delete(oldest);
      }
    }

    const existing = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (existing.length >= opts.maxRequests) {
      const oldestTs = existing[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldestTs + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec}s before trying again.`,
      });
      return;
    }

    existing.push(now);
    buckets.set(key, existing);
    next();
  };
}

export const AI_MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
export const GGG_MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface StreamableResponse {
  headers: { get(name: string): string | null };
  body?: ReadableStream<Uint8Array> | null;
  arrayBuffer?: () => Promise<ArrayBuffer>;
}

/**
 * Reads an upstream HTTP response as UTF-8 text while enforcing a strict streaming byte cap
 * (checks Content-Length fast-fail AND cancels the stream immediately if chunks exceed maxBytes).
 */
export async function readResponseTextWithLimit(
  resp: StreamableResponse,
  maxBytes: number,
): Promise<string> {
  const contentLengthHeader = resp.headers?.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      try {
        await resp.body?.cancel();
      } catch {
        // ignore cancel errors
      }
      throw new Error(`Upstream response exceeded maximum allowed size (${maxBytes} bytes).`);
    }
  }

  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Upstream response exceeded maximum allowed size (${maxBytes} bytes).`);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder('utf-8').decode(merged);
  }

  if (typeof resp.arrayBuffer === 'function') {
    const buf = await resp.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new Error(`Upstream response exceeded maximum allowed size (${maxBytes} bytes).`);
    }
    return new TextDecoder('utf-8').decode(buf);
  }

  throw new Error('Upstream response body is unreadable.');
}

export async function readResponseJsonWithLimit<T = unknown>(
  resp: StreamableResponse,
  maxBytes: number,
): Promise<T> {
  const text = await readResponseTextWithLimit(resp, maxBytes);
  return JSON.parse(text) as T;
}

interface ParsedRateRule {
  hits: number;
  periodSec: number;
  penaltySec: number;
}

function parseGggRateTriplets(headerValue: string | null): ParsedRateRule[] {
  if (!headerValue) return [];
  const rules: ParsedRateRule[] = [];
  for (const part of headerValue.split(',')) {
    const segs = part.trim().split(':');
    if (segs.length < 3) continue;
    const hits = Number.parseInt(segs[0], 10);
    const periodSec = Number.parseInt(segs[1], 10);
    const penaltySec = Number.parseInt(segs[2], 10);
    if (Number.isFinite(hits) && Number.isFinite(periodSec) && Number.isFinite(penaltySec)) {
      rules.push({ hits, periodSec, penaltySec });
    }
  }
  return rules;
}

function parseRetryAfterSeconds(headerValue: string | null, nowMs: number): number {
  if (!headerValue) return 0;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Math.max(0, Number.parseInt(trimmed, 10));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs) && dateMs > nowMs) {
    return Math.ceil((dateMs - nowMs) / 1000);
  }
  return 0;
}

/**
 * Tracks official Path of Exile API X-Rate-Limit-* headers (Account & IP rules/states + Retry-After)
 * so Path Of Mastery respects GGG dynamic rate windows and avoids automated IP/client bans.
 */
export class GggRateLimitTracker {
  private readonly blockedUntil = new Map<string, number>();

  getRetryAfterSeconds(bucket: string, nowMs = Date.now()): number {
    const until = this.blockedUntil.get(bucket) ?? 0;
    if (until <= nowMs) {
      if (until > 0) this.blockedUntil.delete(bucket);
      return 0;
    }
    return Math.max(1, Math.ceil((until - nowMs) / 1000));
  }

  recordResponse(
    bucket: string,
    headers: { get(name: string): string | null },
    status: number,
    nowMs = Date.now(),
  ): void {
    let cooldownSec = parseRetryAfterSeconds(headers.get('retry-after'), nowMs);

    const pairs: [string, string][] = [
      ['x-rate-limit-account', 'x-rate-limit-account-state'],
      ['x-rate-limit-ip', 'x-rate-limit-ip-state'],
    ];

    for (const [limitHeader, stateHeader] of pairs) {
      const limits = parseGggRateTriplets(headers.get(limitHeader));
      const states = parseGggRateTriplets(headers.get(stateHeader));
      for (let i = 0; i < states.length; i++) {
        const state = states[i];
        const matchingLimit =
          limits.find((l) => l.periodSec === state.periodSec) ?? limits[i];
        if (state.penaltySec > 0) {
          cooldownSec = Math.max(cooldownSec, state.penaltySec);
        }
        if (matchingLimit && matchingLimit.hits > 0 && state.hits >= matchingLimit.hits) {
          cooldownSec = Math.max(cooldownSec, Math.max(1, matchingLimit.periodSec));
        }
      }
    }

    if (status === 429 && cooldownSec === 0) {
      cooldownSec = 15;
    }

    if (cooldownSec > 0) {
      const cappedSec = Math.min(3600, cooldownSec);
      const nextUntil = nowMs + cappedSec * 1000;
      const existing = this.blockedUntil.get(bucket) ?? 0;
      this.blockedUntil.set(bucket, Math.max(existing, nextUntil));
    }
  }

  clear(): void {
    this.blockedUntil.clear();
  }
}

export const gggRateLimiter = new GggRateLimitTracker();

