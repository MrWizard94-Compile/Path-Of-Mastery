import type { ItemSlot, PassiveAllocation, PassiveNode, Poe2Build, PoeItem, SkillSetup } from '../types/poe2.ts';
import { EMBLEM_URLS, emptyStats } from './stats.ts';
import { extractStatsFromModLines } from './itemParser.ts';
import { applyPassiveTree, type PassiveTreeFile } from './passiveTree.ts';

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

function extractAnointFromItems(items: PoeItem[]): string {
  const amulet = items.find((i) => i.slot === 'Amulet');
  if (!amulet) return '';
  for (const line of [...amulet.implicits, ...amulet.explicits]) {
    const match = line.match(/^Allocates\s+(.+)$/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return '';
}

function parseFiniteNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function readIdList(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => Number(entry))
    .filter((entry) => Number.isInteger(entry) && entry >= 0)
    .slice(0, 2500);
}

export function readPassiveAllocation(value: unknown): PassiveAllocation | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const specs = (raw.specialisations && typeof raw.specialisations === 'object'
    ? raw.specialisations
    : {}) as Record<string, unknown>;
  const hashes = readIdList(raw.hashes);
  const set1 = readIdList(specs.set1);
  const set2 = readIdList(specs.set2);
  const set3 = readIdList(specs.set3);
  if (hashes.length + set1.length + set2.length + set3.length === 0) return null;
  return {
    hashes,
    specialisations: { set1, set2, set3 },
    questStats: Array.isArray(raw.questStats)
      ? raw.questStats.slice(0, 40).map((entry) => String(entry).slice(0, 160))
      : Array.isArray(raw.quest_stats)
        ? raw.quest_stats.slice(0, 40).map((entry) => String(entry).slice(0, 160))
        : [],
    unresolvedHashes: readIdList(raw.unresolvedHashes),
  };
}

/**
 * Parses a Path of Mastery build JSON object.
 * This is not a Grinding Gear Games BuildPlanner export. Path of Building codes are rejected.
 * Omitted stats stay empty. They are not filled in.
 */
