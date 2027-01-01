import type { Poe2Build } from '../types/poe2';
import { parseBuildPlannerJson } from './poe2Schema';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array {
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
  const stream = new Blob([new Uint8Array(input)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function decompressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    return input;
  }
  const stream = new Blob([new Uint8Array(input)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Encodes a PoE 2 build into a compact, URL-safe client-side share token (`z.<deflate-base64url>`
 * or `r.<raw-base64url>`) so builds can be shared via `?b=...` with $0 server compute.
 */
export async function encodeBuildToShareParam(build: Poe2Build): Promise<string> {
  const json = JSON.stringify(build);
  const rawBytes = new TextEncoder().encode(json);
  try {
    if (typeof CompressionStream !== 'undefined') {
      const compressed = await compressBytes(rawBytes);
      return `z.${bytesToBase64Url(compressed)}`;
    }
  } catch {
    // Fall back to uncompressed base64url if browser CompressionStream fails
  }
  return `r.${bytesToBase64Url(rawBytes)}`;
}

/**
 * Decodes a `?b=...` share token 100% client-side and validates it through parseBuildPlannerJson.
 */
export async function decodeBuildFromShareParam(token: string): Promise<Poe2Build> {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 100_000) {
    throw new Error('Invalid or oversized build share link.');
  }

  let jsonText: string;
  if (trimmed.startsWith('z.')) {
    const compressed = base64UrlToBytes(trimmed.slice(2));
    const decompressed = await decompressBytes(compressed);
    jsonText = new TextDecoder().decode(decompressed);
  } else if (trimmed.startsWith('r.')) {
    const raw = base64UrlToBytes(trimmed.slice(2));
    jsonText = new TextDecoder().decode(raw);
  } else {
    throw new Error('Unrecognized build share link format.');
  }

  return parseBuildPlannerJson(jsonText);
}
