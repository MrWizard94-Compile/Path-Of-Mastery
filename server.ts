import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  buildOAuthCookieOptions,
  consumeOAuthStateWithPkce,
  createOAuthStateWithPkce,
  deleteSessionToken,
  getRedirectUri,
  getSessionEntry,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
} from './server/oauthHelpers.ts';
import {
  buildSystemPromptForPoe2,
  callExternalAiProvider,
  listConfiguredAiProviders,
  wrapUntrustedUserPrompt,
} from './server/aiProviders.ts';
import {
  GGG_MAX_RESPONSE_BYTES,
  createBoundedRateLimiter,
  gggRateLimiter,
  isValidResourceId,
  readResponseJsonWithLimit,
  redactSecrets,
} from './server/security.ts';
import { readStore, withStoreLock, writeStore } from './server/store.ts';
import { normalizeGggCharacter, parseBuildPlannerJson } from './src/lib/poe2Schema.ts';
import type {
  AiProviderInfo,
  BuildMetrics,
  ChatMessage,
  Poe2Build,
  TreeSwapRecommendation,
  UpgradeEvaluation,
} from './src/types/poe2.ts';

const POE_AUTHORIZE_URL = 'https://www.pathofexile.com/oauth/authorize';
const POE_TOKEN_URL = 'https://www.pathofexile.com/oauth/token';
const POE_API_BASE = 'https://api.pathofexile.com';
const POE_SCOPE = 'account:profile account:characters';
function getPoeUserAgent(): string {
  const rawClient = (process.env['POE_CLIENT_ID'] || 'pathofmastery').trim();
  const safeClient = rawClient.replace(/[^a-zA-Z0-9._-]/g, '') || 'pathofmastery';
  const rawContact = (process.env['POE_CONTACT_EMAIL'] || 'contact@pathofmastery.gg').trim();
  const safeContact = rawContact.replace(/[\r\n<>]/g, '') || 'contact@pathofmastery.gg';
  return `OAuth ${safeClient}/1.0.0 (contact: ${safeContact})`;
}

const IS_PRODUCTION = process.env['NODE_ENV'] === 'production';

const CSP_POLICY = [
  "default-src 'self'",
  IS_PRODUCTION ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "connect-src 'self' ws: wss:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://*.google.com https://*.googleusercontent.com https://*.run.app",
].join('; ');

const app = express();
app.disable('x-powered-by');
const parsedTrustProxy = Number.parseInt(process.env['TRUST_PROXY'] ?? '1', 10);
app.set('trust proxy', Number.isFinite(parsedTrustProxy) && parsedTrustProxy >= 0 ? parsedTrustProxy : 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', CSP_POLICY);
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '512kb' }));
app.use(cookieParser());

// Bounded-memory sliding-window rate limiters
const aiRateLimiter = createBoundedRateLimiter({ windowMs: 60_000, maxRequests: 30, maxEntries: 2000 });
const importRateLimiter = createBoundedRateLimiter({ windowMs: 60_000, maxRequests: 40, maxEntries: 2000 });
const syncRateLimiter = createBoundedRateLimiter({ windowMs: 60_000, maxRequests: 20, maxEntries: 2000 });