export function parseMasteryBuildJson(rawJson: string, tree: PassiveTreeFile | null = null): Poe2Build {
  const trimmed = rawJson.trim();
  if (!trimmed) {
    throw new Error('Paste a Path of Mastery JSON build before importing.');
  }
  if (/^eJx|^<PathOfBuilding/i.test(trimmed)) {
    throw new Error(
      'Path of Building codes are not imported. Use official account sync or a Path of Mastery JSON build.',
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new Error('Invalid JSON syntax. Paste a Path of Mastery JSON build.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Build payload must be a JSON object.');
  }

  const rawName = String(parsed.characterName || parsed.name || '').trim();
  if (!rawName) {
    throw new Error('Build JSON is missing required field "name" (or "characterName").');
  }
  const rawClass = String(parsed.className || parsed.class || '').trim();
  if (!rawClass) {
    throw new Error('Build JSON is missing required field "class" (or "className").');
  }

  const characterName = rawName.slice(0, 48);
  const className = rawClass.slice(0, 32);
  const ascendancy = String(parsed.ascendancy || '').trim().slice(0, 32) || className;
  const parsedLevel = parseFiniteNumber(parsed.level, 0);
  const level = parsedLevel > 0 ? Math.min(100, Math.max(1, Math.round(parsedLevel))) : 0;
  const league = String(parsed.league || '').trim().slice(0, 40);
  const accountName = String(parsed.accountName || '').trim().slice(0, 48);

  const rawItems = Array.isArray(parsed.items)
    ? parsed.items
    : parsed.inventory_slots && typeof parsed.inventory_slots === 'object'
      ? Object.entries(parsed.inventory_slots as Record<string, Record<string, unknown>>).map(([slot, val]) => ({
          slot,
          ...val,
        }))
      : [];

  const VALID_SLOTS = new Set<ItemSlot>([
    'MainHand',
    'OffHand',
    'WeaponSet2Main',
    'WeaponSet2Off',
    'Helmet',
    'BodyArmour',
    'Gloves',
    'Boots',
    'Amulet',
    'Ring1',
    'Ring2',
    'Belt',
  ]);
  const VALID_NODE_KINDS = new Set<PassiveNode['kind']>(['Start', 'Small', 'Notable', 'Keystone', 'Ascendancy', 'Jewel']);
  const VALID_NODE_SETS = new Set<PassiveNode['weaponSet']>(['Shared', 'Set I', 'Set II', 'Set III']);
  const VALID_NODE_CATS = new Set<PassiveNode['category']>(['Offense', 'Defense', 'Crit', 'Utility', 'Spirit', 'Ailment']);

  const VALID_ARCHETYPES = new Set<Poe2Build['playstyle']['archetype']>([
    'One-Button Mapper',
    'Weapon-Swap Combo',
    'Dodge-Roll Glass Cannon',
    'Facetank Bruiser',
    'Minion & Aura Commander',
  ]);
  const VALID_CONTENT = new Set<Poe2Build['playstyle']['contentFocus']>([
    'Waystone T15+ Mapping',
    'Pinnacle Bosses',
    'Trial of the Sekhemas',
    'Trial of Chaos / Simulacrum',
  ]);
  const VALID_BUDGETS = new Set<Poe2Build['playstyle']['budgetTier']>([
    'League Start / SSF',
    'Mid-Game (1–10 Div)',
    'Endgame (20+ Div)',
  ]);

  const items: PoeItem[] = rawItems
    .slice(0, 32)
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)))
    .map((entry: Record<string, unknown>, idx: number) => {
      const implicits = Array.isArray(entry.implicits) ? entry.implicits.slice(0, 20).map(String) : [];
      const explicits = Array.isArray(entry.explicits)
        ? entry.explicits.slice(0, 30).map(String)
        : Array.isArray(entry.mods)
          ? entry.mods.slice(0, 30).map(String)
          : [];
      const runes = Array.isArray(entry.runes) ? entry.runes.slice(0, 6).map(String) : undefined;
      const stats =
        entry.stats && typeof entry.stats === 'object' && !Array.isArray(entry.stats)
          ? emptyStats(entry.stats as Partial<ReturnType<typeof emptyStats>>)
          : extractStatsFromModLines([...(runes || []), ...implicits, ...explicits]);
      const candidateSlot = String(entry.slot || 'MainHand') as ItemSlot;

      return {
        id: String(entry.id || `imp-item-${idx}`).slice(0, 64),
        slot: VALID_SLOTS.has(candidateSlot) ? candidateSlot : 'MainHand',
        name: String(entry.name || entry.baseType || '').trim().slice(0, 64) || `Item ${idx + 1}`,
        baseType: String(entry.baseType || entry.base || '').trim().slice(0, 64),
        rarity: (['Normal', 'Magic', 'Rare', 'Unique'].includes(String(entry.rarity))
          ? String(entry.rarity)
          : 'Rare') as PoeItem['rarity'],
        itemLevel: Math.max(0, Math.min(100, Math.round(parseFiniteNumber(entry.itemLevel, 0)))),
        runes,
        implicits,
        explicits,
        stats,
      };
    });

  const rawSkills = Array.isArray(parsed.skills) ? parsed.skills : [];
  const skills: SkillSetup[] = rawSkills
    .slice(0, 30)
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && !Array.isArray(s)))
    .map((s: Record<string, unknown>, idx: number) => ({
      id: String(s.id || `imp-skill-${idx}`).slice(0, 64),
      gemName: String(s.gemName || s.name || '').trim().slice(0, 48) || `Skill ${idx + 1}`,
      gemLevel: Math.max(0, Math.min(40, Math.round(parseFiniteNumber(s.gemLevel ?? s.level, 0)))),
      quality: Math.max(0, Math.min(30, Math.round(parseFiniteNumber(s.quality, 0)))),
      category: s.category === 'Spirit' ? 'Spirit' : s.category === 'Meta' ? 'Meta' : 'Active',
      weaponSet: s.weaponSet === 'Set I' || s.weaponSet === 'Set II' ? s.weaponSet : 'Both',
      spiritCost: Math.max(0, Math.round(parseFiniteNumber(s.spiritCost, 0))),
      manaCost: Math.max(0, Math.round(parseFiniteNumber(s.manaCost, 0))),
      estimatedDps: Math.max(0, Math.round(parseFiniteNumber(s.estimatedDps, 0))),
      tags: Array.isArray(s.tags) ? s.tags.slice(0, 12).map(String) : [],
      supports: Array.isArray(s.supports)
        ? s.supports
            .slice(0, 8)
            .filter((sup): sup is string | Record<string, unknown> => typeof sup === 'string' || Boolean(sup && typeof sup === 'object'))
            .map((sup) =>
              typeof sup === 'string'
                ? { name: sup.slice(0, 48), tag: '', manaMultiplier: 0, effectSummary: '' }
                : {
                    name: String(sup.name || '').slice(0, 48),
                    tag: String(sup.tag || '').slice(0, 32),
                    manaMultiplier: Math.max(0, Math.round(parseFiniteNumber(sup.manaMultiplier, 0))),
                    effectSummary: String(sup.effectSummary || '').slice(0, 160),
                  },
            )
        : [],
    }));

  const rawPassives = Array.isArray(parsed.passiveNodes) ? parsed.passiveNodes : [];
  const passiveNodes: PassiveNode[] = rawPassives
    .slice(0, 2500)
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)))
    .map((entry, idx) => {
      const kind = String(entry.kind || 'Small') as PassiveNode['kind'];
      const weaponSet = String(entry.weaponSet || 'Shared') as PassiveNode['weaponSet'];
      const category = String(entry.category || 'Utility') as PassiveNode['category'];
      return {
        id: String(entry.id || `node-${idx}`).slice(0, 64),
        name: String(entry.name || `Node ${idx + 1}`).trim().slice(0, 64) || `Node ${idx + 1}`,
        kind: VALID_NODE_KINDS.has(kind) ? kind : 'Small',
        x: parseFiniteNumber(entry.x, 0),
        y: parseFiniteNumber(entry.y, 0),
        allocated: Boolean(entry.allocated),
        weaponSet: VALID_NODE_SETS.has(weaponSet) ? weaponSet : 'Shared',
        category: VALID_NODE_CATS.has(category) ? category : 'Utility',
        stats: Array.isArray(entry.stats) ? entry.stats.slice(0, 12).map((s) => String(s).slice(0, 160)) : [],
        connections: Array.isArray(entry.connections)
          ? entry.connections.slice(0, 24).map((c) => String(c).slice(0, 64))
          : [],
        pointCost: Math.max(1, Math.min(20, Math.round(parseFiniteNumber(entry.pointCost, 1)))),
      };
    });

  const baseAttrRaw = parsed.baseAttributes as Record<string, unknown> | undefined;
  const anointName = String(parsed.anointName || '').trim() || extractAnointFromItems(items);
  const existingPlaystyle = parsed.playstyle as Partial<Poe2Build['playstyle']> | undefined;

  const build: Poe2Build = {
    id: `build-import-${Date.now()}`,
    characterName,
    accountName,
    league,
    className,
    ascendancy,
    level,
    source: 'Path of Mastery JSON',
    lastSyncedAt: new Date().toISOString(),
    emblemUrl: pickEmblem(className, ascendancy),
    baseAttributes: {
      strength: Math.max(0, Math.round(parseFiniteNumber(baseAttrRaw?.strength, 0))),
      dexterity: Math.max(0, Math.round(parseFiniteNumber(baseAttrRaw?.dexterity, 0))),
      intelligence: Math.max(0, Math.round(parseFiniteNumber(baseAttrRaw?.intelligence, 0))),
    },
    baseSpirit: Math.max(0, Math.round(parseFiniteNumber(parsed.baseSpirit, 0))),
    anointName,
    items,
    skills,
    passiveNodes,
    passiveAllocation: readPassiveAllocation(parsed.passives ?? parsed.passiveAllocation),
    playstyle: {
      archetype:
        existingPlaystyle?.archetype && VALID_ARCHETYPES.has(existingPlaystyle.archetype)
          ? existingPlaystyle.archetype
          : 'One-Button Mapper',
      contentFocus:
        existingPlaystyle?.contentFocus && VALID_CONTENT.has(existingPlaystyle.contentFocus)
          ? existingPlaystyle.contentFocus
          : 'Waystone T15+ Mapping',
      budgetTier:
        existingPlaystyle?.budgetTier && VALID_BUDGETS.has(existingPlaystyle.budgetTier)
          ? existingPlaystyle.budgetTier
          : 'Mid-Game (1–10 Div)',
      bossingWeight: Math.min(100, Math.max(0, Math.round(parseFiniteNumber(existingPlaystyle?.bossingWeight, 50)))),
      defenseWeight: Math.min(100, Math.max(0, Math.round(parseFiniteNumber(existingPlaystyle?.defenseWeight, 50)))),
      comboTolerance: Math.min(100, Math.max(0, Math.round(parseFiniteNumber(existingPlaystyle?.comboTolerance, 50)))),
      notes: typeof existingPlaystyle?.notes === 'string' ? existingPlaystyle.notes.slice(0, 1000) : '',
    },
  };
  return applyPassiveTree(build, tree);
}

