import type {
  BuildPlannerPassiveEntry,
  CampaignStage,
  OfficialPassiveTreeBundle,
  PassiveNode,
  Poe2Build,
} from '../types/poe2.ts';
import { EMBLEM_URLS, emptyStats } from './stats.ts';
import {
  getCachedOfficialPassiveTree,
  materializeOfficialPassiveTree,
  resolveClassStartNodeId,
} from './passiveTreeData.ts';

export interface Poe2ClassOption {
  className: string;
  ascendancies: string[];
  baseAttributes: { strength: number; dexterity: number; intelligence: number };
  emblemUrl: string;
}

export const POE2_CLASS_REGISTRY: Poe2ClassOption[] = [
  {
    className: 'Witch',
    ascendancies: ['Blood Mage', 'Infernalist', 'Lich', 'Abyssal Lich'],
    baseAttributes: { strength: 14, dexterity: 14, intelligence: 32 },
    emblemUrl: EMBLEM_URLS.stormweaver,
  },
  {
    className: 'Sorceress',
    ascendancies: ['Stormweaver', 'Chronomancer', 'Disciple of Varashta'],
    baseAttributes: { strength: 14, dexterity: 16, intelligence: 30 },
    emblemUrl: EMBLEM_URLS.stormweaver,
  },
  {
    className: 'Warrior',
    ascendancies: ['Titan', 'Warbringer', 'Smith of Kitava'],
    baseAttributes: { strength: 32, dexterity: 14, intelligence: 14 },
    emblemUrl: EMBLEM_URLS.titan,
  },
  {
    className: 'Ranger',
    ascendancies: ['Deadeye', 'Pathfinder'],
    baseAttributes: { strength: 14, dexterity: 32, intelligence: 14 },
    emblemUrl: EMBLEM_URLS.deadeye,
  },
  {
    className: 'Mercenary',
    ascendancies: ['Witchhunter', 'Gemling Legionnaire', 'Tactician'],
    baseAttributes: { strength: 23, dexterity: 23, intelligence: 14 },
    emblemUrl: EMBLEM_URLS.titan,
  },
  {
    className: 'Monk',
    ascendancies: ['Invoker', 'Acolyte of Chayula', 'Martial Artist'],
    baseAttributes: { strength: 14, dexterity: 23, intelligence: 23 },
    emblemUrl: EMBLEM_URLS.stormweaver,
  },
  {
    className: 'Huntress',
    ascendancies: ['Amazon', 'Ritualist', 'Spirit Walker'],
    baseAttributes: { strength: 18, dexterity: 28, intelligence: 14 },
    emblemUrl: EMBLEM_URLS.deadeye,
  },
  {
    className: 'Druid',
    ascendancies: ['Shaman', 'Oracle'],
    baseAttributes: { strength: 23, dexterity: 14, intelligence: 23 },
    emblemUrl: EMBLEM_URLS.titan,
  },
  {
    className: 'Duelist',
    ascendancies: ['Knight', 'Master at Arms'],
    baseAttributes: { strength: 24, dexterity: 24, intelligence: 12 },
    emblemUrl: EMBLEM_URLS.titan,
  },
  {
    className: 'Shadow',
    ascendancies: ['Assassin', 'Infiltrator'],
    baseAttributes: { strength: 12, dexterity: 24, intelligence: 24 },
    emblemUrl: EMBLEM_URLS.deadeye,
  },
];

/**
 * Real Path of Exile 2 1.0.1 (`grindinggear/poe2-skilltree-export`, commit `1a72b08b75`)
 * connected Witch -> Chaos DoT / Energy Shield / Mind Over Matter + Blood Mage Ascendancy passive path.
 *
 * Verified real 1.0.1 notables included:
 * - Main Tree Shared: Raw Power (51184), Pure Energy (2254), Melding (3215), Insightfulness (116),
 *   Spiral into Insanity (2138), Spiral into Mania (14934), Lingering Horror (56063), Mind Over Matter (45918)
 * - Weapon Set I (Clear): Flow State (34233)
 * - Weapon Set II (Bossing): Potent Incantation (19125)
 * - Blood Mage Ascendancy: Sanguimancy (8415), Grasping Wounds (56162), Crimson Power (31223), Whispers of the Flesh (27667)
 */