function requireSameOriginIfBrowser(req: express.Request, res: express.Response): boolean {
  const origin = req.headers.origin;
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (
    secFetchSite === 'cross-site' ||
    (origin && !isAllowedRequestOrigin(origin, req.headers.host, req.protocol))
  ) {
    res.status(403).json({ error: 'Forbidden cross-origin request.' });
    return false;
  }
  return true;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

const VALID_ARCHETYPES = new Set([
  'One-Button Mapper',
  'Weapon-Swap Combo',
  'Dodge-Roll Glass Cannon',
  'Facetank Bruiser',
  'Minion & Aura Commander',
]);
const VALID_CONTENT = new Set([
  'Waystone T15+ Mapping',
  'Pinnacle Bosses',
  'Trial of the Sekhemas',
  'Trial of Chaos / Simulacrum',
]);
const VALID_BUDGETS = new Set([
  'League Start / SSF',
  'Mid-Game (1–10 Div)',
  'Endgame (20+ Div)',
]);

function clampWeight(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 12_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// 1. Official Path of Exile 2 OAuth 2.1 + PKCE Routes
// ============================================================================
app.get('/api/auth/status', (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSessionEntry(sid);
  res.json({
    connected: Boolean(session),
    accountName: session?.accountName || null,
    oauthConfigured: Boolean(process.env['POE_CLIENT_ID'] && process.env['POE_CLIENT_SECRET']),
    redirectUri: getRedirectUri('/auth/callback'),
  });
});

app.get('/api/auth/url', (req, res) => {
  const clientId = process.env['POE_CLIENT_ID'];
  const clientSecret = process.env['POE_CLIENT_SECRET'];
  if (!clientId || !clientSecret) {
    res.status(400).json({
      error:
        'POE_CLIENT_ID & POE_CLIENT_SECRET are not configured in server environment variables. Configure them or import a PoE 2 BuildPlanner JSON file directly.',
    });
    return;
  }

  const { state, nonce, codeChallenge } = createOAuthStateWithPkce();
  res.cookie(STATE_COOKIE_NAME, nonce, buildOAuthCookieOptions(req, '/auth/callback', 10 * 60 * 1000));

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    scope: POE_SCOPE,
    state,
    redirect_uri: getRedirectUri('/auth/callback'),
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  res.json({ url: `${POE_AUTHORIZE_URL}?${params.toString()}` });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, buildOAuthCookieOptions(req, '/auth/callback'));

  const check = consumeOAuthStateWithPkce(state, stateNonce);
  if (error || !code || !check.valid || !check.codeVerifier) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
    return;
  }

  try {
    const tokenResp = await fetchWithTimeout(POE_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': getPoeUserAgent(),
      },
      body: new URLSearchParams({
        client_id: process.env['POE_CLIENT_ID'] || '',
        client_secret: process.env['POE_CLIENT_SECRET'] || '',
        grant_type: 'authorization_code',
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
        scope: POE_SCOPE,
        code_verifier: check.codeVerifier,
      }),
    });

    const tokenData = await readResponseJsonWithLimit<{
      access_token?: string;
      username?: string;
      error?: string;
    }>(tokenResp, GGG_MAX_RESPONSE_BYTES);
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Token exchange failed');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSessionToken(sessionId, tokenData.access_token, tokenData.username);
    res.cookie(
      SESSION_COOKIE_NAME,
      sessionId,
      buildOAuthCookieOptions(req, '/', 7 * 24 * 60 * 60 * 1000),
    );
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('PoE OAuth callback error:', redactSecrets(err));
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Could not exchange PoE authorization code'));
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host, req.protocol)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, buildOAuthCookieOptions(req, '/'));
  res.json({ ok: true });
});

// ============================================================================
// 2. Official Path of Exile 2 Character API Proxy (Realm: poe2)
// ============================================================================
app.get('/api/poe/characters', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSessionEntry(sid);
  if (!session) {
    res.status(401).json({ error: 'Connect your Path of Exile 2 account first.' });
    return;
  }

  const retryAfter = gggRateLimiter.getRetryAfterSeconds('poe-characters');
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: `Path of Exile 2 API rate limit active. Please retry in ${retryAfter}s.`,
    });
    return;
  }

  try {
    const resp = await fetchWithTimeout(`${POE_API_BASE}/character/poe2`, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: 'application/json',
        'User-Agent': getPoeUserAgent(),
      },
    });
    gggRateLimiter.recordResponse('poe-characters', resp.headers, resp.status);
    if (!resp.ok) {
      const nextRetry = gggRateLimiter.getRetryAfterSeconds('poe-characters');
      if (resp.status === 429 && nextRetry > 0) {
        res.setHeader('Retry-After', String(nextRetry));
      }
      res.status(resp.status).json({ error: `Path of Exile 2 API returned status ${resp.status}` });
      return;
    }
    const data = await readResponseJsonWithLimit<{ characters?: unknown[] }>(
      resp,
      GGG_MAX_RESPONSE_BYTES,
    );
    res.json({ characters: data.characters || [] });
  } catch (err) {
    console.error('PoE character list error:', redactSecrets(err));
    res.status(500).json({ error: 'Unable to reach official Path of Exile 2 API.' });
  }
});

