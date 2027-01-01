import type { AiProviderInfo, BuildMetrics, ChatMessage, Poe2Build } from '../src/types/poe2.ts';

export function listConfiguredAiProviders(): AiProviderInfo[] {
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
      configured: Boolean(process.env['OLLAMA_BASE_URL']),
      envVarHint: 'OLLAMA_BASE_URL',
    },
    {
      id: 'custom',
      label: 'Custom OpenAI-Compatible',
      model: process.env['CUSTOM_AI_MODEL'] || 'Not set',
      configured: Boolean(
        process.env['CUSTOM_AI_BASE_URL'] &&
          process.env['CUSTOM_AI_API_KEY'] &&
          process.env['CUSTOM_AI_MODEL'],
      ),
      envVarHint: 'CUSTOM_AI_BASE_URL + CUSTOM_AI_API_KEY + CUSTOM_AI_MODEL',
    },
  ];
  return providers;
}

export function buildSystemPromptForPoe2(build: Poe2Build, metrics: BuildMetrics): string {
  const gearSummary = build.items
    .map((it) => `- ${it.slot}: ${it.name} (${it.baseType}, ${it.rarity}) | ${it.explicits.slice(0, 4).join('; ')}`)
    .join('\n');

  const skillSummary = build.skills
    .map(
      (sk) =>
        `- ${sk.gemName} Lv.${sk.gemLevel} (${sk.category}, ${sk.weaponSet}${sk.spiritCost ? `, ${sk.spiritCost} Spirit` : ''}) -> Supports: ${sk.supports.map((s) => s.name).join(', ')}`,
    )
    .join('\n');

  const allocatedPassives = build.passiveNodes
    .filter((n) => n.allocated)
    .map((n) => `${n.name} (${n.weaponSet})`)
    .join(', ');

  return `You are an expert Path of Exile 2 (Patch 0.2.x / Dawn of the Hunt) build advisor inside Path Of Mastery.
CRITICAL RULES:
- Use Path of Exile 2 mechanics ONLY (Spirit reservations, direct Support Gem sockets in Skill Gems with unique-per-build rule, Dual Weapon Set passive specialization, Dodge Roll i-frames, Armour Break, Heavy Stun/Freeze/Electrocute thresholds, Runes & Soul Cores).
- NEVER reference Path of Building (PoB) or PoE 1 armour link mechanics.
- Tailor every recommendation strictly to the player's stated Playstyle Profile.
- Be concise, structured, and concrete with exact item affixes, Rune/Soul Core sockets, and passive node names.

ACTIVE CHARACTER:
- Name: ${build.characterName} | Class: ${build.className} (${build.ascendancy}) | Level: ${build.level} | League: ${build.league}
- Stats: Life ${metrics.life}, ES ${metrics.energyShield}, Mana ${metrics.mana}, EHP ${metrics.effectiveHp}, Est. DPS ${metrics.primaryDps > 0 ? metrics.primaryDps : 'Not reported'}
- Spirit: ${metrics.spiritReserved}/${metrics.spiritTotal} (${metrics.spiritAvailable} available)
- Resistances: Fire ${metrics.resistances.fire}%, Cold ${metrics.resistances.cold}%, Lightning ${metrics.resistances.lightning}%, Chaos ${metrics.resistances.chaos}%
- Amulet Anoint: ${build.anointName || 'None'}
- Weaknesses detected: ${metrics.weaknesses.join('; ') || 'None critical'}

PLAYSTYLE PROFILE:
- Archetype: ${build.playstyle.archetype}
- Content Focus: ${build.playstyle.contentFocus}
- Budget Tier: ${build.playstyle.budgetTier}
- Weights: Bossing ${build.playstyle.bossingWeight}/100, Defense ${build.playstyle.defenseWeight}/100, Combo Tolerance ${build.playstyle.comboTolerance}/100
- Player Notes: ${build.playstyle.notes}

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
      const parsed = new URL(process.env['OLLAMA_BASE_URL']);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Invalid OLLAMA_BASE_URL protocol');
      }
      if (parsed.hostname === '169.254.169.254' || parsed.hostname === 'metadata.google.internal') {
        throw new Error('Blocked metadata endpoint');
      }
      const baseUrl = parsed.toString().replace(/\/+$/, '');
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
      const parsed = new URL(process.env['CUSTOM_AI_BASE_URL']);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Invalid CUSTOM_AI_BASE_URL protocol');
      }
      if (parsed.hostname === '169.254.169.254' || parsed.hostname === 'metadata.google.internal') {
        throw new Error('Blocked metadata endpoint');
      }
      const baseUrl = parsed.toString().replace(/\/+$/, '');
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