export const BLOOD_MAGE_SHOWCASE_SHARED_IDS = [
  '54447', // Witch / Sorceress Start
  '4739',
  '18845',
  '1755',
  '41965',
  '51184', // Raw Power
  '3242',
  '59636',
  '13769',
  '2254', // Pure Energy
  '60685',
  '1826',
  '39037',
  '11672',
  '48030',
  '62436',
  '3215', // Melding
  '44359',
  '116', // Insightfulness
  '47555',
  '53697',
  '3041',
  '858',
  '58387',
  '52454',
  '46604',
  '2138', // Spiral into Insanity
  '32523',
  '14934', // Spiral into Mania
  '47177',
  '39987',
  '18913',
  '12419',
  '56063', // Lingering Horror
  '19240',
  '46358',
  '30979',
  '44733',
  '1433',
  '31238',
  '45918', // Mind Over Matter (Keystone)
] as const;

export const BLOOD_MAGE_SHOWCASE_SET1_IDS = [
  '8569',
  '31950',
  '58329',
  '61196',
  '32545',
  '34233', // Flow State (Set I clear speed)
] as const;

export const BLOOD_MAGE_SHOWCASE_SET2_IDS = [
  '57710',
  '53975',
  '33254',
  '55104',
  '19125', // Potent Incantation (Set II bossing)
] as const;

export const BLOOD_MAGE_SHOWCASE_ASCENDANCY_IDS = [
  '59822', // Blood Mage Ascendancy Start
  '8415', // Sanguimancy
  '3165', // Life (3% increased maximum Life)
  '56162', // Grasping Wounds
  '50192', // Life (3% increased maximum Life)
  '31223', // Crimson Power (verified Ascendancy Hook)
  '30071', // Curse Effect
  '27667', // Whispers of the Flesh
] as const;

/** Real 1.0.1 Distilled Emotion / Liquid Amulet Anoint (`Pure Chaos`, Node #55149) */
export const BLOOD_MAGE_SHOWCASE_ANOINT = {
  nodeId: '55149',
  name: 'Pure Chaos',
  recipe: ['Liquid Envy', 'Concentrated Liquid Isolation', 'Diluted Liquid Guilt'],
} as const;

export function getBloodMageShowcasePassives(): BuildPlannerPassiveEntry[] {
  const entries: BuildPlannerPassiveEntry[] = [];
  for (const id of BLOOD_MAGE_SHOWCASE_SHARED_IDS) {
    entries.push({ id, level_interval: 1, weapon_set: 0 });
  }
  for (const id of BLOOD_MAGE_SHOWCASE_SET1_IDS) {
    entries.push({ id, level_interval: 45, weapon_set: 1 });
  }
  for (const id of BLOOD_MAGE_SHOWCASE_SET2_IDS) {
    entries.push({ id, level_interval: 55, weapon_set: 2 });
  }
  for (const id of BLOOD_MAGE_SHOWCASE_ASCENDANCY_IDS) {
    entries.push({ id, level_interval: 25, weapon_set: 0 });
  }
  return entries;
}

/**
 * Lightweight deterministic fallback fixture strictly for offline unit tests when the static
 * `/game-data/poe2-passive-tree.json` bundle is not loaded in memory.
 */