app.post('/api/poe/sync/:name', syncRateLimiter, async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host, req.protocol)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSessionEntry(sid);
  if (!session) {
    res.status(401).json({ error: 'Connect your Path of Exile 2 account first.' });
    return;
  }

  const rawName = String(req.params.name || '').trim();
  if (!rawName || rawName.length > 64 || !/^[A-Za-z0-9_ -]+$/.test(rawName)) {
    res.status(400).json({ error: 'Invalid character name.' });
    return;
  }

  const retryAfter = gggRateLimiter.getRetryAfterSeconds('poe-sync');
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: `Path of Exile 2 API rate limit active. Please retry in ${retryAfter}s.`,
    });
    return;
  }

  try {
    const resp = await fetchWithTimeout(`${POE_API_BASE}/character/poe2/${encodeURIComponent(rawName)}`, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: 'application/json',
        'User-Agent': getPoeUserAgent(),
      },
    });
    gggRateLimiter.recordResponse('poe-sync', resp.headers, resp.status);
    if (!resp.ok) {
      const nextRetry = gggRateLimiter.getRetryAfterSeconds('poe-sync');
      if (resp.status === 429 && nextRetry > 0) {
        res.setHeader('Retry-After', String(nextRetry));
      }
      res.status(resp.status).json({
        error: `Failed to sync character (${resp.status}). Ensure character is logged into a town recently.`,
      });
      return;
    }
    const payload = await readResponseJsonWithLimit<Record<string, unknown>>(
      resp,
      GGG_MAX_RESPONSE_BYTES,
    );
    const normalized = normalizeGggCharacter(payload, session.accountName || '');

    const result = await withStoreLock((store) => {
      const existingIdx = store.builds.findIndex(
        (b) => b.characterName.toLowerCase() === normalized.characterName.toLowerCase(),
      );
      if (existingIdx >= 0) {
        normalized.id = store.builds[existingIdx].id;
        normalized.playstyle = store.builds[existingIdx].playstyle;
        store.builds[existingIdx] = normalized;
      } else {
        if (store.builds.length >= 100) {
          return { limitExceeded: true as const };
        }
        store.builds.unshift(normalized);
      }
      writeStore(store);
      return { limitExceeded: false as const, build: normalized };
    });

    if (result.limitExceeded) {
      res.status(400).json({ error: 'Maximum roster limit (100 builds) reached. Remove an older build first.' });
      return;
    }
    res.json({ build: result.build });
  } catch (err) {
    console.error('PoE sync character error:', redactSecrets(err));
    res.status(500).json({ error: 'Could not sync character from Path of Exile 2 API.' });
  }
});

// ============================================================================
// 3. Lightweight Mutex-Serialized Build Storage (All Build Math Client-Side)
// ============================================================================
app.get('/api/builds', (_req, res) => {
  const store = readStore();
  res.json({ builds: store.builds });
});

app.post('/api/builds/import', importRateLimiter, async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  const rawJson = typeof req.body?.rawJson === 'string' ? req.body.rawJson : '';
  let imported: Poe2Build;
  try {
    imported = parseBuildPlannerJson(rawJson);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid build JSON.' });
    return;
  }

  const outcome = await withStoreLock((store) => {
    if (store.builds.length >= 100) {
      return { limitExceeded: true as const };
    }
    store.builds.unshift(imported);
    writeStore(store);
    return { limitExceeded: false as const, build: imported };
  });

  if (outcome.limitExceeded) {
    res.status(400).json({ error: 'Maximum roster limit (100 builds) reached. Remove an older build first.' });
    return;
  }
  res.status(201).json({ build: outcome.build });
});

