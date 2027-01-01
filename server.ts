import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthStateWithPkce,
  createOAuthStateWithPkce,
  deleteSessionToken,
  getRedirectUri,
  getSessionEntry,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSessionToken,
} from './server/oauthHelpers.ts';
import { readFileSync } from 'node:fs';
import {
  buildSystemPromptForPoe2,
  callExternalAiProvider,
  listConfiguredAiProviders,
} from './server/aiProviders.ts';
import { normalizeGggCharacter, parseMasteryBuildJson } from './src/lib/poe2Schema.ts';
import type { PassiveTreeFile } from './src/lib/passiveTree.ts';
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

function poeUserAgent(): string {
  const clientId = process.env['POE_CLIENT_ID'] || 'path-of-mastery';
  const contact = process.env['POE_CONTACT_EMAIL'] || 'unset@localhost';
  return `OAuth ${clientId}/1.0.0 (contact: ${contact}) PathOfMastery`;
}

let passiveTreeCache: PassiveTreeFile | null | undefined;
function loadPassiveTree(): PassiveTreeFile | null {
  if (passiveTreeCache !== undefined) return passiveTreeCache;
  try {
    passiveTreeCache = JSON.parse(
      readFileSync(path.resolve('public/game-data/passive-tree.json'), 'utf8'),
    ) as PassiveTreeFile;
  } catch (err) {
    console.warn('Pinned passive tree is missing:', err);
    passiveTreeCache = null;
  }
  return passiveTreeCache;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '512kb' }));
app.use(cookieParser());

function cookieBase(req: express.Request) {
  const appUrl = process.env['APP_URL'] || '';
  return {
    httpOnly: true,
    secure: appUrl.startsWith('https://') || Boolean(req.secure),
    sameSite: 'lax' as const,
    path: '/',
  };
}

function isLoopback(req: express.Request): boolean {
  const ip = req.ip || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function requireSameOriginIfBrowser(req: express.Request, res: express.Response): boolean {
  const origin = req.headers.origin;
  if (!origin) {
    if (isLoopback(req)) return true;
    res.status(403).json({ error: 'Missing Origin.' });
    return false;
  }
  if (!isAllowedRequestOrigin(origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden cross-origin request.' });
    return false;
  }
  return true;
}

const aiHits = new Map<string, number[]>();
function requireAiAccess(req: express.Request, res: express.Response): boolean {
  if (!requireSameOriginIfBrowser(req, res)) return false;
  const publicHost = (process.env['APP_URL'] || '').startsWith('https://');
  const poeSession = getSessionEntry(req.cookies?.[SESSION_COOKIE_NAME] as string | undefined);
  if (publicHost && !poeSession) {
    res.status(401).json({ error: 'Connect a Path of Exile account before using the AI proxy.' });
    return false;
  }
  if (!publicHost && !poeSession && !isLoopback(req)) {
    res.status(401).json({ error: 'Connect a Path of Exile account before using the AI proxy.' });
    return false;
  }
  const now = Date.now();
  const key = req.ip || 'unknown';
  const recent = (aiHits.get(key) || []).filter((stamp) => now - stamp < 10 * 60 * 1000);
  if (recent.length >= 20) {
    res.status(429).json({ error: 'AI rate limit reached. Try again in a few minutes.' });
    return false;
  }
  recent.push(now);
  aiHits.set(key, recent);
  return true;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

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
        'POE_CLIENT_ID & POE_CLIENT_SECRET are not configured. Configure them, or import a Path of Mastery JSON build.',
    });
    return;
  }

  const { state, nonce, codeChallenge } = createOAuthStateWithPkce();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...cookieBase(req),
    path: '/auth/callback',
    maxAge: 10 * 60 * 1000,
  });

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

  res.clearCookie(STATE_COOKIE_NAME, { ...cookieBase(req), path: '/auth/callback' });

  const check = consumeOAuthStateWithPkce(state, stateNonce);
  if (error || !code || !check.valid || !check.codeVerifier) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
    return;
  }

  try {
    const tokenResp = await fetch(POE_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': poeUserAgent(),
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

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      username?: string;
      error?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Token exchange failed');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSessionToken(sessionId, tokenData.access_token, tokenData.username);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...cookieBase(req),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('PoE OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Could not exchange PoE authorization code'));
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, cookieBase(req));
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

  try {
    const resp = await fetch(`${POE_API_BASE}/character/poe2`, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: 'application/json',
        'User-Agent': poeUserAgent(),
      },
    });
    if (!resp.ok) {
      res.status(resp.status).json({ error: `Path of Exile 2 API returned status ${resp.status}` });
      return;
    }
    const data = (await resp.json()) as { characters?: unknown[] };
    res.json({ characters: data.characters || [] });
  } catch (err) {
    console.error('PoE character list error:', err);
    res.status(500).json({ error: 'Unable to reach official Path of Exile 2 API.' });
  }
});

app.post('/api/poe/sync/:name', async (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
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

  try {
    const resp = await fetch(`${POE_API_BASE}/character/poe2/${encodeURIComponent(rawName)}`, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: 'application/json',
        'User-Agent': poeUserAgent(),
      },
    });
    if (!resp.ok) {
      res.status(resp.status).json({
        error: `Failed to sync character (${resp.status}). Ensure character is logged into a town recently.`,
      });
      return;
    }
    const payload = (await resp.json()) as Record<string, unknown>;
    const normalized = normalizeGggCharacter(payload, session.accountName || '', loadPassiveTree());
    res.json({ build: normalized });
  } catch (err) {
    console.error('PoE sync character error:', err);
    res.status(500).json({ error: 'Could not sync character from Path of Exile 2 API.' });
  }
});

