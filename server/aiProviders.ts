import type { AiProviderInfo, BuildMetrics, ChatMessage, Poe2Build } from '../src/types/poe2.ts';

export function validateProviderBaseUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    // Block cloud instance metadata endpoints & IPv4/IPv6 link-local ranges
    if (
      host === 'metadata' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.internal') ||
      host.startsWith('169.254.') ||
      host.startsWith('::ffff:169.254.') ||
      host.startsWith('::ffff:a9fe:') ||
      host === 'fd00:ec2::254' ||
      host.startsWith('fe80:')
    ) {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function listConfiguredAiProviders(): AiProviderInfo[] {
  const validOllamaUrl = validateProviderBaseUrl(process.env['OLLAMA_BASE_URL']);
  const validCustomUrl = validateProviderBaseUrl(process.env['CUSTOM_AI_BASE_URL']);
  const providers: AiProviderInfo[] = [
    {
      id: 'built-in',
      label: 'Built-in PoE 2 Engine',
      model: 'Deterministic Theorycraft',
      configured: true,
      envVarHint: 'Always ready (zero external keys)',
    },
    {
      id: 'openai',
      label: 'OpenAI (ChatGPT API)',
      model: process.env['OPENAI_MODEL'] || 'gpt-4o',
      configured: Boolean(process.env['OPENAI_API_KEY']),
      envVarHint: 'OPENAI_API_KEY',
    },
    {
      id: 'anthropic',
      label: 'Anthropic (Claude)',
      model: process.env['ANTHROPIC_MODEL'] || 'claude-sonnet-4-20250514',
      configured: Boolean(process.env['ANTHROPIC_API_KEY']),
      envVarHint: 'ANTHROPIC_API_KEY',
    },
    {
      id: 'openrouter',
      label: 'OpenRouter',
      model: process.env['OPENROUTER_MODEL'] || 'anthropic/claude-sonnet-4',
      configured: Boolean(process.env['OPENROUTER_API_KEY']),
      envVarHint: 'OPENROUTER_API_KEY',
    },
    {
      id: 'ollama',
      label: 'Local Ollama',
      model: process.env['OLLAMA_MODEL'] || 'llama3.3',
      configured: Boolean(validOllamaUrl),
      envVarHint: 'OLLAMA_BASE_URL',
    },
    {
      id: 'custom',
      label: 'Custom OpenAI-Compatible',
      model: process.env['CUSTOM_AI_MODEL'] || 'Not set',
      configured: Boolean(
        validCustomUrl &&
          process.env['CUSTOM_AI_API_KEY'] &&
          process.env['CUSTOM_AI_MODEL'],
      ),
      envVarHint: 'CUSTOM_AI_BASE_URL + CUSTOM_AI_API_KEY + CUSTOM_AI_MODEL',
    },
  ];
  return providers;
}

export function buildSystemPromptForPoe2(build: Poe2Build, metrics: BuildMetrics): string {
  const safeItems = Array.isArray(build?.items) ? build.items.slice(0, 20) : [];
  const safeSkills = Array.isArray(build?.skills) ? build.skills.slice(0, 16) : [];
  const safePassives = Array.isArray(build?.passiveNodes) ? build.passiveNodes.slice(0, 2500) : [];
  const res = metrics?.resistances ?? { fire: 0, cold: 0, lightning: 0, chaos: 0 };
  const weaknesses = Array.isArray(metrics?.weaknesses) ? metrics.weaknesses.slice(0, 10) : [];
  const ps = build?.playstyle ?? {
    archetype: 'One-Button Mapper',
    contentFocus: 'Waystone T15+ Mapping',
    budgetTier: 'Mid-Game (1–10 Div)',
    bossingWeight: 50,
    defenseWeight: 50,
    comboTolerance: 50,
    notes: '',
  };

  const gearSummary = safeItems
    .map((it) => {
      const mods = Array.isArray(it?.explicits) ? it.explicits.slice(0, 4).join('; ') : '';
      return `- ${String(it?.slot || 'Slot')}: ${String(it?.name || 'Item')} (${String(it?.baseType || '')}, ${String(it?.rarity || 'Rare')}) | ${mods}`;
    })
    .join('\n');

  const skillSummary = safeSkills
    .map((sk) => {
      const supports = Array.isArray(sk?.supports)
        ? sk.supports.slice(0, 6).map((s) => String(s?.name || '')).filter(Boolean).join(', ')
        : '';
      return `- ${String(sk?.gemName || 'Skill')} Lv.${Number(sk?.gemLevel || 0)} (${String(sk?.category || 'Active')}, ${String(sk?.weaponSet || 'Both')}${sk?.spiritCost ? `, ${sk.spiritCost} Spirit` : ''}) -> Supports: ${supports}`;
    })
    .join('\n');

  const allocatedPassives = safePassives
    .filter((n) => n?.allocated)
    .slice(0, 120)
    .map((n) => `${String(n.name || '')} (${String(n.weaponSet || 'Shared')})`)
    .join(', ');

  return `You are an expert Path of Exile 2 (patch 1.0.1) build advisor inside Path of Mastery.
CRITICAL RULES:
- Use Path of Exile 2 mechanics only.
- Do not invent skill DPS, effective HP, anoint recipes, or resistance caps. The numbers below are partial.
- Life, when present, is 28 at level 1 before Strength, +12 per level-up, +2 per Strength, plus flat life. Mana total is not calculated.
- Resistance numbers are gear and passive bonuses only. Difficulty penalties are not included.
- If a figure is missing, say it was not calculated.
- Be concise. Do not tell the player a number you were not given.

ACTIVE CHARACTER:
- Name: ${String(build?.characterName || 'Unknown')} | Class: ${String(build?.className || '')} (${String(build?.ascendancy || '')}) | Level: ${Number(build?.level || 0)} | League: ${String(build?.league || '')}
- Life: ${metrics?.life == null ? 'not calculated' : Number(metrics.life)} | Energy Shield: ${Number(metrics?.energyShield || 0)} | Mana total: not calculated | Effective HP: not calculated | Skill DPS: not calculated
- Reported skill DPS from the import, if any: ${metrics?.reportedSkillDps == null ? 'none' : Number(metrics.reportedSkillDps)}
- Main-hand weapon panel DPS: ${metrics?.mainHandPanelDps == null ? 'not on the item' : Number(metrics.mainHandPanelDps)}
- Spirit: ${Number(metrics?.spiritReserved || 0)}/${Number(metrics?.spiritTotal || 0)} (${Number(metrics?.spiritAvailable || 0)} available). ${String(metrics?.spiritNote || '')}
- Resistance bonuses: Fire ${Number(res.fire || 0)}%, Cold ${Number(res.cold || 0)}%, Lightning ${Number(res.lightning || 0)}%, Chaos ${Number(res.chaos || 0)}%. ${String(metrics?.resistanceNote || '')}
- Amulet Anoint: ${String(build?.anointName || 'None')}
- Notes: ${weaknesses.join('; ') || 'None'}

PLAYSTYLE PROFILE:
- Archetype: ${ps.archetype}
- Content Focus: ${ps.contentFocus}
- Budget Tier: ${ps.budgetTier}
- Weights: Bossing ${Number(ps.bossingWeight ?? 50)}/100, Defense ${Number(ps.defenseWeight ?? 50)}/100, Combo Tolerance ${Number(ps.comboTolerance ?? 50)}/100
- Player Notes: ${String(ps.notes || '').slice(0, 1000)}

EQUIPPED GEAR:
${gearSummary}

SKILL GEMS:
${skillSummary}

ALLOCATED PASSIVES:
${allocatedPassives}`;
}

interface ProviderCallResult {
  text: string;
  providerLabel: string;
}

export async function callExternalAiProvider(
  providerId: AiProviderInfo['id'],
  systemPrompt: string,
  history: Pick<ChatMessage, 'role' | 'content'>[],
  userPrompt: string,
): Promise<ProviderCallResult | null> {
  if (providerId === 'built-in') return null;

  const messages = [
    ...history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user' as const, content: userPrompt },
  ];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    if (providerId === 'openai' && process.env['OPENAI_API_KEY']) {
      const model = process.env['OPENAI_MODEL'] || 'gpt-4o';
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${process.env['OPENAI_API_KEY']}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
        }),
      });
      if (!resp.ok) throw new Error(`OpenAI returned ${resp.status}`);
      const data = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (text) return { text, providerLabel: `OpenAI (${model})` };
    }

    if (providerId === 'anthropic' && process.env['ANTHROPIC_API_KEY']) {
      const model = process.env['ANTHROPIC_MODEL'] || 'claude-sonnet-4-20250514';
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'x-api-key': process.env['ANTHROPIC_API_KEY'],
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          system: systemPrompt,
          messages,
        }),
      });
      if (!resp.ok) throw new Error(`Anthropic returned ${resp.status}`);
      const data = (await resp.json()) as { content?: { type: string; text?: string }[] };
      const text = data.content?.find((b) => b.type === 'text')?.text?.trim();
      if (text) return { text, providerLabel: `Anthropic (${model})` };
    }

    if (providerId === 'openrouter' && process.env['OPENROUTER_API_KEY']) {
      const model = process.env['OPENROUTER_MODEL'] || 'anthropic/claude-sonnet-4';
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${process.env['OPENROUTER_API_KEY']}`,
          'Content-Type': 'application/json',
          'X-Title': 'Path Of Mastery PoE 2 Workbench',
        },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
        }),
      });
      if (!resp.ok) throw new Error(`OpenRouter returned ${resp.status}`);
      const data = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (text) return { text, providerLabel: `OpenRouter (${model})` };
    }

    if (providerId === 'ollama' && process.env['OLLAMA_BASE_URL']) {
      const baseUrl = validateProviderBaseUrl(process.env['OLLAMA_BASE_URL']);
      if (!baseUrl) {
        throw new Error('Blocked or invalid OLLAMA_BASE_URL endpoint');
      }
      const model = process.env['OLLAMA_MODEL'] || 'llama3.3';
      const resp = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
        }),
      });
      if (!resp.ok) throw new Error(`Ollama returned ${resp.status}`);
      const data = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (text) return { text, providerLabel: `Ollama (${model})` };
    }

    if (
      providerId === 'custom' &&
      process.env['CUSTOM_AI_BASE_URL'] &&
      process.env['CUSTOM_AI_API_KEY'] &&
      process.env['CUSTOM_AI_MODEL']
    ) {
      const baseUrl = validateProviderBaseUrl(process.env['CUSTOM_AI_BASE_URL']);
      if (!baseUrl) {
        throw new Error('Blocked or invalid CUSTOM_AI_BASE_URL endpoint');
      }
      const model = process.env['CUSTOM_AI_MODEL'];
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${process.env['CUSTOM_AI_API_KEY']}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
        }),
      });
      if (!resp.ok) throw new Error(`Custom provider returned ${resp.status}`);
      const data = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (text) return { text, providerLabel: `Custom AI (${model})` };
    }

    return null;
  } finally {
    clearTimeout(timeout);
  }
}