app.put('/api/builds/:id', async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  const id = String(req.params.id || '');
  if (!isValidResourceId(id)) {
    res.status(400).json({ error: 'Invalid build ID format.' });
    return;
  }

  const outcome = await withStoreLock((store) => {
    const idx = store.builds.findIndex((b) => b.id === id);
    if (idx === -1) return { status: 404 as const, error: 'Build not found.' };

    const current = store.builds[idx];
    const patch = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}) as Partial<Poe2Build>;

    const nextPlaystyle =
      patch.playstyle && typeof patch.playstyle === 'object'
        ? {
            archetype: VALID_ARCHETYPES.has(String(patch.playstyle.archetype))
              ? patch.playstyle.archetype
              : current.playstyle.archetype,
            contentFocus: VALID_CONTENT.has(String(patch.playstyle.contentFocus))
              ? patch.playstyle.contentFocus
              : current.playstyle.contentFocus,
            budgetTier: VALID_BUDGETS.has(String(patch.playstyle.budgetTier))
              ? patch.playstyle.budgetTier
              : current.playstyle.budgetTier,
            bossingWeight: clampWeight(patch.playstyle.bossingWeight, current.playstyle.bossingWeight),
            defenseWeight: clampWeight(patch.playstyle.defenseWeight, current.playstyle.defenseWeight),
            comboTolerance: clampWeight(patch.playstyle.comboTolerance, current.playstyle.comboTolerance),
            notes:
              typeof patch.playstyle.notes === 'string'
                ? patch.playstyle.notes.slice(0, 1000)
                : current.playstyle.notes,
          }
        : current.playstyle;

    let nextItems = current.items;
    let nextPassiveNodes = current.passiveNodes;
    let nextCompactPassives = current.passives;
    const hasCompactPatch = Array.isArray(patch.passives);
    const hasFullNodesPatch = Array.isArray(patch.passiveNodes);
    if (Array.isArray(patch.items) || hasFullNodesPatch || hasCompactPatch) {
      try {
        const validated = parseBuildPlannerJson(
          JSON.stringify({
            characterName: current.characterName,
            className: current.className,
            ascendancy: current.ascendancy,
            level: current.level,
            items: Array.isArray(patch.items) ? patch.items.slice(0, 32) : current.items,
            passiveNodes: hasFullNodesPatch
              ? patch.passiveNodes!.slice(0, 2500)
              : hasCompactPatch
                ? []
                : current.passiveNodes,
            passives: hasCompactPatch ? patch.passives!.slice(0, 600) : current.passives,
            treePatchVersion:
              typeof patch.treePatchVersion === 'string'
                ? patch.treePatchVersion.trim().slice(0, 32)
                : current.treePatchVersion,
          }),
        );
        if (Array.isArray(patch.items)) nextItems = validated.items;
        if (hasFullNodesPatch) nextPassiveNodes = validated.passiveNodes;
        if (hasCompactPatch) {
          nextCompactPassives = validated.passives;
          if (!hasFullNodesPatch) nextPassiveNodes = [];
        }
      } catch {
        return { status: 400 as const, error: 'Invalid items or passives payload.' };
      }
    }

    const updated: Poe2Build = {
      ...current,
      playstyle: nextPlaystyle,
      passiveNodes: nextPassiveNodes,
      passives: nextCompactPassives,
      treePatchVersion:
        typeof patch.treePatchVersion === 'string'
          ? patch.treePatchVersion.trim().slice(0, 32)
          : current.treePatchVersion,
      items: nextItems,
      anointName:
        typeof patch.anointName === 'string' ? patch.anointName.trim().slice(0, 48) : current.anointName,
    };

    store.builds[idx] = updated;
    writeStore(store);
    return { status: 200 as const, build: updated };
  });

  if (outcome.status !== 200) {
    res.status(outcome.status).json({ error: outcome.error });
    return;
  }
  res.json({ build: outcome.build });
});

app.delete('/api/builds/:id', async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  const id = String(req.params.id || '');
  if (!isValidResourceId(id)) {
    res.status(400).json({ error: 'Invalid build ID format.' });
    return;
  }

  const deleted = await withStoreLock((store) => {
    const next = store.builds.filter((b) => b.id !== id);
    if (next.length === store.builds.length) return false;
    store.builds = next;
    writeStore(store);
    return true;
  });

  if (!deleted) {
    res.status(404).json({ error: 'Build not found.' });
    return;
  }
  res.json({ ok: true });
});

// ============================================================================
// 4. Thin External AI Subscription Proxy (Zero Build Math on Server)
// ============================================================================
app.get('/api/ai/providers', (_req, res) => {
  res.json({ providers: listConfiguredAiProviders() });
});

