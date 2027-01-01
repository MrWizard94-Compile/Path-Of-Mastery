import type { BuildPlannerPassiveEntry, ItemSlot, Poe2Build } from '../types/poe2.ts';
import { extractCompactPassives, weaponSetNameToCode } from './passiveTreeData.ts';

/**
 * Official Path of Exile 2 In-Game Build Planner `.build` file structure
 * (`Documents/My Games/Path of Exile 2/BuildPlanner/<CharacterName>.build`).
 */
export interface Poe2BuildPlannerFile {
  name: string;
  author: string;
  description: string;
  class: string;
  ascendancy: string;
  level: number;
  league: string;
  patch: string;
  anoint?: string;
  baseAttributes?: {
    strength: number;
    dexterity: number;
    intelligence: number;
  };
  passives: BuildPlannerPassiveEntry[];
  skills: {
    name: string;
    level: number;
    quality: number;
    category: 'Active' | 'Spirit' | 'Meta';
    weapon_set: 0 | 1 | 2;
    spirit_cost: number;
    mana_cost: number;
    estimated_dps: number;
    tags: string[];
    supports: string[];
  }[];
  inventory_slots: Record<
    string,
    {
      name: string;
      base: string;
      rarity: string;
      item_level: number;
      runes?: string[];
      implicits: string[];
      explicits: string[];
      armour?: number;
      evasion?: number;
      energy_shield?: number;
      spirit?: number;
      requirements?: {
        level?: number;
        strength?: number;
        dexterity?: number;
        intelligence?: number;
      };
    }
  >;
}

const LOCAL_HEADER_SLOTS = new Set<ItemSlot>([
  'Helmet',
  'BodyArmour',
  'Gloves',
  'Boots',
  'OffHand',
  'WeaponSet2Off',
  'MainHand',
  'WeaponSet2Main',
]);

/**
 * Exports any `Poe2Build` into a compact, standards-compliant Path of Exile 2 `.build` JSON object
 * ready to drop directly into `Documents/My Games/Path of Exile 2/BuildPlanner/`.
 */
export function exportBuildToPoe2BuildFile(build: Poe2Build): Poe2BuildPlannerFile {
  const passives: BuildPlannerPassiveEntry[] =
    build.passiveNodes.length > 0
      ? extractCompactPassives(build.passiveNodes).map((p) => ({
          id: p.id,
          level_interval: p.level_interval ?? 1,
          weapon_set: p.weapon_set ?? 0,
        }))
      : (build.passives || []).map((p) => ({
          id: String(p.id),
          level_interval: p.level_interval ?? 1,
          weapon_set: p.weapon_set ?? 0,
        }));

  const skills = build.skills.map((s) => ({
    name: s.gemName,
    level: s.gemLevel,
    quality: s.quality,
    category: s.category,
    weapon_set: weaponSetNameToCode(s.weaponSet === 'Both' ? 'Shared' : s.weaponSet),
    spirit_cost: s.spiritCost,
    mana_cost: s.manaCost,
    estimated_dps: s.estimatedDps,
    tags: s.tags,
    supports: s.supports.map((sup) => sup.name),
  }));

  const inventory_slots: Poe2BuildPlannerFile['inventory_slots'] = {};
  for (const item of build.items) {
    const isLocal = LOCAL_HEADER_SLOTS.has(item.slot);
    const slotEntry: Poe2BuildPlannerFile['inventory_slots'][string] = {
      name: item.name,
      base: item.baseType,
      rarity: item.rarity,
      item_level: item.itemLevel,
      implicits: item.implicits,
      explicits: item.explicits,
    };
    if (item.runes && item.runes.length > 0) slotEntry.runes = item.runes;
    if (item.requirements) slotEntry.requirements = item.requirements;
    if (isLocal && item.stats.armour > 0) slotEntry.armour = item.stats.armour;
    if (isLocal && item.stats.evasion > 0) slotEntry.evasion = item.stats.evasion;
    if (isLocal && item.stats.energyShield > 0) slotEntry.energy_shield = item.stats.energyShield;
    if (isLocal && item.stats.spirit > 0) slotEntry.spirit = item.stats.spirit;
    inventory_slots[item.slot] = slotEntry;
  }

  return {
    name: build.characterName,
    author: build.accountName || 'Path Of Mastery',
    description:
      build.playstyle.notes ||
      `${build.playstyle.archetype} · ${build.playstyle.contentFocus} (${build.playstyle.budgetTier})`,
    class: build.className,
    ascendancy: build.ascendancy,
    level: build.level,
    league: build.league || 'Conquerors of Wraeclast (1.0.1)',
    patch: build.treePatchVersion || '1.0.1',
    ...(build.anointName ? { anoint: build.anointName } : {}),
    baseAttributes: { ...build.baseAttributes },
    passives,
    skills,
    inventory_slots,
  };
}

/**
 * Triggers a clean browser download of `<CharacterName>.build` (no `window.open` / `window.alert`).
 */
export function downloadPoe2BuildFile(build: Poe2Build): string {
  const payload = exportBuildToPoe2BuildFile(build);
  const safeBase =
    build.characterName
      .trim()
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'poe2_build';
  const filename = `${safeBase}.build`;
  const json = JSON.stringify(payload, null, 2);

  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return filename;
}
