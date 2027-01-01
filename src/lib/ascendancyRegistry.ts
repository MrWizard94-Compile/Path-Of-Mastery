import type { PassiveNode, Poe2Build, UnmodeledModEntry } from '../types/poe2.ts';

export interface AscendancyDefinition {
  className: string;
  ascendancy: string;
  verifiedNotables: string[];
}

export interface AscendancyHookAdjustments {
  smallPassiveEffectMultiplier: number;
  flatLife: number;
  flatMana: number;
  flatArmour: number;
  flatSpirit: number;
  fireRes: number;
  coldRes: number;
  lightningRes: number;
  chaosRes: number;
  maxFireRes: number;
  maxColdRes: number;
  maxLightningRes: number;
  maxChaosRes: number;
  moreArmourPct: number[];
  moreLifePct: number[];
  /** Gemling Legionnaire Enhanced Effectiveness: doubles inherent attribute bonuses */
  doubleInherentAttributes: boolean;
  /** Invoker Lead me through Grace...: Gain 1 Spirit per 6 Evasion / 15 ES on Body Armour */
  bodyArmourGraceSpirit: boolean;
  hooksApplied: string[];
  unmodeledAscendancyMods: UnmodeledModEntry[];
}

/**
 * Canonical Path of Exile 2 (1.0 — Conquerors of Wraeclast) 10-Class / 27-Ascendancy Registry.
 * Strictly models ONLY verified stat-only notables; any unimplemented allocated ascendancy notable
 * is deterministically routed to `unmodeledMods[]` (zero guessing).
 */
export const POE2_ASCENDANCY_REGISTRY: readonly AscendancyDefinition[] = [
  // Warrior (3)
  { className: 'Warrior', ascendancy: 'Titan', verifiedNotables: ['Hulking Form', 'Stone Skin'] },
  { className: 'Warrior', ascendancy: 'Warbringer', verifiedNotables: [] },
  { className: 'Warrior', ascendancy: 'Smith of Kitava', verifiedNotables: ['Coal Stoker', 'Forged in Flame'] },
  // Witch (4 including Abyssal Lich)
  { className: 'Witch', ascendancy: 'Blood Mage', verifiedNotables: ['Crimson Power'] },
  { className: 'Witch', ascendancy: 'Infernalist', verifiedNotables: [] },
  { className: 'Witch', ascendancy: 'Lich', verifiedNotables: [] },
  { className: 'Witch', ascendancy: 'Abyssal Lich', verifiedNotables: [] },
  // Ranger (2)
  { className: 'Ranger', ascendancy: 'Deadeye', verifiedNotables: [] },
  { className: 'Ranger', ascendancy: 'Pathfinder', verifiedNotables: [] },
  // Sorceress (3)
  { className: 'Sorceress', ascendancy: 'Stormweaver', verifiedNotables: [] },
  { className: 'Sorceress', ascendancy: 'Chronomancer', verifiedNotables: [] },
  { className: 'Sorceress', ascendancy: 'Disciple of Varashta', verifiedNotables: [] },
  // Mercenary (3)
  { className: 'Mercenary', ascendancy: 'Witchhunter', verifiedNotables: [] },
  { className: 'Mercenary', ascendancy: 'Gemling Legionnaire', verifiedNotables: ['Enhanced Effectiveness'] },
  { className: 'Mercenary', ascendancy: 'Tactician', verifiedNotables: [] },
  // Monk (3)
  { className: 'Monk', ascendancy: 'Invoker', verifiedNotables: ['Lead me through Grace...'] },
  { className: 'Monk', ascendancy: 'Acolyte of Chayula', verifiedNotables: ['Lucid Dreaming'] },
  { className: 'Monk', ascendancy: 'Martial Artist', verifiedNotables: [] },
  // Huntress (3)
  { className: 'Huntress', ascendancy: 'Amazon', verifiedNotables: [] },
  { className: 'Huntress', ascendancy: 'Ritualist', verifiedNotables: [] },
  { className: 'Huntress', ascendancy: 'Spirit Walker', verifiedNotables: [] },
  // Druid (2)
  { className: 'Druid', ascendancy: 'Shaman', verifiedNotables: [] },
  { className: 'Druid', ascendancy: 'Oracle', verifiedNotables: [] },
  // Duelist (2)
  { className: 'Duelist', ascendancy: 'Knight', verifiedNotables: [] },
  { className: 'Duelist', ascendancy: 'Master at Arms', verifiedNotables: [] },
  // Shadow (2)
  { className: 'Shadow', ascendancy: 'Assassin', verifiedNotables: [] },
  { className: 'Shadow', ascendancy: 'Infiltrator', verifiedNotables: [] },
];