app.post('/api/ai/narrate-item', aiRateLimiter, async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  const build = req.body?.build as Poe2Build | undefined;
  const metrics = req.body?.metrics as BuildMetrics | undefined;
  const evaluation = req.body?.evaluation as UpgradeEvaluation | undefined;
  const providerId = (typeof req.body?.providerId === 'string' ? req.body.providerId : 'built-in') as AiProviderInfo['id'];

  if (
    !build ||
    typeof build !== 'object' ||
    !metrics ||
    typeof metrics !== 'object' ||
    !evaluation ||
    !evaluation.candidate ||
    !evaluation.delta ||
    providerId === 'built-in'
  ) {
    res.status(400).json({ error: 'Missing build, metrics, evaluation, or external providerId.' });
    return;
  }

  try {
    const sysPrompt = buildSystemPromptForPoe2(build, metrics);
    const candidateDetails = `Slot: ${String(evaluation.candidate.slot || 'Unknown')}
Current: ${String(evaluation.current?.name || 'none')}
Candidate: ${String(evaluation.candidate.name || 'Candidate')} (${String(evaluation.candidate.baseType || '')})
Mods: ${[...(Array.isArray(evaluation.candidate.implicits) ? evaluation.candidate.implicits : []), ...(Array.isArray(evaluation.candidate.explicits) ? evaluation.candidate.explicits : [])].slice(0, 20).join('; ')}
Computed Deltas: Phys/Ele Pool ${Number(evaluation.delta.physPoolDelta || 0)}, Spirit ${Number(evaluation.delta.spirit || 0)}, Life ${Number(evaluation.delta.life || 0)}, ES ${Number(evaluation.delta.energyShield || 0)}, Res (F:${Number(evaluation.delta.fireRes || 0)}/C:${Number(evaluation.delta.coldRes || 0)}/L:${Number(evaluation.delta.lightningRes || 0)}/Ch:${Number(evaluation.delta.chaosRes || 0)}).`;
    const prompt = `Evaluate this candidate Path of Exile 2 item and give a concise 3-4 sentence verdict tailored to the player's playstyle, crafting/rune advice, and budget:\n${wrapUntrustedUserPrompt('CANDIDATE_ITEM', candidateDetails)}`;
    const external = await callExternalAiProvider(providerId, sysPrompt, [], prompt);
    if (!external) {
      res.status(400).json({ error: 'Selected external AI provider is not configured.' });
      return;
    }
    res.json({ aiNarrative: external.text, providerUsed: external.providerLabel });
  } catch (err) {
    console.warn('External AI item narration failed:', redactSecrets(err));
    res.status(502).json({ error: 'External AI provider did not respond.' });
  }
});

app.post('/api/ai/narrate-tree', aiRateLimiter, async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  const build = req.body?.build as Poe2Build | undefined;
  const metrics = req.body?.metrics as BuildMetrics | undefined;
  const swaps = Array.isArray(req.body?.swaps)
    ? (req.body.swaps as TreeSwapRecommendation[]).slice(0, 12)
    : [];
  const providerId = (typeof req.body?.providerId === 'string' ? req.body.providerId : 'built-in') as AiProviderInfo['id'];

  if (!build || typeof build !== 'object' || !metrics || typeof metrics !== 'object' || providerId === 'built-in') {
    res.status(400).json({ error: 'Missing build, metrics, or external providerId.' });
    return;
  }

  try {
    const sysPrompt = buildSystemPromptForPoe2(build, metrics);
    const swapDetails = swaps
      .map((s) => `- Refund ${String(s?.refundNodeName || '').slice(0, 64)} -> Allocate ${String(s?.allocateNodeName || '').slice(0, 64)}`)
      .join('\n');
    const prompt = `Provide a sharp 2-3 sentence summary explaining how these candidate passive tree swaps and Dual Weapon Set I/II specialization improve gameplay feel:\n${wrapUntrustedUserPrompt('TREE_SWAPS', swapDetails)}`;
    const external = await callExternalAiProvider(providerId, sysPrompt, [], prompt);
    if (!external) {
      res.status(400).json({ error: 'Selected external AI provider is not configured.' });
      return;
    }
    res.json({ summary: external.text, providerUsed: external.providerLabel });
  } catch (err) {
    console.warn('External AI tree narration failed:', redactSecrets(err));
    res.status(502).json({ error: 'External AI provider did not respond.' });
  }
});

