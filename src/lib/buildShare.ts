import type { Poe2Build } from '../types/poe2.ts';
import { parseBuildPlannerJson } from './poe2Schema.ts';
import { compactBuildForTransport } from './passiveTreeData.ts';

export const SHARE_SCHEMA_VERSION = '2.0.0';
export const SHARE_GAME_PATCH = '1.0.1';
export const MAX_DECOMPRESSED_BYTES = 256 * 1024; // 256 KB streaming decompression limit

export interface BuildShareEnvelope {
  schemaVersion: string;
  gamePatch: string;
  build: Poe2Build;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Malformed base64url characters in share link.');
  }
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

async function compressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    return input;
  }
  const stream = new Blob([new Uint8Array(input)])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function decompressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    if (input.byteLength > MAX_DECOMPRESSED_BYTES) {
      throw new Error('Build share payload exceeds 256 KB limit.');
    }
    return input;
  }
  const stream = new Blob([new Uint8Array(input)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_DECOMPRESSED_BYTES) {
      await reader.cancel();
      throw new Error('Build share payload exceeds 256 KB limit.');
    }
    chunks.push(value);
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Encodes a PoE 2 build inside a versioned `{ schemaVersion, gamePatch, build }` envelope
 * into a URL-safe client-side share token (`z.<deflate-base64url>` or `r.<raw-base64url>`).
 */
export async function encodeBuildToShareParam(
  build: Poe2Build,
  gamePatch = SHARE_GAME_PATCH,
): Promise<string> {
  const transportBuild = compactBuildForTransport(build);
  const envelope: BuildShareEnvelope = {
    schemaVersion: SHARE_SCHEMA_VERSION,
    gamePatch: transportBuild.treePatchVersion || gamePatch,
    build: transportBuild,
  };
  const json = JSON.stringify(envelope);
  const rawBytes = new TextEncoder().encode(json);
  if (rawBytes.byteLength > MAX_DECOMPRESSED_BYTES) {
    throw new Error('Build payload exceeds 256 KB share limit.');
  }
  try {
    if (typeof CompressionStream !== 'undefined') {
      const compressed = await compressBytes(rawBytes);
      return `z.${bytesToBase64Url(compressed)}`;
    }
  } catch {
    // Fall back to uncompressed base64url if CompressionStream fails
  }
  return `r.${bytesToBase64Url(rawBytes)}`;
}

export interface DecodedShareBuild {
  schemaVersion: string;
  gamePatch: string;
  build: Poe2Build;
}

/**
 * Decodes a `?b=...` share token 100% client-side with a strict 256 KB streaming decompression cap
 * and mandatory `{ schemaVersion, gamePatch }` envelope verification.
 */
export async function decodeBuildEnvelopeFromShareParam(token: string): Promise<DecodedShareBuild> {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 120_000) {
    throw new Error('Invalid or oversized build share link.');
  }

  let jsonText: string;
  if (trimmed.startsWith('z.')) {
    const compressed = base64UrlToBytes(trimmed.slice(2));
    const decompressed = await decompressBytes(compressed);
    jsonText = new TextDecoder().decode(decompressed);
  } else if (trimmed.startsWith('r.')) {
    const raw = base64UrlToBytes(trimmed.slice(2));
    if (raw.byteLength > MAX_DECOMPRESSED_BYTES) {
      throw new Error('Build share payload exceeds 256 KB limit.');
    }
    jsonText = new TextDecoder().decode(raw);
  } else {
    throw new Error('Unrecognized build share link format.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Corrupted JSON inside build share link.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Share link payload must be a versioned object.');
  }

  const env = parsed as Record<string, unknown>;
  if (
    typeof env.schemaVersion !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(env.schemaVersion) ||
    typeof env.gamePatch !== 'string' ||
    !env.gamePatch.trim() ||
    !env.build ||
    typeof env.build !== 'object' ||
    Array.isArray(env.build)
  ) {
    throw new Error('Share link is missing required { schemaVersion, gamePatch, build } header.');
  }

  const build = parseBuildPlannerJson(JSON.stringify(env.build));
  return {
    schemaVersion: env.schemaVersion,
    gamePatch: env.gamePatch.trim().slice(0, 32),
    build,
  };
}

export async function decodeBuildFromShareParam(token: string): Promise<Poe2Build> {
  const { build } = await decodeBuildEnvelopeFromShareParam(token);
  return build;
}
