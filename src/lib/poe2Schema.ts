import type { ItemSlot, PassiveNode, Poe2Build, PoeItem, SkillSetup } from '../types/poe2';
import { EMBLEM_URLS, emptyStats } from '../data/seedBuilds';
import { extractStatsFromModLines } from './itemParser';

function pickEmblem(className: string, ascendancy: string): string {
  const key = `${className} ${ascendancy}`.toLowerCase();
  if (key.includes('warrior') || key.includes('titan') || key.includes('warbringer') || key.includes('kitava')) {
    return EMBLEM_URLS.titan;
  }
  if (key.includes('ranger') || key.includes('deadeye') || key.includes('huntress') || key.includes('pathfinder')) {
    return EMBLEM_URLS.deadeye;
  }
  return EMBLEM_URLS.stormweaver;
}

function buildDefaultConstellation(className: string, allocatedCount: number): PassiveNode[] {
  return [
    { id: 'imp-n0', name: `${className} Origin`, kind: 'Start', x: 340, y: 260, allocated: true, weaponSet: 'Shared', category: 'Utility', stats: ['+10 Core Attribute'], connections: ['imp-n1', 'imp-n2', 'imp-n3'], pointCost: 1 },
    { id: 'imp-n1', name: 'Core Damage Wheel', kind: 'Notable', x: 230, y: 185, allocated: true, weaponSet: 'Shared', category: 'Offense', stats: ['36% increased Primary Damage', '8% increased Speed'], connections: ['imp-n0', 'imp-n4'], pointCost: 4 },
    { id: 'imp-n2', name: 'Defensive Bastion', kind: 'Notable', x: 450, y: 185, allocated: true, weaponSet: 'Shared', category: 'Defense', stats: ['45% increased Defences', '+20% to Elemental Resistances'], connections: ['imp-n0', 'imp-n5'], pointCost: 4 },
    { id: 'imp-n3', name: 'Ascendancy Core', kind: 'Ascendancy', x: 340, y: 370, allocated: true, weaponSet: 'Shared', category: 'Utility', stats: ['Primary Ascendancy Keystone Active'], connections: ['imp-n0', 'imp-n6'], pointCost: 2 },
    { id: 'imp-n4', name: 'Ailment & Crit Focus', kind: 'Notable', x: 140, y: 120, allocated: allocatedCount > 15, weaponSet: 'Set I', category: 'Crit', stats: ['35% increased Critical Hit Chance', '25% increased Ailment Magnitude'], connections: ['imp-n1'], pointCost: 3 },
    { id: 'imp-n5', name: 'Endgame Threshold Ward', kind: 'Notable', x: 545, y: 120, allocated: false, weaponSet: 'Shared', category: 'Defense', stats: ['+2% Maximum Elemental Resistances', '50% increased Stun Threshold'], connections: ['imp-n2'], pointCost: 4 },
    { id: 'imp-n6', name: 'Weapon Set II Boss Spec', kind: 'Notable', x: 465, y: 410, allocated: false, weaponSet: 'Set II', category: 'Offense', stats: ['20% increased Effect of Curses & Exposure on Bosses'], connections: ['imp-n3'], pointCost: 3 },
  ];
}

/**
 * Parses Path of Exile 2's native BuildPlanner JSON format (Documents/My Games/Path of Exile 2/BuildPlanner/*.json)
 * or ExileForge exported build JSON. Explicitly rejects Path of Building (PoB) XML/Base64 strings.
 */
