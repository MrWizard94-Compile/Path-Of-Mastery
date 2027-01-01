import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import type express from 'express';
import {
  AI_MAX_RESPONSE_BYTES,
  GGG_MAX_RESPONSE_BYTES,
  GggRateLimitTracker,
  createBoundedRateLimiter,
  isBlockedIp,
  isLocalAiLoopbackAllowed,
  isValidResourceId,
  readResponseJsonWithLimit,
  redactSecrets,
  validateSafeExternalUrl,
} from './security';
import {
  buildOAuthCookieOptions,
  consumeOAuthStateWithPkce,
  createOAuthStateWithPkce,
  isAllowedRequestOrigin,
} from './oauthHelpers';
import { AtomicBuildStore } from './store';
import { sanitizeMarkdownUrl } from '../src/components/RichText';
import type { Poe2Build } from '../src/types/poe2';

test('SSRF CIDR checker blocks RFC1918, loopback, metadata, CGNAT, ULA, and IPv6-mapped IPv4 (hex & dotted)', () => {
  const blocked = [
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:0001',
    '::ffff:a9fe:a9fe',
    '::ffff:c0a8:0101',
  ];
  for (const ip of blocked) {
    assert.equal(isBlockedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'];
  for (const ip of allowed) {
    assert.equal(isBlockedIp(ip), false, `Expected public IP ${ip} to be allowed`);
  }
});

test('validateSafeExternalUrl blocks alternate IP encodings, embedded userinfo, and gates loopback behind ALLOW_LOCAL_AI_LOOPBACK', () => {
  const prevEnv = process.env.ALLOW_LOCAL_AI_LOOPBACK;
  try {
    process.env.ALLOW_LOCAL_AI_LOOPBACK = 'false';
    assert.equal(isLocalAiLoopbackAllowed(), false);

    const rejected = [
      'http://127.0.0.1:11434/api/chat',
      'http://localhost:11434/api/chat',
      'http://169.254.169.254/latest/meta-data/',
      'http://2130706433/', // integer 127.0.0.1
      'http://0x7f000001/', // hex 127.0.0.1
      'http://0177.0.0.1/', // octal 127.0.0.1
      'https://user:pass@api.openai.com/v1/chat',
      'file:///etc/passwd',
      'ftp://api.openai.com/data',
    ];
    for (const url of rejected) {
      assert.equal(
        validateSafeExternalUrl(url, { allowLoopback: isLocalAiLoopbackAllowed() }),
        null,
        `Expected rejection for ${url}`,
      );
    }

    // With explicit ALLOW_LOCAL_AI_LOOPBACK=true, loopback is permitted ONLY when allowLoopback is true
    process.env.ALLOW_LOCAL_AI_LOOPBACK = 'true';
    assert.equal(isLocalAiLoopbackAllowed(), true);
    const localOk = validateSafeExternalUrl('http://127.0.0.1:11434/v1/chat/completions', {
      allowLoopback: isLocalAiLoopbackAllowed(),
    });
    assert.equal(localOk, 'http://127.0.0.1:11434/v1/chat/completions');

    // Still blocks non-loopback private metadata IP even when loopback opt-in is enabled!
    assert.equal(
      validateSafeExternalUrl('http://169.254.169.254/latest/meta-data', { allowLoopback: true }),
      null,
    );
  } finally {
    if (prevEnv === undefined) delete process.env.ALLOW_LOCAL_AI_LOOPBACK;
    else process.env.ALLOW_LOCAL_AI_LOOPBACK = prevEnv;
  }
});

test('isValidResourceId strictly enforces ^[a-zA-Z0-9_-]{1,64}$', () => {
  assert.equal(isValidResourceId('build_123-abc'), true);
  assert.equal(isValidResourceId(''), false);
  assert.equal(isValidResourceId('../etc/passwd'), false);
  assert.equal(isValidResourceId('id with spaces'), false);
  assert.equal(isValidResourceId('a'.repeat(65)), false);
});

test('exact new URL().origin check rejects prefix-spoofed origins', () => {
  assert.equal(isAllowedRequestOrigin('http://localhost:3000', 'localhost:3000', 'http'), true);
  assert.equal(
    isAllowedRequestOrigin('http://localhost:3000.evil.com', 'localhost:3000', 'http'),
    false,
  );
  assert.equal(
    isAllowedRequestOrigin('https://evil.example', 'localhost:3000', 'http'),
    false,
  );
});

test('Guardrail #3: OAuth cookie options enforce HttpOnly + SameSite=Lax, Secure only on HTTPS, and NO Partitioned', () => {
  const httpCookie = buildOAuthCookieOptions({ secure: false, headers: {} }, '/', 600_000);
  assert.equal(httpCookie.httpOnly, true);
  assert.equal(httpCookie.sameSite, 'lax');
  assert.equal(httpCookie.secure, false);
  assert.equal('partitioned' in httpCookie, false);

  const httpsCookie = buildOAuthCookieOptions(
    { secure: true, headers: { 'x-forwarded-proto': 'https' } },
    '/auth/callback',
    600_000,
  );
  assert.equal(httpsCookie.httpOnly, true);
  assert.equal(httpsCookie.sameSite, 'lax');
  assert.equal(httpsCookie.secure, true);
  assert.equal(httpsCookie.path, '/auth/callback');
  assert.equal('partitioned' in httpsCookie, false);
});

test('OAuth PKCE state is strictly single-use and rejects replay', () => {
  const { state, nonce, codeChallenge } = createOAuthStateWithPkce();
  assert.ok(codeChallenge.length > 20);

  const first = consumeOAuthStateWithPkce(state, nonce);
  assert.equal(first.valid, true);
  assert.ok(first.codeVerifier && first.codeVerifier.length > 20);

  // Replay attempt with same state & nonce MUST fail
  const replay = consumeOAuthStateWithPkce(state, nonce);
  assert.equal(replay.valid, false);
});

test('redactSecrets scrubs Bearer tokens, OpenAI/Anthropic keys, and credential params', () => {
  const leaked =
    'Authorization: Bearer eyJhbGciOi.secret123 failed for sk-proj-abcdefghijklmnopqrstuvwxyz123456 and sk-ant-api03-1234567890abcdef1234567890 with api_key=supersecret';
  const cleaned = redactSecrets(leaked);
  assert.equal(cleaned.includes('secret123'), false);
  assert.equal(cleaned.includes('sk-proj-'), false);
  assert.equal(cleaned.includes('sk-ant-'), false);
  assert.equal(cleaned.includes('supersecret'), false);
});

test('bounded sliding-window rate limiter enforces 429 and stays bounded under IP flood', () => {
  const limiter = createBoundedRateLimiter({ windowMs: 60_000, maxRequests: 3, maxEntries: 50 });

  const invoke = (ip: string): number => {
    let statusCode = 200;
    let nextCalled = false;
    const req = { ip, socket: { remoteAddress: ip } } as unknown as express.Request;
    const res = {
      setHeader: () => undefined,
      status: (code: number) => {
        statusCode = code;
        return { json: () => undefined };
      },
    } as unknown as express.Response;
    limiter(req, res, () => {
      nextCalled = true;
    });
    return nextCalled ? 200 : statusCode;
  };

  assert.equal(invoke('1.2.3.4'), 200);
  assert.equal(invoke('1.2.3.4'), 200);
  assert.equal(invoke('1.2.3.4'), 200);
  assert.equal(invoke('1.2.3.4'), 429);

  // Flood 200 unique IPs -> all unique IPs pass cleanly while internal map evicts oldest entries
  for (let i = 0; i < 200; i++) {
    assert.equal(invoke(`198.51.100.${i}`), 200);
  }
});

test('AtomicBuildStore serializes 30 concurrent writes cleanly with zero corruption or leftover temp files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pom-store-test-'));
  const filePath = path.join(tmpDir, 'builds.json');
  const store = new AtomicBuildStore(filePath);

  const makeBuild = (n: number): Poe2Build => ({
    id: `char-${n}`,
    characterName: `Hero${n}`,
    accountName: '',
    league: 'Standard',
    className: 'Ranger',
    ascendancy: 'Deadeye',
    level: 90,
    source: 'BuildPlanner JSON',
    lastSyncedAt: new Date().toISOString(),
    emblemUrl: '',
    baseAttributes: { strength: 20, dexterity: 80, intelligence: 20 },
    baseSpirit: 100,
    items: [],
    skills: [],
    passiveNodes: [],
    anointName: '',
    playstyle: {
      archetype: 'One-Button Mapper',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'Mid-Game (1–10 Div)',
      bossingWeight: 50,
      defenseWeight: 50,
      comboTolerance: 50,
      notes: '',
    },
  });

  await Promise.all(
    Array.from({ length: 30 }, (_, i) =>
      store.withLock(() => {
        const data = store.read();
        data.builds.push(makeBuild(i));
        store.writeAtomicSync(data);
      }),
    ),
  );

  // Re-read fresh from disk to confirm atomic durability
  const freshStore = new AtomicBuildStore(filePath);
  const finalData = freshStore.read();
  assert.equal(finalData.builds.length, 30);

  // Zero leftover .tmp files in same directory
  const files = fs.readdirSync(tmpDir);
  assert.deepEqual(files, ['builds.json']);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Markdown URL sanitizer rejects javascript:/data:/http: XSS payloads and allows clean https:', () => {
  assert.equal(sanitizeMarkdownUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeMarkdownUrl('JaVaScRiPt:alert(1)'), null);
  assert.equal(sanitizeMarkdownUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeMarkdownUrl('//evil.com/x'), null);
  assert.equal(sanitizeMarkdownUrl('http://insecure.example/x'), null);
  assert.equal(sanitizeMarkdownUrl('https://user:pass@example.com'), null);
  assert.equal(sanitizeMarkdownUrl('https://pathofexile2.com/news'), 'https://pathofexile2.com/news');
});

