import type { CalculationOptions, CampaignStage, ItemStats } from '../types/poe2.ts';

function finiteStat(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function finiteArray(values?: number[]): number[] {
  if (!Array.isArray(values)) return [];
  return values.filter((v) => typeof v === 'number' && Number.isFinite(v));
}

function cleanSkillBonuses(bonuses?: Record<string, number>): Record<string, number> {
  if (!bonuses || typeof bonuses !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(bonuses)) {
    const n = finiteStat(v);
    if (k && n !== 0) out[k] = n;
  }
  return out;
}

/**
 * Exact Path of Exile 2 stat scaling formula:
 * Base × max(0, 1 + (ΣInc - ΣRed) / 100) × Π(1 + More_i / 100) × Π(max(0, 1 - Less_j / 100))
 * Guarantees additive Increased/Reduced never mix with multiplicative More/Less buckets.
 */
export function applyPoe2Scaling(
  base: number,
  increasedPct: number,
  reducedPct = 0,
  moreMultipliersPct: number[] = [],
  lessMultipliersPct: number[] = [],
): number {
  if (!Number.isFinite(base) || base <= 0) return 0;
  const additiveFactor = Math.max(0, 1 + (increasedPct - reducedPct) / 100);
  let total = base * additiveFactor;
  for (const more of moreMultipliersPct) {
    if (!Number.isFinite(more)) continue;
    total *= Math.max(0, 1 + more / 100);
  }
  for (const less of lessMultipliersPct) {
    if (!Number.isFinite(less)) continue;
    total *= Math.max(0, 1 - less / 100);
  }
  return total;
}

export function emptyStats(partial: Partial<ItemStats> = {}): ItemStats {
  return {
    life: finiteStat(partial.life),
    energyShield: finiteStat(partial.energyShield),
    mana: finiteStat(partial.mana),
    armour: finiteStat(partial.armour),
    evasion: finiteStat(partial.evasion),
    spirit: finiteStat(partial.spirit),
    fireRes: finiteStat(partial.fireRes),
    coldRes: finiteStat(partial.coldRes),
    lightningRes: finiteStat(partial.lightningRes),
    chaosRes: finiteStat(partial.chaosRes),
    strength: finiteStat(partial.strength),
    dexterity: finiteStat(partial.dexterity),
    intelligence: finiteStat(partial.intelligence),
    spellDamagePct: finiteStat(partial.spellDamagePct),
    elementalDamagePct: finiteStat(partial.elementalDamagePct),
    physicalDps: finiteStat(partial.physicalDps),
    elementalDps: finiteStat(partial.elementalDps),
    critChancePct: finiteStat(partial.critChancePct),
    castOrAttackSpeedPct: finiteStat(partial.castOrAttackSpeedPct),
    movementSpeedPct: finiteStat(partial.movementSpeedPct),
    gemLevels: finiteStat(partial.gemLevels),
    rarityFindPct: finiteStat(partial.rarityFindPct),
    increasedLifePct: finiteStat(partial.increasedLifePct),
    increasedEnergyShieldPct: finiteStat(partial.increasedEnergyShieldPct),
    increasedManaPct: finiteStat(partial.increasedManaPct),
    increasedArmourPct: finiteStat(partial.increasedArmourPct),
    increasedEvasionPct: finiteStat(partial.increasedEvasionPct),
    gainAsExtraPct: finiteStat(partial.gainAsExtraPct),
    reducedLifePct: finiteStat(partial.reducedLifePct),
    reducedEnergyShieldPct: finiteStat(partial.reducedEnergyShieldPct),
    reducedManaPct: finiteStat(partial.reducedManaPct),
    reducedArmourPct: finiteStat(partial.reducedArmourPct),
    reducedEvasionPct: finiteStat(partial.reducedEvasionPct),
    moreLifePct: finiteArray(partial.moreLifePct),
    lessLifePct: finiteArray(partial.lessLifePct),
    moreEnergyShieldPct: finiteArray(partial.moreEnergyShieldPct),
    lessEnergyShieldPct: finiteArray(partial.lessEnergyShieldPct),
    moreManaPct: finiteArray(partial.moreManaPct),
    lessManaPct: finiteArray(partial.lessManaPct),
    moreArmourPct: finiteArray(partial.moreArmourPct),
    lessArmourPct: finiteArray(partial.lessArmourPct),
    moreEvasionPct: finiteArray(partial.moreEvasionPct),
    lessEvasionPct: finiteArray(partial.lessEvasionPct),
    maxFireRes: finiteStat(partial.maxFireRes),
    maxColdRes: finiteStat(partial.maxColdRes),
    maxLightningRes: finiteStat(partial.maxLightningRes),
    maxChaosRes: finiteStat(partial.maxChaosRes),
    skillLevelBonuses: cleanSkillBonuses(partial.skillLevelBonuses),
  };
}

export const CAMPAIGN_STAGE_PENALTIES: Record<CampaignStage, { label: string; elementalResPenalty: number }> = {
  act1: { label: 'Act 1 (0% Ele Penalty)', elementalResPenalty: 0 },
  act2: { label: 'Act 2 (-10% Ele Penalty)', elementalResPenalty: -10 },
  act3: { label: 'Act 3 (-20% Ele Penalty)', elementalResPenalty: -20 },
  act4: { label: 'Act 4 / Cruel 1 (-30%)', elementalResPenalty: -30 },
  act5: { label: 'Act 5 / Cruel 2 (-40%)', elementalResPenalty: -40 },
  act6: { label: 'Act 6 / Cruel 3 (-50%)', elementalResPenalty: -50 },
  maps: { label: 'Endgame Maps (-60% Ele)', elementalResPenalty: -60 },
};

export const DEFAULT_CALCULATION_OPTIONS: CalculationOptions = {
  mode: 'strict',
  campaignStage: 'maps',
  questRewards: {
    act1ColdRes: false,
    act2LightningRes: false,
    act3FireRes: false,
    act4TattooEleRes: false,
    campaignSpiritBonus: 100,
  },
  referenceHitDamage: 2500,
};

export function normalizeCalculationOptions(
  input?: Partial<CalculationOptions>,
): CalculationOptions {
  const mode = input?.mode === 'projected' ? 'projected' : 'strict';
  const stage =
    input?.campaignStage && input.campaignStage in CAMPAIGN_STAGE_PENALTIES
      ? input.campaignStage
      : 'maps';
  const rawSpirit = input?.questRewards?.campaignSpiritBonus;
  const campaignSpiritBonus: 0 | 30 | 60 | 100 =
    rawSpirit === 0 || rawSpirit === 30 || rawSpirit === 60 || rawSpirit === 100
      ? rawSpirit
      : 100;
  const refHit = Number(input?.referenceHitDamage);
  const referenceHitDamage = Number.isFinite(refHit)
    ? Math.min(100_000, Math.max(100, Math.round(refHit)))
    : 2500;

  return {
    mode,
    campaignStage: stage,
    questRewards: {
      act1ColdRes: Boolean(input?.questRewards?.act1ColdRes),
      act2LightningRes: Boolean(input?.questRewards?.act2LightningRes),
      act3FireRes: Boolean(input?.questRewards?.act3FireRes),
      act4TattooEleRes: Boolean(input?.questRewards?.act4TattooEleRes),
      campaignSpiritBonus,
    },
    referenceHitDamage,
  };
}

export const EMBLEM_URLS = {
  banner: '/src/assets/images/poe2_forge_banner_1798781104782.jpg',
  stormweaver: '/src/assets/images/ascendancy_stormweaver_1798781104493.jpg',
  titan: '/src/assets/images/ascendancy_titan_1798781105686.jpg',
  deadeye: '/src/assets/images/ascendancy_deadeye_1798781105920.jpg',
};