export function generateOfflineFallbackPassiveTree(
  className: string,
  options: { totalNodes?: number } = {},
): PassiveNode[] {
  const total = Math.max(16, options.totalNodes ?? 128);
  const cx = 600;
  const cy = 600;
  const perRing = 16;
  const nodes: PassiveNode[] = [
    {
      id: '54447',
      name: `${className} Start`,
      kind: 'Start',
      x: cx,
      y: cy,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Utility',
      stats: [],
      connections: ['51184', '2254'],
      pointCost: 0,
    },
    {
      id: '51184',
      name: 'Raw Power',
      kind: 'Notable',
      x: cx + 70,
      y: cy - 30,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Offense',
      stats: ['20% increased Spell Damage', '+10 to Intelligence'],
      connections: ['54447', '45918'],
      pointCost: 1,
    },
    {
      id: '2254',
      name: 'Pure Energy',
      kind: 'Notable',
      x: cx - 70,
      y: cy - 30,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      stats: ['30% increased maximum Energy Shield', '+10 to Intelligence'],
      connections: ['54447', '56063'],
      pointCost: 1,
    },
    {
      id: '45918',
      name: 'Mind Over Matter',
      kind: 'Keystone',
      x: cx + 140,
      y: cy - 60,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      stats: ['All Damage is taken from Mana before Life', '50% less Mana Recovery Rate'],
      connections: ['51184'],
      pointCost: 1,
    },
    {
      id: '56063',
      name: 'Lingering Horror',
      kind: 'Notable',
      x: cx - 140,
      y: cy - 60,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Ailment',
      stats: ['29% increased Chaos Damage', '15% increased Skill Effect Duration'],
      connections: ['2254'],
      pointCost: 1,
      recipe: ['Concentrated Liquid Isolation', 'Liquid Disgust', 'Liquid Disgust'],
    },
    {
      id: '31223',
      name: 'Crimson Power',
      kind: 'Ascendancy',
      x: cx,
      y: cy - 160,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      ascendancyName: 'Blood Mage',
      stats: ['Gain additional maximum Life equal to 100% of the Item Energy Shield on Equipped Body Armour'],
      connections: [],
      pointCost: 1,
    },
  ];

  for (let i = nodes.length; i < total; i++) {
    const ring = Math.floor(i / perRing) + 1;
    const pos = i % perRing;
    const radius = 96 + ring * 52;
    const angle = (pos / perRing) * Math.PI * 2;
    const id = String(70000 + i);
    const parentId = nodes[i - 1].id;
    nodes[i - 1].connections.push(id);
    nodes.push({
      id,
      name: i % 11 === 0 ? `Jewel Socket` : `Attribute`,
      kind: i % 11 === 0 ? 'Jewel' : 'Small',
      x: Math.round(cx + Math.cos(angle) * radius),
      y: Math.round(cy + Math.sin(angle) * radius),
      allocated: false,
      weaponSet: 'Shared',
      category: 'Utility',
      stats: i % 11 === 0 ? [] : ['+5 to Intelligence'],
      connections: [parentId],
      pointCost: 1,
    });
  }

  return nodes;
}