type HookHandler = (build: Poe2Build, adj: AscendancyHookAdjustments) => string;

const VERIFIED_ASCENDANCY_HOOKS: Record<string, HookHandler> = {
  'hulking form': (_build, adj) => {
    adj.smallPassiveEffectMultiplier = 1.5;
    return 'Hulking Form (+50% increased effect of Small Passive Skills)';
  },
  'stone skin': (build, adj) => {
    const body = build.items.find((it) => it.slot === 'BodyArmour');
    const bonusArmour = body ? Math.round(body.stats.armour * 0.5) : 0;
    adj.flatArmour += bonusArmour;
    return `Stone Skin (+50% Body Armour -> +${bonusArmour} Base Armour)`;
  },
  'crimson power': (build, adj) => {
    const body = build.items.find((it) => it.slot === 'BodyArmour');
    const bonusLife = body ? Math.round(body.stats.energyShield) : 0;
    adj.flatLife += bonusLife;
    return `Crimson Power (Body Armour ES -> +${bonusLife} Base Life)`;
  },
  'forged in flame': (_build, adj) => {
    adj.maxFireRes += 5;
    return 'Forged in Flame (+5% to Maximum Fire Resistance)';
  },
  'coal stoker': (_build, adj) => {
    adj.fireRes += 50;
    return 'Coal Stoker (+50% to Fire Resistance)';
  },
  'enhanced effectiveness': (_build, adj) => {
    adj.doubleInherentAttributes = true;
    return 'Enhanced Effectiveness (Double inherent Attribute bonuses)';
  },
  'lead me through grace...': (build, adj) => {
    adj.bodyArmourGraceSpirit = true;
    const body = build.items.find((it) => it.slot === 'BodyArmour');
    const bonusSpirit = body
      ? Math.floor(body.stats.evasion / 15) + Math.floor(body.stats.energyShield / 6)
      : 0;
    adj.flatSpirit += bonusSpirit;
    return `Lead me through Grace... (+${bonusSpirit} Spirit from Body Armour EV/ES)`;
  },
  'lucid dreaming': (_build, adj) => {
    adj.chaosRes += 20;
    adj.maxChaosRes += 5;
    return 'Lucid Dreaming (+20% Chaos Res, +5% Max Chaos Res)';
  },
};

export function isRegisteredPoe2Ascendancy(ascendancy: string): boolean {
  const norm = ascendancy.trim().toLowerCase();
  return POE2_ASCENDANCY_REGISTRY.some((entry) => entry.ascendancy.toLowerCase() === norm);
}

/**
 * Resolves all allocated Ascendancy nodes on a build against the verified stat-only hook registry.
 * Any allocated Ascendancy node without a verified deterministic hook is routed straight into
 * `unmodeledAscendancyMods` so Strict Verified mode never guesses or fabricates ascendancy power.
 */
export function resolveAscendancyHooks(
  build: Poe2Build,
  allocatedNodes: PassiveNode[],
): AscendancyHookAdjustments {
  const adj: AscendancyHookAdjustments = {
    smallPassiveEffectMultiplier: 1,
    flatLife: 0,
    flatMana: 0,
    flatArmour: 0,
    flatSpirit: 0,
    fireRes: 0,
    coldRes: 0,
    lightningRes: 0,
    chaosRes: 0,
    maxFireRes: 0,
    maxColdRes: 0,
    maxLightningRes: 0,
    maxChaosRes: 0,
    moreArmourPct: [],
    moreLifePct: [],
    doubleInherentAttributes: false,
    bodyArmourGraceSpirit: false,
    hooksApplied: [],
    unmodeledAscendancyMods: [],
  };

  for (const node of allocatedNodes) {
    const key = node.name.trim().toLowerCase();
    const handler = VERIFIED_ASCENDANCY_HOOKS[key];
    if (handler) {
      const label = handler(build, adj);
      adj.hooksApplied.push(label);
    } else if (node.kind === 'Ascendancy') {
      // Unimplemented Ascendancy notable: route straight into unmodeledMods[] (zero guessing)
      const detail = node.stats.length > 0 ? node.stats.join('; ') : `${node.name} (Ascendancy notable mechanic)`;
      adj.unmodeledAscendancyMods.push({
        source: `Ascendancy (${build.ascendancy || build.className}): ${node.name}`,
        text: detail,
      });
    }
  }

  return adj;
}