// ============================================================================
// 3. Builds stay in the browser. This route only parses JSON. It does not store gear.
// ============================================================================
app.post('/api/builds/import', (req, res) => {
  if (!requireSameOriginIfBrowser(req, res)) return;
  const rawJson = typeof req.body?.rawJson === 'string' ? req.body.rawJson : '';
  try {
    const imported = parseMasteryBuildJson(rawJson, loadPassiveTree());
    res.status(201).json({ build: imported });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid build JSON.' });
  }
});

// ============================================================================
// 4. Thin External AI Subscription Proxy (Zero Build Math on Server)
// ============================================================================
app.get('/api/ai/providers', (_req, res) => {
  res.json({ providers: listConfiguredAiProviders() });
});

app.post('/api/ai/narrate-item', async (req, res) => {
  if (!requireAiAccess(req, res)) return;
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
    const prompt = `Evaluate this candidate Path of Exile 2 item for slot ${String(evaluation.candidate.slot || 'Unknown')} compared to currently equipped ${String(evaluation.current?.name || 'none')}:
Candidate: ${String(evaluation.candidate.name || 'Candidate')} (${String(evaluation.candidate.baseType || '')})
Mods: ${[...(Array.isArray(evaluation.candidate.implicits) ? evaluation.candidate.implicits : []), ...(Array.isArray(evaluation.candidate.explicits) ? evaluation.candidate.explicits : [])].slice(0, 20).join('; ')}
Parsed deltas only: Life ${Number(evaluation.delta.life || 0)}, Energy Shield ${Number(evaluation.delta.energyShield || 0)}, Spirit ${Number(evaluation.delta.spirit || 0)}, weapon panel DPS ${evaluation.delta.weaponPanelDpsDelta == null ? 'not compared' : Number(evaluation.delta.weaponPanelDpsDelta)}, Res (F:${Number(evaluation.delta.fireRes || 0)}/C:${Number(evaluation.delta.coldRes || 0)}/L:${Number(evaluation.delta.lightningRes || 0)}/Ch:${Number(evaluation.delta.chaosRes || 0)}). Skill DPS and effective HP were not calculated. Do not invent them.
Give a concise 3-4 sentence verdict tailored to the player's playstyle, crafting/rune advice, and whether it's worth buying at ${String(build.playstyle?.budgetTier || 'Mid-Game')}.`;
    const external = await callExternalAiProvider(providerId, sysPrompt, [], prompt);
    if (!external) {
      res.status(400).json({ error: 'Selected external AI provider is not configured.' });
      return;
    }
    res.json({ aiNarrative: external.text, providerUsed: external.providerLabel });
  } catch (err) {
    console.warn('External AI item narration failed:', err);
    res.status(502).json({ error: 'External AI provider did not respond.' });
  }
});

app.post('/api/ai/narrate-tree', async (req, res) => {
  if (!requireAiAccess(req, res)) return;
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
    const prompt = `The allocation audit for ${String(build.characterName || 'Character')} produced no recommended refunds. Do not invent a respec. Summarize only the facts in this list, and say so if it is empty:
${swaps.map((s) => `- Refund ${String(s?.refundNodeName || '').slice(0, 64)} -> Allocate ${String(s?.allocateNodeName || '').slice(0, 64)}`).join('\n') || '- No swaps.'}`;
    const external = await callExternalAiProvider(providerId, sysPrompt, [], prompt);
    if (!external) {
      res.status(400).json({ error: 'Selected external AI provider is not configured.' });
      return;
    }
    res.json({ summary: external.text, providerUsed: external.providerLabel });
  } catch (err) {
    console.warn('External AI tree narration failed:', err);
    res.status(502).json({ error: 'External AI provider did not respond.' });
  }
});

app.post('/api/ai/chat-external', async (req, res) => {
  if (!requireAiAccess(req, res)) return;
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
    console.warn('External AI chat proxy failed:', err);
    res.status(502).json({ error: 'External AI provider did not respond.' });
  }
});

// ============================================================================
// 5. Pinned game data. Live league listing needs the service:leagues scope, which this app does not request.
// ============================================================================
app.get('/api/game-data/meta', (_req, res) => {
  try {
    const bundle = JSON.parse(readFileSync(path.resolve('public/game-data/poe2-bundle.json'), 'utf8')) as {
      patchVersion?: string;
      bundleVersion?: string;
      sourceNote?: string;
      passiveTree?: unknown;
    };
    res.json({
      syncedLive: false,
      patchVersion: bundle.patchVersion || null,
      bundleVersion: bundle.bundleVersion || null,
      passiveTree: bundle.passiveTree || null,
      note: bundle.sourceNote || 'Pinned local game data. Live leagues were not requested.',
    });
  } catch (err) {
    console.warn('Game data bundle missing:', err);
    res.status(500).json({ error: 'Pinned game data bundle is missing.' });
  }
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

  app.listen(port, '0.0.0.0', () => {
    console.log(`Path Of Mastery server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