export function createBloodMageShowcaseBuild(
  officialTree: OfficialPassiveTreeBundle | null = getCachedOfficialPassiveTree(),
): Poe2Build {
  const passives = getBloodMageShowcasePassives();
  const passiveNodes = officialTree
    ? materializeOfficialPassiveTree(officialTree, 'Witch', 'Blood Mage', passives)
    : generateOfflineFallbackPassiveTree('Witch', { totalNodes: 64 });

  return {
    id: `showcase-blood-mage-${Date.now()}`,
    characterName: 'SanguineVesper',
    accountName: 'Showcase',
    league: 'Conquerors of Wraeclast (1.0.1)',
    className: 'Witch',
    ascendancy: 'Blood Mage',
    level: 70,
    source: 'BuildPlanner JSON',
    lastSyncedAt: new Date().toISOString(),
    emblemUrl: EMBLEM_URLS.stormweaver,
    baseAttributes: {
      strength: 24,
      dexterity: 22,
      intelligence: 78,
    },
    baseSpirit: 0,
    treePatchVersion: officialTree?.patchVersion || '1.0.1',
    passives,
    anointName: BLOOD_MAGE_SHOWCASE_ANOINT.name,
    items: [
      {
        id: 'bm-wand',
        slot: 'MainHand',
        name: 'Blightspire',
        baseType: 'Withered Wand',
        rarity: 'Rare',
        itemLevel: 72,
        runes: ['Soul Core of Tacati (+7% Chaos Resistance)'],
        implicits: ['Grants Skill: Chaos Bolt'],
        explicits: [
          '+3 to Level of all Chaos Spell Skills',
          '78% increased Spell Damage',
          '18% increased Cast Speed',
          '+42 to Maximum Mana',
          '+24 to Intelligence',
          'Corrupted',
        ],
        stats: emptyStats({
          spellDamagePct: 78,
          castOrAttackSpeedPct: 18,
          mana: 42,
          intelligence: 24,
          chaosRes: 7,
          gemLevels: 3,
          skillLevelBonuses: { 'Chaos Spell': 3 },
        }),
      },
      {
        id: 'bm-sceptre',
        slot: 'OffHand',
        name: 'Vesper Omen',
        baseType: 'Rattling Sceptre',
        rarity: 'Rare',
        itemLevel: 71,
        implicits: ['Grants Skill: Skeletal Warrior'],
        explicits: [
          '48% increased Spirit',
          '+36 to Intelligence',
          '+28% to Lightning Resistance',
          'Allies in your Presence deal 22% increased Damage',
        ],
        consumedLocalMods: ['48% increased Spirit'],
        unmodeledMods: ['Allies in your Presence deal 22% increased Damage'],
        stats: emptyStats({
          spirit: 148,
          intelligence: 36,
          lightningRes: 28,
        }),
      },
      {
        id: 'bm-chest',
        slot: 'BodyArmour',
        name: 'Shroud of the Precursor',
        baseType: 'Expert Hexer Robe',
        rarity: 'Rare',
        itemLevel: 74,
        runes: ['Iron Rune (+20% Armour)', 'Glacial Rune (+12% Cold Resistance)'],
        implicits: [],
        explicits: [
          '96% increased Energy Shield',
          '+112 to Maximum Life',
          '+34% to Fire Resistance',
          '+26% to Cold Resistance',
          '+19% to Chaos Resistance',
        ],
        consumedLocalMods: ['96% increased Energy Shield'],
        stats: emptyStats({
          energyShield: 465,
          life: 112,
          fireRes: 34,
          coldRes: 38,
          chaosRes: 19,
        }),
      },
      {
        id: 'bm-helm',
        slot: 'Helmet',
        name: 'Crown of Sanguine Sight',
        baseType: 'Feathered Tiara',
        rarity: 'Unique',
        itemLevel: 70,
        implicits: [],
        explicits: [
          '+88 to Maximum Life',
          '+32 to Intelligence',
          '+24% to Fire Resistance',
          '15% increased Spell Damage',
          'Life Remnants can overflow Maximum Life by 15%',
        ],
        unmodeledMods: ['Life Remnants can overflow Maximum Life by 15%'],
        stats: emptyStats({
          energyShield: 190,
          life: 88,
          intelligence: 32,
          fireRes: 24,
          spellDamagePct: 15,
        }),
      },
      {
        id: 'bm-gloves',
        slot: 'Gloves',
        name: 'Duskweave Wraps',
        baseType: 'Intricate Gloves',
        rarity: 'Rare',
        itemLevel: 70,
        runes: ['Storm Rune (+12% Lightning Resistance)'],
        implicits: [],
        explicits: [
          '+74 to Maximum Life',
          '12% increased Cast Speed',
          '+29% to Cold Resistance',
          '+18% to Chaos Resistance',
        ],
        stats: emptyStats({
          energyShield: 120,
          life: 74,
          castOrAttackSpeedPct: 12,
          coldRes: 29,
          lightningRes: 12,
          chaosRes: 18,
        }),
      },
      {
        id: 'bm-boots',
        slot: 'Boots',
        name: 'Voidstep Greaves',
        baseType: 'Silk Slippers',
        rarity: 'Rare',
        itemLevel: 71,
        implicits: [],
        explicits: [
          '25% increased Movement Speed',
          '+82 to Maximum Life',
          '+31% to Fire Resistance',
          '+28% to Lightning Resistance',
        ],
        stats: emptyStats({
          energyShield: 135,
          life: 82,
          movementSpeedPct: 25,
          fireRes: 31,
          lightningRes: 28,
        }),
      },
      {
        id: 'bm-amulet',
        slot: 'Amulet',
        name: 'Astrolabe Heart',
        baseType: 'Solar Amulet',
        rarity: 'Rare',
        itemLevel: 72,
        implicits: ['+15 to Spirit'],
        explicits: [
          '+2 to Level of all Spell Skills',
          '+68 to Maximum Life',
          '+22% to Fire Resistance',
          '+22% to Cold Resistance',
          '+22% to Lightning Resistance',
          `Allocates ${BLOOD_MAGE_SHOWCASE_ANOINT.name}`,
        ],
        stats: emptyStats({
          spirit: 15,
          gemLevels: 2,
          skillLevelBonuses: { Spell: 2 },
          life: 68,
          fireRes: 22,
          coldRes: 22,
          lightningRes: 22,
        }),
      },
      {
        id: 'bm-ring1',
        slot: 'Ring1',
        name: 'Signet of Entropy',
        baseType: 'Amethyst Ring',
        rarity: 'Rare',
        itemLevel: 70,
        implicits: ['+13% to Chaos Resistance'],
        explicits: [
          '+64 to Maximum Life',
          '+38 to Maximum Mana',
          '+30% to Fire Resistance',
          '+24% to Lightning Resistance',
        ],
        stats: emptyStats({
          life: 64,
          mana: 38,
          fireRes: 30,
          lightningRes: 24,
          chaosRes: 13,
        }),
      },
      {
        id: 'bm-ring2',
        slot: 'Ring2',
        name: 'Verisium Loop',
        baseType: 'Sapphire Ring',
        rarity: 'Rare',
        itemLevel: 70,
        implicits: ['+24% to Cold Resistance'],
        explicits: [
          '+58 to Maximum Life',
          '+28 to Intelligence',
          '+26% to Lightning Resistance',
          '10% increased Cast Speed',
        ],
        stats: emptyStats({
          life: 58,
          intelligence: 28,
          coldRes: 24,
          lightningRes: 26,
          castOrAttackSpeedPct: 10,
        }),
      },
      {
        id: 'bm-belt',
        slot: 'Belt',
        name: 'Vaal Sash',
        baseType: 'Fine Belt',
        rarity: 'Rare',
        itemLevel: 70,
        implicits: ['+25 to Strength'],
        explicits: [
          '+96 to Maximum Life',
          '+22% to Fire Resistance',
          '+18% to Cold Resistance',
          '+14% to Chaos Resistance',
        ],
        stats: emptyStats({
          strength: 25,
          life: 96,
          fireRes: 22,
          coldRes: 18,
          chaosRes: 14,
        }),
      },
    ],
    skills: [
      {
        id: 'bm-ed',
        gemName: 'Essence Drain',
        gemLevel: 18,
        quality: 18,
        category: 'Active',
        weaponSet: 'Set I',
        spiritCost: 0,
        manaCost: 34,
        estimatedDps: 36400,
        tags: ['Spell', 'Chaos', 'Projectile', 'Duration'],
        supports: [
          { name: 'Swift Affliction', tag: 'Duration', manaMultiplier: 120, effectSummary: '30% more Damage over Time' },
          { name: 'Chain', tag: 'Projectile', manaMultiplier: 125, effectSummary: 'Chains +2 times for map clear' },
          { name: 'Arcane Tempo', tag: 'Speed', manaMultiplier: 120, effectSummary: '25% more Cast Speed' },
        ],
      },
      {
        id: 'bm-contagion',
        gemName: 'Contagion',
        gemLevel: 17,
        quality: 12,
        category: 'Active',
        weaponSet: 'Set I',
        spiritCost: 0,
        manaCost: 26,
        estimatedDps: 11800,
        tags: ['Spell', 'Chaos', 'AoE', 'Duration'],
        supports: [
          { name: 'Magnified Effect', tag: 'AoE', manaMultiplier: 120, effectSummary: '40% more Area of Effect' },
          { name: 'Unleash', tag: 'Spell', manaMultiplier: 130, effectSummary: 'Seals repeat spread casts' },
        ],
      },
      {
        id: 'bm-dark-effigy',
        gemName: 'Dark Effigy',
        gemLevel: 18,
        quality: 14,
        category: 'Active',
        weaponSet: 'Set II',
        spiritCost: 0,
        manaCost: 40,
        estimatedDps: 29200,
        tags: ['Spell', 'Chaos', 'Totem'],
        supports: [
          { name: 'Controlled Destruction', tag: 'Damage', manaMultiplier: 125, effectSummary: '30% more Spell Damage' },
          { name: 'Withering Touch', tag: 'Chaos', manaMultiplier: 115, effectSummary: 'Applies Withered on Hit' },
        ],
      },
      {
        id: 'bm-blasphemy',
        gemName: 'Blasphemy (Despair)',
        gemLevel: 17,
        quality: 10,
        category: 'Spirit',
        weaponSet: 'Both',
        spiritCost: 60,
        manaCost: 0,
        estimatedDps: 0,
        tags: ['Aura', 'Curse', 'Chaos'],
        supports: [
          { name: 'Heightened Curse', tag: 'Curse', manaMultiplier: 100, effectSummary: '25% increased Curse Effect' },
        ],
      },
      {
        id: 'bm-withering',
        gemName: 'Withering Presence',
        gemLevel: 17,
        quality: 12,
        category: 'Spirit',
        weaponSet: 'Both',
        spiritCost: 30,
        manaCost: 0,
        estimatedDps: 0,
        tags: ['Persistent', 'Chaos'],
        supports: [
          { name: 'Persistence', tag: 'Duration', manaMultiplier: 100, effectSummary: '40% more Wither Duration' },
        ],
      },
      {
        id: 'bm-convalescence',
        gemName: 'Convalescence',
        gemLevel: 16,
        quality: 10,
        category: 'Spirit',
        weaponSet: 'Both',
        spiritCost: 30,
        manaCost: 0,
        estimatedDps: 0,
        tags: ['Persistent', 'Energy Shield', 'Recovery'],
        supports: [
          { name: 'Clarity', tag: 'Mana', manaMultiplier: 100, effectSummary: '+30% Mana Regeneration Rate' },
        ],
      },
    ],
    passiveNodes,
    playstyle: {
      archetype: 'Weapon-Swap Combo',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'Mid-Game (1–10 Div)',
      bossingWeight: 55,
      defenseWeight: 70,
      comboTolerance: 60,
      notes: 'Essence Drain + Contagion on Weapon Set I (Flow State) for fast map chaining, Dark Effigy on Weapon Set II (Potent Incantation) for pinnacle bossing.',
    },
  };
}

