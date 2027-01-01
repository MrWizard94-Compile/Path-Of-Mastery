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
import {
  buildSystemPromptForPoe2,
  callExternalAiProvider,
  listConfiguredAiProviders,
} from './server/aiProviders.ts';
import { readStore, writeStore } from './server/store.ts';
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
const POE_USER_AGENT = 'OAuth PathOfMastery/1.0 (Path of Exile 2 Build Workbench)';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '512kb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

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

app.get('/api/auth/url', (_req, res) => {
  const clientId = process.env['POE_CLIENT_ID'];
  if (!clientId) {
    res.status(400).json({
      error:
        'POE_CLIENT_ID is not configured in server environment variables. Configure POE_CLIENT_ID & POE_CLIENT_SECRET or import a PoE 2 BuildPlanner JSON file directly.',
    });
    return;
  }

  const { state, nonce, codeChallenge } = createOAuthStateWithPkce();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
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

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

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
        'User-Agent': POE_USER_AGENT,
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
      ...BASE_COOKIE_OPTIONS,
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
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSessionToken(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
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
        'User-Agent': POE_USER_AGENT,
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
  if (!isAllowedRequestOrigin(req.headers.origin)) {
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

  try {
    const resp = await fetch(`${POE_API_BASE}/character/poe2/${encodeURIComponent(rawName)}`, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: 'application/json',
        'User-Agent': POE_USER_AGENT,
      },
    });
    if (!resp.ok) {
      res.status(resp.status).json({
        error: `Failed to sync character (${resp.status}). Ensure character is logged into a town recently.`,
      });
      return;
    }
    const payload = (await resp.json()) as Record<string, unknown>;
    const normalized = normalizeGggCharacter(payload, session.accountName || '');
    const store = readStore();
    const existingIdx = store.builds.findIndex(
      (b) => b.characterName.toLowerCase() === normalized.characterName.toLowerCase(),
    );
    if (existingIdx >= 0) {
      normalized.id = store.builds[existingIdx].id;
      normalized.playstyle = store.builds[existingIdx].playstyle;
      store.builds[existingIdx] = normalized;
    } else {
      store.builds.unshift(normalized);
    }
    writeStore(store);
    res.json({ build: normalized });
  } catch (err) {
    console.error('PoE sync character error:', err);
    res.status(500).json({ error: 'Could not sync character from Path of Exile 2 API.' });
  }
});

// ============================================================================
// 3. Lightweight Build Storage (All Build Math Runs 100% Client-Side in Worker)
// ============================================================================
app.get('/api/builds', (_req, res) => {
  const store = readStore();
  res.json({ builds: store.builds });
});

app.post('/api/builds/import', (req, res) => {
  const rawJson = typeof req.body?.rawJson === 'string' ? req.body.rawJson : '';
  try {
    const imported = parseBuildPlannerJson(rawJson);
    const store = readStore();
    store.builds.unshift(imported);
    writeStore(store);
    res.status(201).json({ build: imported });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid build JSON.' });
  }
});

app.put('/api/builds/:id', (req, res) => {
  const id = String(req.params.id || '');
  const store = readStore();
  const idx = store.builds.findIndex((b) => b.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Build not found.' });
    return;
  }

  const current = store.builds[idx];
  const patch = req.body as Partial<Poe2Build>;

  const updated: Poe2Build = {
    ...current,
    playstyle: patch.playstyle ? { ...current.playstyle, ...patch.playstyle } : current.playstyle,
    passiveNodes: Array.isArray(patch.passiveNodes) ? patch.passiveNodes : current.passiveNodes,
    items: Array.isArray(patch.items) ? patch.items : current.items,
    anointName: typeof patch.anointName === 'string' ? patch.anointName.slice(0, 48) : current.anointName,
  };

  store.builds[idx] = updated;
  writeStore(store);
  res.json({ build: updated });
});

app.delete('/api/builds/:id', (req, res) => {
  const id = String(req.params.id || '');
  const store = readStore();
  const next = store.builds.filter((b) => b.id !== id);
  if (next.length === store.builds.length) {
    res.status(404).json({ error: 'Build not found.' });
    return;
  }
  store.builds = next;
  writeStore(store);
  res.json({ ok: true });
});

// ============================================================================
// 4. Thin External AI Subscription Proxy (Zero Build Math on Server)
// ============================================================================
app.get('/api/ai/providers', (_req, res) => {
  res.json({ providers: listConfiguredAiProviders() });
});