test('readResponseJsonWithLimit enforces strict streaming byte caps (2MB AI / 5MB GGG) via Content-Length and chunked stream checks', async () => {
  assert.equal(AI_MAX_RESPONSE_BYTES, 2 * 1024 * 1024);
  assert.equal(GGG_MAX_RESPONSE_BYTES, 5 * 1024 * 1024);

  // Valid small JSON succeeds
  const smallResp = new Response(JSON.stringify({ ok: true }), {
    headers: { 'content-type': 'application/json' },
  });
  const parsed = await readResponseJsonWithLimit<{ ok: boolean }>(smallResp, 1024);
  assert.equal(parsed.ok, true);

  // Fast-fail via Content-Length header
  const declaredTooLarge = new Response('{"ok":true}', {
    headers: { 'content-length': '2048' },
  });
  await assert.rejects(
    () => readResponseJsonWithLimit(declaredTooLarge, 1024),
    /exceeded maximum allowed size/i,
  );

  // Chunked stream overflow with no Content-Length header cancels stream & rejects
  let cancelled = false;
  let emitted = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      emitted += 1;
      controller.enqueue(new Uint8Array(600).fill(97));
      if (emitted >= 5) controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(
    () =>
      readResponseJsonWithLimit(
        { headers: new Headers(), body: stream },
        1000,
      ),
    /exceeded maximum allowed size/i,
  );
  assert.equal(cancelled, true);
});