app.post('/api/ai/chat-external', aiRateLimiter, async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  const build = req.body?.build as Poe2Build | undefined;
  const metrics = req.body?.metrics as BuildMetrics | undefined;
  const history = Array.isArray(req.body?.history)
    ? (req.body.history as Pick<ChatMessage, 'role' | 'content'>[])
        .slice(-8)
        .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string')
        .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }))
    : [];
  const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
  const providerId = (typeof req.body?.providerId === 'string' ? req.body.providerId : 'built-in') as AiProviderInfo['id'];

  if (!build || typeof build !== 'object' || !metrics || typeof metrics !== 'object' || !message || providerId === 'built-in') {
    res.status(400).json({ error: 'Missing build context, message, or external providerId.' });
    return;
  }

  try {
    const sysPrompt = buildSystemPromptForPoe2(build, metrics);
    const external = await callExternalAiProvider(providerId, sysPrompt, history, message);
    if (!external) {
      res.status(400).json({ error: 'Selected external AI provider is not configured.' });
      return;
    }
    res.json({ reply: external.text, providerUsed: external.providerLabel });
  } catch (err) {
    console.warn('External AI chat proxy failed:', redactSecrets(err));
    res.status(502).json({ error: 'External AI provider did not respond.' });
  }
});

// ============================================================================
// 5. Live PoE 2 League Metadata Check (Static Game Bundle Served from /public/game-data/)
// ============================================================================
app.get('/api/game-data/leagues', (_req, res) => {
  const store = readStore();
  res.json({ meta: store.leagueMeta });
});

app.post('/api/game-data/sync', syncRateLimiter, async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  let liveLeagues = readStore().leagueMeta.liveLeagues;
  let syncedLive = false;

  const leagueCooldown = gggRateLimiter.getRetryAfterSeconds('poe-leagues');
  if (leagueCooldown === 0) {
    try {
      const resp = await fetchWithTimeout(
        `${POE_API_BASE}/league?type=main&realm=poe2`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': getPoeUserAgent(),
          },
        },
        5000,
      );
      gggRateLimiter.recordResponse('poe-leagues', resp.headers, resp.status);
      if (resp.ok) {
        const data = await readResponseJsonWithLimit<
          { leagues?: { id?: string }[] } | { id?: string }[]
        >(resp, GGG_MAX_RESPONSE_BYTES);
        const list = Array.isArray(data) ? data : data.leagues || [];
        const names = list.map((l) => l.id).filter((n): n is string => Boolean(n));
        if (names.length > 0) {
          liveLeagues = names.slice(0, 8);
          syncedLive = true;
        }
      }
    } catch {
      // Graceful fallback if live league API is unreachable
    }
  }

  const meta = await withStoreLock((store) => {
    store.leagueMeta = {
      lastCheckedAt: new Date().toISOString(),
      liveLeagues,
    };
    writeStore(store);
    return store.leagueMeta;
  });

  res.json({
    syncedLive,
    meta,
    note: syncedLive
      ? 'Synced active Path of Exile 2 leagues directly from api.pathofexile.com.'
      : 'Verified against versioned Path of Exile 2 data bundle.',
  });
});

// Structured JSON error middleware (catches malformed JSON SyntaxError & PayloadTooLargeError cleanly)
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!err) {
    next();
    return;
  }
  const errObj = err as { type?: string; status?: number; statusCode?: number };
  if (errObj.type === 'entity.too.large' || errObj.status === 413 || errObj.statusCode === 413) {
    res.status(413).json({ error: 'Request payload exceeds the 512 KB maximum limit.' });
    return;
  }
  if (err instanceof SyntaxError && (errObj.status === 400 || errObj.statusCode === 400)) {
    res.status(400).json({ error: 'Malformed JSON in request body.' });
    return;
  }
  console.error('Unhandled server error:', redactSecrets(err));
  res.status(500).json({ error: 'Internal server error.' });
});

// ============================================================================
// 6. Vite Middleware (Dev) & Static Production Server
// ============================================================================
async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`Path Of Mastery server listening on http://0.0.0.0:${port}`);
  });
  // Slowloris / slow-body DoS hardening timeouts
  httpServer.headersTimeout = 15_000;
  httpServer.requestTimeout = 30_000;
  httpServer.keepAliveTimeout = 10_000;
}

startServer();