/** Older name. Same parser. */
export const parseBuildPlannerJson = parseMasteryBuildJson;

function parseGemPropertyNumber(gem: Record<string, unknown>, propName: string): number {
  const properties = Array.isArray(gem.properties) ? (gem.properties as Record<string, unknown>[]) : [];
  for (const prop of properties) {
    if (String(prop.name || '').toLowerCase().includes(propName.toLowerCase())) {
      const values = Array.isArray(prop.values) ? (prop.values as unknown[][]) : [];
      const firstVal = values[0]?.[0];
      if (typeof firstVal === 'string' || typeof firstVal === 'number') {
        const m = String(firstVal).match(/\d+/);
        if (m) return Number(m[0]);
      }
    }
  }
  return 0;
}

/**
 * Normalizes a live GGG Official Path of Exile 2 API character payload (`GET /character/poe2/<name>`)
 * into Path Of Mastery's internal Poe2Build structure using only values reported by the API.
 */
export function normalizeGggCharacter(
  payload: Record<string, unknown>,
  accountName = '',
  tree: PassiveTreeFile | null = null,
): Poe2Build {
  const char = (payload.character && typeof payload.character === 'object'
    ? payload.character
    : payload) as Record<string, unknown>;

  const name = String(char.name || '').trim();
  if (!name) {
    throw new Error('GGG API response is missing character name.');
  }

  const className = String(char.class || '').trim();
  const ascendancy = String(char.ascendancyClass || char.class || '').trim();
  const level = Math.min(100, Math.max(0, Math.round(parseFiniteNumber(char.level, 0))));
  const league = String(char.league || '').trim();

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
      const enchants = Array.isArray(it.enchantMods) ? it.enchantMods.map(String) : [];
      const explicits = Array.isArray(it.explicitMods) ? it.explicitMods.map(String) : [];
      const runes = Array.isArray(it.runeMods) ? it.runeMods.map(String) : undefined;
      const frame = Number(it.frameType);
      const rarity: PoeItem['rarity'] =
        frame === 3 ? 'Unique' : frame === 2 ? 'Rare' : frame === 1 ? 'Magic' : 'Normal';

      const rawProps = Array.isArray(it.properties) ? (it.properties as Record<string, unknown>[]) : [];
      const propLines: string[] = [];
      let aps = 0;
      let physAvg = 0;
      let eleAvg = 0;
      for (const prop of rawProps) {
        const pname = String(prop?.name || '').trim();
        const values = Array.isArray(prop?.values) ? (prop.values as unknown[][]) : [];
        const firstVal = values[0]?.[0] !== undefined ? String(values[0][0]) : '';
        if (!pname || !firstVal) continue;
        if (/^(Armour|Evasion Rating|Energy Shield|Spirit)$/i.test(pname)) {
          propLines.push(`${pname}: ${firstVal}`);
        } else if (/^Attacks per Second$/i.test(pname)) {
          aps = parseFiniteNumber(firstVal, 0);
        } else if (/^Physical Damage$/i.test(pname)) {
          const m = firstVal.match(/(\d+)-(\d+)/);
          if (m) physAvg = (Number(m[1]) + Number(m[2])) / 2;
        } else if (/^Elemental Damage$/i.test(pname)) {
          for (const valPair of values) {
            const m = String(valPair?.[0] || '').match(/(\d+)-(\d+)/);
            if (m) eleAvg += (Number(m[1]) + Number(m[2])) / 2;
          }
        }
      }
      const computedPhysDps = physAvg > 0 && aps > 0 ? Math.round(physAvg * aps) : 0;
      const computedEleDps = eleAvg > 0 && aps > 0 ? Math.round(eleAvg * aps) : 0;
      const stats = extractStatsFromModLines(
        [...propLines, ...enchants, ...implicits, ...explicits, ...(runes || [])],
        { physicalDps: computedPhysDps, elementalDps: computedEleDps },
      );
      if (computedPhysDps > 0) stats.physicalDps = computedPhysDps;
      if (computedEleDps > 0) stats.elementalDps = computedEleDps;

      return {
        id: String(it.id || `ggg-item-${idx}`),
        slot: gggSlotMap[String(it.inventoryId)],
        name: String(it.name || it.typeLine || '').trim() || `Item ${idx + 1}`,
        baseType: String(it.baseType || it.typeLine || '').trim(),
        rarity,
        itemLevel: Math.max(0, Math.round(parseFiniteNumber(it.ilvl, 0))),
        runes,
        implicits: [...enchants, ...implicits],
        explicits,
        stats,
      };
    });

  const skills: SkillSetup[] = [];
  const rawSkills = Array.isArray(char.skills) ? (char.skills as Record<string, unknown>[]) : [];
  rawSkills.forEach((sk, idx) => {
    const gemName = String(sk.typeLine || sk.baseType || '').trim();
    if (!gemName) return;
    const socketed = Array.isArray(sk.socketedItems) ? (sk.socketedItems as Record<string, unknown>[]) : [];
    const spiritCost = parseGemPropertyNumber(sk, 'spirit');
    const manaCost = parseGemPropertyNumber(sk, 'mana');
    const gemLevel = parseGemPropertyNumber(sk, 'level') || Math.max(0, Math.round(parseFiniteNumber(sk.level, 0)));
    const quality = parseGemPropertyNumber(sk, 'quality') || Math.max(0, Math.round(parseFiniteNumber(sk.quality, 0)));

    skills.push({
      id: `ggg-skill-${idx}`,
      gemName,
      gemLevel,
      quality,
      category: spiritCost > 0 ? 'Spirit' : 'Active',
      weaponSet: 'Both',
      spiritCost,
      manaCost,
      estimatedDps: 0,
      tags: [],
      supports: socketed.map((sup) => ({
        name: String(sup.typeLine || sup.baseType || '').trim(),
        tag: 'Support',
        manaMultiplier: parseGemPropertyNumber(sup, 'cost & reservation multiplier'),
        effectSummary: '',
      })),
    });
  });

  return applyPassiveTree({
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
    baseAttributes: { strength: 0, dexterity: 0, intelligence: 0 },
    baseSpirit: 0,
    anointName: extractAnointFromItems(items),
    items,
    skills,
    passiveNodes: [],
    passiveAllocation: readPassiveAllocation(char.passives),
    playstyle: {
      archetype: 'One-Button Mapper',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'Mid-Game (1–10 Div)',
      bossingWeight: 50,
      defenseWeight: 50,
      comboTolerance: 50,
      notes: '',
    },
  }, tree);
}