export function parseBuildPlannerJson(rawJson: string): Poe2Build {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    throw new Error('Paste a Path of Exile 2 BuildPlanner JSON payload before importing.');
  }
  if (/^eJx|^<PathOfBuilding/i.test(trimmed)) {
    throw new Error('Path of Building (PoB) codes are not used here. Please import via Official PoE 2 API Sync or native PoE 2 BuildPlanner JSON.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new Error('Invalid JSON syntax. Paste valid Path of Exile 2 BuildPlanner JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Build payload must be a JSON object.');
  }

  // Support both native PoE 2 BuildPlanner JSON keys and ExileForge exported schema
  const characterName = String(parsed.characterName || parsed.name || 'Imported_Exile').slice(0, 48);
  const className = String(parsed.className || parsed.class || 'Sorceress').slice(0, 32);
  const ascendancy = String(parsed.ascendancy || className).slice(0, 32);
  const level = Math.min(100, Math.max(1, Number(parsed.level) || 85));
  const league = String(parsed.league || 'Dawn of the Hunt').slice(0, 40);
  const accountName = String(parsed.accountName || 'Local BuildPlanner').slice(0, 48);

  const rawItems = Array.isArray(parsed.items)
    ? parsed.items
    : parsed.inventory_slots && typeof parsed.inventory_slots === 'object'
      ? Object.entries(parsed.inventory_slots as Record<string, Record<string, unknown>>).map(([slot, val]) => ({
          slot,
          ...val,
        }))
      : [];

  const items: PoeItem[] = rawItems.map((entry: Record<string, unknown>, idx: number) => {
    const implicits = Array.isArray(entry.implicits) ? entry.implicits.map(String) : [];
    const explicits = Array.isArray(entry.explicits)
      ? entry.explicits.map(String)
      : Array.isArray(entry.mods)
        ? entry.mods.map(String)
        : [];
    const stats =
      entry.stats && typeof entry.stats === 'object'
        ? emptyStats(entry.stats as Partial<ReturnType<typeof emptyStats>>)
        : extractStatsFromModLines([...implicits, ...explicits]);

    return {
      id: String(entry.id || `imp-item-${idx}`),
      slot: (String(entry.slot || 'MainHand') as ItemSlot),
      name: String(entry.name || entry.baseType || `Equipped Item ${idx + 1}`).slice(0, 64),
      baseType: String(entry.baseType || entry.base || 'Rare Base').slice(0, 64),
      rarity: (['Normal', 'Magic', 'Rare', 'Unique'].includes(String(entry.rarity))
        ? String(entry.rarity)
        : 'Rare') as PoeItem['rarity'],
      itemLevel: Number(entry.itemLevel) || 80,
      implicits,
      explicits,
      stats,
    };
  });

  const rawSkills = Array.isArray(parsed.skills) ? parsed.skills : [];
  const skills: SkillSetup[] = rawSkills.map((s: Record<string, unknown>, idx: number) => ({
    id: String(s.id || `imp-skill-${idx}`),
    gemName: String(s.gemName || s.name || `Skill ${idx + 1}`).slice(0, 48),
    gemLevel: Number(s.gemLevel || s.level) || 19,
    quality: Number(s.quality) || 0,
    category: s.category === 'Spirit' ? 'Spirit' : 'Active',
    weaponSet: s.weaponSet === 'Set I' || s.weaponSet === 'Set II' ? s.weaponSet : 'Both',
    spiritCost: Number(s.spiritCost) || 0,
    manaCost: Number(s.manaCost) || 40,
    estimatedDps: Number(s.estimatedDps) || (s.category === 'Spirit' ? 0 : 95000),
    tags: Array.isArray(s.tags) ? s.tags.map(String) : ['Skill'],
    supports: Array.isArray(s.supports)
      ? s.supports.map((sup: unknown) =>
          typeof sup === 'string'
            ? { name: sup, tag: 'Support', manaMultiplier: 110, effectSummary: 'Socketed Support Gem' }
            : {
                name: String((sup as Record<string, unknown>).name || 'Support'),
                tag: String((sup as Record<string, unknown>).tag || 'Support'),
                manaMultiplier: Number((sup as Record<string, unknown>).manaMultiplier) || 110,
                effectSummary: String((sup as Record<string, unknown>).effectSummary || 'Socketed Support Gem'),
              },
        )
      : [],
  }));

  const passiveNodes: PassiveNode[] = Array.isArray(parsed.passiveNodes)
    ? (parsed.passiveNodes as PassiveNode[])
    : buildDefaultConstellation(className, Array.isArray(parsed.passives) ? parsed.passives.length : 18);

  return {
    id: `build-import-${Date.now()}`,
    characterName,
    accountName,
    league,
    className,
    ascendancy,
    level,
    source: 'BuildPlanner JSON',
    lastSyncedAt: new Date().toISOString(),
    emblemUrl: pickEmblem(className, ascendancy),
    baseAttributes: {
      strength: Number((parsed.baseAttributes as Record<string, unknown> | undefined)?.strength) || 60,
      dexterity: Number((parsed.baseAttributes as Record<string, unknown> | undefined)?.dexterity) || 60,
      intelligence: Number((parsed.baseAttributes as Record<string, unknown> | undefined)?.intelligence) || 60,
    },
    baseSpirit: Number(parsed.baseSpirit) || 100,
    anointName: String(parsed.anointName || 'Unassigned'),
    items,
    skills,
    passiveNodes,
    playstyle: {
      archetype: 'One-Button Mapper',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'Mid-Game (1–10 Div)',
      bossingWeight: 50,
      defenseWeight: 55,
      comboTolerance: 45,
      notes: 'Imported from native Path of Exile 2 BuildPlanner JSON.',
    },
  };
}

/**
 * Normalizes a live GGG Official Path of Exile 2 API character payload (`GET /character/poe2/<name>`)
 * into ExileForge's internal Poe2Build structure.
 */