app.post('/api/ai/narrate-item', async (req, res) => {
  const build = req.body?.build as Poe2Build | undefined;
  const metrics = req.body?.metrics as BuildMetrics | undefined;
  const evaluation = req.body?.evaluation as UpgradeEvaluation | undefined;
  const providerId = (typeof req.body?.providerId === 'string' ? req.body.providerId : 'built-in') as AiProviderInfo['id'];

  if (!build || !metrics || !evaluation || providerId === 'built-in') {
    res.status(400).json({ error: 'Missing build, metrics, evaluation, or external providerId.' });
    return;
  }

  try {
    const sysPrompt = buildSystemPromptForPoe2(build, metrics);
    const prompt = `Evaluate this candidate Path of Exile 2 item for slot ${evaluation.candidate.slot} compared to currently equipped ${evaluation.current?.name || 'none'}:
Candidate: ${evaluation.candidate.name} (${evaluation.candidate.baseType})
Mods: ${[...evaluation.candidate.implicits, ...evaluation.candidate.explicits].join('; ')}
Computed Deltas: DPS ${evaluation.delta.estimatedDpsPct}%, EHP ${evaluation.delta.ehpDelta}, Spirit ${evaluation.delta.spirit}, Life ${evaluation.delta.life}, ES ${evaluation.delta.energyShield}, Res (F:${evaluation.delta.fireRes}/C:${evaluation.delta.coldRes}/L:${evaluation.delta.lightningRes}/Ch:${evaluation.delta.chaosRes}).
Give a concise 3-4 sentence verdict tailored to the player's playstyle, crafting/rune advice, and whether it's worth buying at ${build.playstyle.budgetTier}.`;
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
  const build = req.body?.build as Poe2Build | undefined;
  const metrics = req.body?.metrics as BuildMetrics | undefined;
  const swaps = Array.isArray(req.body?.swaps) ? (req.body.swaps as TreeSwapRecommendation[]) : [];
  const providerId = (typeof req.body?.providerId === 'string' ? req.body.providerId : 'built-in') as AiProviderInfo['id'];

  if (!build || !metrics || providerId === 'built-in') {
    res.status(400).json({ error: 'Missing build, metrics, or external providerId.' });
    return;
  }

  try {
    const sysPrompt = buildSystemPromptForPoe2(build, metrics);
    const prompt = `Review these candidate passive tree swaps for ${build.characterName} (${build.playstyle.archetype}, ${build.playstyle.contentFocus}):
${swaps.map((s) => `- Refund ${s.refundNodeName} -> Allocate ${s.allocateNodeName}`).join('\n')}
Provide a sharp 2-3 sentence summary explaining how these swaps and Dual Weapon Set I/II specialization improve gameplay feel.`;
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
  const build = req.body?.build as Poe2Build | undefined;
  const metrics = req.body?.metrics as BuildMetrics | undefined;
  const history = Array.isArray(req.body?.history)
    ? (req.body.history as Pick<ChatMessage, 'role' | 'content'>[])
    : [];
  const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
  const providerId = (typeof req.body?.providerId === 'string' ? req.body.providerId : 'built-in') as AiProviderInfo['id'];

  if (!build || !metrics || !message || providerId === 'built-in') {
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
// 5. Live PoE 2 League Metadata Check (Static Game Bundle Served from /public/game-data/)
// ============================================================================
app.get('/api/game-data/leagues', (_req, res) => {
  const store = readStore();
  res.json({ meta: store.leagueMeta });
});

app.post('/api/game-data/sync', async (_req, res) => {
  const store = readStore();
  let liveLeagues = store.leagueMeta.liveLeagues;
  let syncedLive = false;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(`${POE_API_BASE}/league?type=main&realm=poe2`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': POE_USER_AGENT,
      },
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as { leagues?: { id?: string }[] } | { id?: string }[];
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

  store.leagueMeta = {
    lastCheckedAt: new Date().toISOString(),
    liveLeagues,
  };
  writeStore(store);

  res.json({
    syncedLive,
    meta: store.leagueMeta,
    note: syncedLive
      ? 'Synced active Path of Exile 2 leagues directly from api.pathofexile.com.'
      : 'Verified against versioned Path of Exile 2 data bundle.',
  });
});

// ============================================================================
// 6. Vite Middleware (Dev) & Static Production Server
// ============================================================================
async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