export function createScratchPoe2Build(
  params: {
    characterName: string;
    className: string;
    ascendancy: string;
    level: number;
    campaignStage: CampaignStage;
  },
  officialTree: OfficialPassiveTreeBundle | null = getCachedOfficialPassiveTree(),
): Poe2Build {
  const cls =
    POE2_CLASS_REGISTRY.find((c) => c.className === params.className) ?? POE2_CLASS_REGISTRY[0];
  const cleanName = params.characterName.trim().slice(0, 48) || `New ${params.ascendancy || cls.className}`;
  const cleanLevel = Math.max(1, Math.min(100, Math.round(params.level || 1)));
  const startId = officialTree ? resolveClassStartNodeId(officialTree, cls.className) : '54447';
  const passives: BuildPlannerPassiveEntry[] = startId ? [{ id: startId, level_interval: 1, weapon_set: 0 }] : [];
  const passiveNodes = officialTree
    ? materializeOfficialPassiveTree(officialTree, cls.className, params.ascendancy || cls.ascendancies[0], passives)
    : generateOfflineFallbackPassiveTree(cls.className, { totalNodes: 64 });

  return {
    id: `build-custom-${Date.now()}`,
    characterName: cleanName,
    accountName: 'Local',
    league: params.campaignStage === 'maps' ? 'Conquerors of Wraeclast (1.0.1)' : 'Standard',
    className: cls.className,
    ascendancy: params.ascendancy || cls.ascendancies[0],
    level: cleanLevel,
    source: 'BuildPlanner JSON',
    lastSyncedAt: new Date().toISOString(),
    emblemUrl: cls.emblemUrl,
    baseAttributes: { ...cls.baseAttributes },
    baseSpirit: 0,
    treePatchVersion: officialTree?.patchVersion || '1.0.1',
    passives,
    anointName: '',
    items: [],
    skills: [],
    passiveNodes,
    playstyle: {
      archetype: 'One-Button Mapper',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'League Start / SSF',
      bossingWeight: 50,
      defenseWeight: 55,
      comboTolerance: 45,
      notes: '',
    },
  };
}