export function normalizeGggCharacter(payload: Record<string, unknown>, accountName = 'PoE 2 Account'): Poe2Build {
  const char = (payload.character && typeof payload.character === 'object'
    ? payload.character
    : payload) as Record<string, unknown>;

  const name = String(char.name || 'Synced_Exile');
  const className = String(char.class || 'Sorceress');
  const ascendancy = String(char.ascendancyClass || char.class || 'Stormweaver');
  const level = Math.min(100, Math.max(1, Number(char.level) || 80));
  const league = String(char.league || 'Standard');

  const gggSlotMap: Record<string, ItemSlot> = {
    Weapon: 'MainHand',
    Offhand: 'OffHand',
    Weapon2: 'WeaponSet2Main',
    Offhand2: 'WeaponSet2Off',
    Helm: 'Helmet',
    BodyArmour: 'BodyArmour',
    Gloves: 'Gloves',
    Boots: 'Boots',
    Amulet: 'Amulet',
    Ring: 'Ring1',
    Ring2: 'Ring2',
    Belt: 'Belt',
  };

  const equipment = Array.isArray(char.equipment) ? (char.equipment as Record<string, unknown>[]) : [];
  const items: PoeItem[] = equipment
    .filter((it) => typeof it.inventoryId === 'string' && gggSlotMap[it.inventoryId])
    .map((it, idx) => {
      const implicits = Array.isArray(it.implicitMods) ? it.implicitMods.map(String) : [];
      const explicits = Array.isArray(it.explicitMods) ? it.explicitMods.map(String) : [];
      const runes = Array.isArray(it.runeMods) ? it.runeMods.map(String) : undefined;
      const frame = Number(it.frameType);
      const rarity: PoeItem['rarity'] = frame === 3 ? 'Unique' : frame === 2 ? 'Rare' : frame === 1 ? 'Magic' : 'Normal';

      return {
        id: String(it.id || `ggg-item-${idx}`),
        slot: gggSlotMap[String(it.inventoryId)],
        name: String(it.name || it.typeLine || 'Equipped Item'),
        baseType: String(it.baseType || it.typeLine || 'Unknown Base'),
        rarity,
        itemLevel: Number(it.ilvl) || level,
        runes,
        implicits,
        explicits,
        stats: extractStatsFromModLines([...implicits, ...explicits, ...(runes || [])]),
      };
    });

  const skills: SkillSetup[] = [];
  const rawSkills = Array.isArray(char.skills) ? (char.skills as Record<string, unknown>[]) : [];
  rawSkills.forEach((sk, idx) => {
    const gemName = String(sk.typeLine || sk.baseType || `Skill ${idx + 1}`);
    const socketed = Array.isArray(sk.socketedItems) ? (sk.socketedItems as Record<string, unknown>[]) : [];
    skills.push({
      id: `ggg-skill-${idx}`,
      gemName,
      gemLevel: Number(sk.level) || 19,
      quality: Number(sk.quality) || 0,
      category: /archmage|herald|grim feast|wind dancer|scavenged|cast on/i.test(gemName) ? 'Spirit' : 'Active',
      weaponSet: 'Both',
      spiritCost: /archmage/i.test(gemName) ? 100 : /herald|grim feast|wind dancer|scavenged/i.test(gemName) ? 30 : 0,
      manaCost: 45,
      estimatedDps: 110000,
      tags: ['Synced'],
      supports: socketed.map((sup) => ({
        name: String(sup.typeLine || sup.baseType || 'Support'),
        tag: 'Support',
        manaMultiplier: 110,
        effectSummary: 'Synced Support Gem',
      })),
    });
  });

  const passivesObj = char.passives as Record<string, unknown> | undefined;
  const hashCount = Array.isArray(passivesObj?.hashes) ? passivesObj.hashes.length : 24;

  return {
    id: `ggg-${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now()}`,
    characterName: name,
    accountName,
    league,
    className,
    ascendancy,
    level,
    source: 'GGG API Sync',
    lastSyncedAt: new Date().toISOString(),
    emblemUrl: pickEmblem(className, ascendancy),
    baseAttributes: { strength: 75, dexterity: 75, intelligence: 75 },
    baseSpirit: 100,
    anointName: 'Synced Anoint',
    items,
    skills,
    passiveNodes: buildDefaultConstellation(className, hashCount),
    playstyle: {
      archetype: 'One-Button Mapper',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'Mid-Game (1–10 Div)',
      bossingWeight: 50,
      defenseWeight: 55,
      comboTolerance: 50,
      notes: 'Synced directly from the official Path of Exile 2 API.',
    },
  };
}