test('GggRateLimitTracker honors X-Rate-Limit-Account-State, X-Rate-Limit-Ip-State, and Retry-After headers', () => {
  const tracker = new GggRateLimitTracker();
  const baseNow = 1_700_000_000_000;

  assert.equal(tracker.getRetryAfterSeconds('poe-sync', baseNow), 0);

  // Hits reach limit (10/10 in 60s window) -> enters cooldown
  tracker.recordResponse(
    'poe-sync',
    new Headers({
      'x-rate-limit-account': '10:60:60,30:300:120',
      'x-rate-limit-account-state': '10:60:0,10:300:0',
    }),
    200,
    baseNow,
  );
  assert.equal(tracker.getRetryAfterSeconds('poe-sync', baseNow), 60);
  assert.equal(tracker.getRetryAfterSeconds('poe-sync', baseNow + 61_000), 0);

  // Explicit active penalty or Retry-After takes precedence
  tracker.recordResponse(
    'poe-characters',
    new Headers({
      'retry-after': '42',
      'x-rate-limit-ip': '15:10:60',
      'x-rate-limit-ip-state': '16:10:60',
    }),
    429,
    baseNow,
  );
  assert.equal(tracker.getRetryAfterSeconds('poe-characters', baseNow), 60);
});

test('AtomicBuildStore auto-quarantines corrupted roster files to .corrupt.<timestamp> on startup', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pom-corrupt-test-'));
  const storeFile = path.join(tmpDir, 'roster.json');
  try {
    fs.writeFileSync(storeFile, '{ broken json [[[', 'utf8');
    const store = new AtomicBuildStore(storeFile);
    const data = store.read();
    assert.deepEqual(data.builds, []);
    assert.ok(store.lastQuarantinedPath);
    assert.ok(store.lastQuarantinedPath.includes('.corrupt.'));
    assert.ok(fs.existsSync(store.lastQuarantinedPath));
    assert.equal(fs.readFileSync(store.lastQuarantinedPath, 'utf8'), '{ broken json [[[');
    // Fresh store file on disk is now valid JSON
    const reparsed = JSON.parse(fs.readFileSync(storeFile, 'utf8')) as { builds: unknown[] };
    assert.deepEqual(reparsed.builds, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ALLOW_LOCAL_AI_LOOPBACK has zero truncated typos across codebase and config', () => {
  const filesToCheck = [
    '.env.example',
    'server/security.ts',
    'server/aiProviders.ts',
    'server.ts',
  ];
  const pattern = new RegExp('ALLOW_LOCAL_AI_LOOPBAC(?!K)');
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(
      pattern.test(content),
      false,
      `Found truncated loopback env var typo in ${rel}`,
    );
  }
});

