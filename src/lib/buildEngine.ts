import type {
  BuildMetrics,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
} from '../types/poe2.ts';
import { extractStatsFromModLines } from './itemParser.ts';

/**
 * Life at level 1 before Strength, and life gained on each level-up.
 * Published PoE 2 descriptions agree on this curve (28 at level 1 before Strength,
 * +12 on each level-up, +2 per Strength). This is not a full defence pipeline:
 * "more" life, conversion, and reservation are not applied.
 */
const LIFE_AT_LEVEL_1 = 28;
const LIFE_PER_LEVEL_UP = 12;
const LIFE_PER_STRENGTH = 2;
const MANA_PER_INTELLIGENCE = 2;

function sumPercent(lines: string[], matcher: RegExp): number {
  let total = 0;
  for (const line of lines) {
    const match = line.match(matcher);
    if (match) total += Number(match[1]);
  }
  return total;
}

function scaleFlat(flat: number, increased: number, reduced: number): number {
  return Math.round(flat * (1 + (increased - reduced) / 100));
}

/**
 * Adds gear and allocated passive stats. Does not invent skill DPS, effective HP,
 * or a resistance penalty the character payload did not include.
 */
export function computeBuildMetrics(build: Poe2Build): BuildMetrics {
  let lifeFlat = 0;
  let esFlat = 0;
  let manaFlat = 0;
  let armourFlat = 0;
  let evasionFlat = 0;
  let spiritFromGear = 0;
  let fireRes = 0;
  let coldRes = 0;
  let lightningRes = 0;
  let chaosRes = 0;
  let strength = build.baseAttributes.strength;
  let dexterity = build.baseAttributes.dexterity;
  let intelligence = build.baseAttributes.intelligence;

  for (const item of build.items) {
    lifeFlat += item.stats.life;
    esFlat += item.stats.energyShield;
    manaFlat += item.stats.mana;
    armourFlat += item.stats.armour;
    evasionFlat += item.stats.evasion;
    spiritFromGear += item.stats.spirit;
    fireRes += item.stats.fireRes;
    coldRes += item.stats.coldRes;
    lightningRes += item.stats.lightningRes;
    chaosRes += item.stats.chaosRes;
    strength += item.stats.strength;
    dexterity += item.stats.dexterity;
    intelligence += item.stats.intelligence;
  }

  const allocatedNodes = build.passiveNodes.filter((n) => n.allocated);
  const passiveLines: string[] = [];
  for (const node of allocatedNodes) {
    passiveLines.push(...node.stats);
    const nodeStats = extractStatsFromModLines(node.stats);
    lifeFlat += nodeStats.life;
    esFlat += nodeStats.energyShield;
    manaFlat += nodeStats.mana;
    armourFlat += nodeStats.armour;
    evasionFlat += nodeStats.evasion;
    spiritFromGear += nodeStats.spirit;
    fireRes += nodeStats.fireRes;
    coldRes += nodeStats.coldRes;
    lightningRes += nodeStats.lightningRes;
    chaosRes += nodeStats.chaosRes;
    strength += nodeStats.strength;
    dexterity += nodeStats.dexterity;
    intelligence += nodeStats.intelligence;
  }

  const increasedLife = sumPercent(passiveLines, /(\d+)% increased maximum Life/i);
  const reducedLife = sumPercent(passiveLines, /(\d+)% reduced maximum Life/i);
  const increasedEs = sumPercent(passiveLines, /(\d+)% increased maximum Energy Shield/i);
  const reducedEs = sumPercent(passiveLines, /(\d+)% reduced maximum Energy Shield/i);
  const increasedArmour = sumPercent(passiveLines, /(\d+)% increased Armour/i);
  const increasedEvasion = sumPercent(passiveLines, /(\d+)% increased Evasion Rating/i);

  const hasChaosInoculation = allocatedNodes.some(
    (n) =>
      n.name.toLowerCase().includes('chaos inoculation') ||
      n.stats.some((line) => /maximum life is 1/i.test(line)),
  );

  let life: number | null = null;
  let lifeNote =
    'Maximum life uses 28 at level 1 before Strength, +12 on each level-up, and +2 per Strength, plus flat life. Increased life on allocated passives is applied. More/less multipliers are not.';
  if (build.level < 1) {
    lifeNote = 'Level is missing, so maximum life is not calculated.';
  } else if (hasChaosInoculation) {
    life = 1;
    lifeNote = 'Chaos Inoculation is allocated, so maximum life is 1.';
  } else {
    const beforeIncreased =
      LIFE_AT_LEVEL_1 +
      (build.level - 1) * LIFE_PER_LEVEL_UP +
      strength * LIFE_PER_STRENGTH +
      lifeFlat;
    life = scaleFlat(beforeIncreased, increasedLife, reducedLife);
  }

  const energyShield = scaleFlat(esFlat, increasedEs, reducedEs);
  const armour = scaleFlat(armourFlat, increasedArmour, 0);
  const evasion = scaleFlat(evasionFlat, increasedEvasion, 0);
  const manaFromIntelligenceAndGear = intelligence * MANA_PER_INTELLIGENCE + manaFlat;

  const spiritTotal = build.baseSpirit + spiritFromGear;
  const spiritReserved = build.skills.reduce((sum, skill) => {
    const extraSupportSpirit = skill.supports.reduce((acc, sup) => {
      const match = sup.effectSummary.match(/\+(\d+)\s*Spirit/i);
      return acc + (match ? Number(match[1]) : 0);
    }, 0);
    return sum + skill.spiritCost + extraSupportSpirit;
  }, 0);
  const spiritAvailable = spiritTotal - spiritReserved;
  const spiritNote =
    build.source === 'GGG API Sync' && build.baseSpirit === 0
      ? 'Quest Spirit is not in the official character payload. This total is gear, passives, and an explicit base only.'
      : 'Spirit is the saved base plus flat Spirit on gear and allocated passives.';

  const reported = build.skills
    .filter((skill) => skill.category === 'Active' && skill.estimatedDps > 0)
    .map((skill) => skill.estimatedDps);
  const reportedSkillDps = reported.length > 0 ? Math.max(...reported) : null;

  const mainHand = build.items.find((item) => item.slot === 'MainHand');
  const panel = (mainHand?.stats.physicalDps || 0) + (mainHand?.stats.elementalDps || 0);
  const mainHandPanelDps = panel > 0 ? panel : null;

  const passivePoints = allocatedNodes
    .filter((node) => node.kind !== 'Ascendancy' && node.kind !== 'Start')
    .reduce((sum, node) => sum + node.pointCost, 0);
  const pointsFor = (set: 'Set I' | 'Set II' | 'Set III') =>
    allocatedNodes.filter((node) => node.weaponSet === set).reduce((sum, node) => sum + node.pointCost, 0);

  const unresolvedPassives = build.passiveAllocation?.unresolvedHashes.length || 0;
  const weaknesses: string[] = [];
  const strengths: string[] = [];

  if (unresolvedPassives > 0) {
    weaknesses.push(
      `${unresolvedPassives} passive hashes from the character are not in the pinned 1.0.1 tree.`,
    );
  }
  if (build.baseSpirit > 0 && spiritAvailable < 0) {
    weaknesses.push(`Spirit reservation exceeds known Spirit by ${Math.abs(spiritAvailable)}.`);
  }
  if (fireRes >= 75 && coldRes >= 75 && lightningRes >= 75) {
    strengths.push('Elemental resistance bonuses are at least 75% before any difficulty penalty.');
  }
  if (pointsFor('Set II') > 0 || pointsFor('Set III') > 0) {
    strengths.push(
      `Weapon-set passives are allocated (Set II ${pointsFor('Set II')}, Set III ${pointsFor('Set III')}).`,
    );
  }

  return {
    life,
    lifeNote,
    energyShield,
    mana: null,
    manaFromIntelligenceAndGear,
    effectiveHp: null,
    armour,
    evasion,
    spiritTotal,
    spiritReserved,
    spiritAvailable,
    spiritNote,
    resistances: { fire: fireRes, cold: coldRes, lightning: lightningRes, chaos: chaosRes },
    resistanceNote:
      'Resistance totals are gear and allocated passives only. Difficulty penalties are not applied because the character payload does not include them.',
    attributes: { strength, dexterity, intelligence },
    primaryDps: null,
    reportedSkillDps,
    mainHandPanelDps,
    allocatedPassives: passivePoints,
    weaponSet1Passives: pointsFor('Set I'),
    weaponSet2Passives: pointsFor('Set II'),
    weaponSet3Passives: pointsFor('Set III'),
    unresolvedPassives,
    weaknesses,
    strengths,
  };
}

export function previewPassiveNodeToggle(
  build: Poe2Build,
  nodeId: string,
): PassiveNodePreviewDelta | null {
  const target = build.passiveNodes.find((n) => n.id === nodeId);
  if (!target || target.kind === 'Start') return null;

  const before = computeBuildMetrics(build);
  const simulated: Poe2Build = {
    ...build,
    passiveNodes: build.passiveNodes.map((node) =>
      node.id === nodeId ? { ...node, allocated: !node.allocated } : node,
    ),
  };
  const after = computeBuildMetrics(simulated);
  const delta = (next: number | null, prev: number | null) =>
    next == null || prev == null ? 0 : next - prev;

  return {
    nodeId,
    action: target.allocated ? 'refund' : 'allocate',
    dpsDelta: null,
    dpsDeltaPct: null,
    ehpDelta: null,
    lifeDelta: delta(after.life, before.life),
    esDelta: after.energyShield - before.energyShield,
    manaDelta: after.manaFromIntelligenceAndGear - before.manaFromIntelligenceAndGear,
    spiritDelta: after.spiritTotal - before.spiritTotal,
    fireResDelta: after.resistances.fire - before.resistances.fire,
    coldResDelta: after.resistances.cold - before.resistances.cold,
    lightningResDelta: after.resistances.lightning - before.resistances.lightning,
    chaosResDelta: after.resistances.chaos - before.resistances.chaos,
  };
}

/**
 * Counts the allocation. It does not invent a refund, a new node, or an anoint recipe.
 */
export function generateTreeOptimizationPlan(
  build: Poe2Build,
  metrics: BuildMetrics,
): TreeOptimizationPlan {
  const unresolved = build.passiveAllocation?.unresolvedHashes.length || 0;
  const loaded = build.passiveNodes.some((node) => node.allocated);
  const summary = !loaded
    ? unresolved > 0
      ? `${build.characterName} has ${unresolved} passive hashes that are not in the pinned 1.0.1 tree. No nodes were invented to fill them in.`
      : `No passive tree is loaded for ${build.characterName}. Path of Mastery does not invent nodes, refunds, or anoint recipes.`
    : `${build.characterName} has ${metrics.allocatedPassives} allocated passive points, with ${metrics.weaponSet1Passives} on Set I, ${metrics.weaponSet2Passives} on Set II, and ${metrics.weaponSet3Passives} on Set III. Path of Mastery does not recommend refunds or anoints.`;

  return {
    summary,
    swaps: [],
    recommendedAnoint: null,
    weaponSetTip: `Weapon-set points are counted from the allocation only: Set I ${metrics.weaponSet1Passives}, Set II ${metrics.weaponSet2Passives}, Set III ${metrics.weaponSet3Passives}.`,
    providerUsed: 'Path Of Mastery (allocation audit, no swap solver)',
  };
}

export function generateBuiltInChatAdvice(
  build: Poe2Build,
  metrics: BuildMetrics,
  userMessage: string,
): string {
  const question = userMessage.toLowerCase();
  const lines: string[] = [];
  const levelLabel = build.level > 0 ? ` · Lv.${build.level}` : '';
  lines.push(`### ${build.characterName} (${build.ascendancy}${levelLabel})`);

  if (/\b(spirit|gem|gems|support|supports|reservation|aura|auras)\b/i.test(question)) {
    lines.push(
      `Known Spirit is **${metrics.spiritReserved} reserved / ${metrics.spiritTotal} total** (${metrics.spiritAvailable} left). ${metrics.spiritNote}`,
    );
    const mainSkill = build.skills.find((skill) => skill.category === 'Active');
    if (mainSkill) {
      const supports = mainSkill.supports.map((support) => support.name).filter(Boolean);
      lines.push(
        `Primary skill **${mainSkill.gemName}** (level ${mainSkill.gemLevel}) has ${supports.length ? supports.join(', ') : 'no parsed supports'}. Skill DPS is not calculated from supports.`,
      );
    }
  } else if (/\b(tree|passive|passives|anoint|respec|node|nodes)\b/i.test(question)) {
    const plan = generateTreeOptimizationPlan(build, metrics);
    lines.push(plan.summary);
    lines.push(plan.weaponSetTip);
    if (build.anointName) lines.push(`Saved anoint: **${build.anointName}**. A new anoint is not recommended.`);
  } else if (/\b(upgrade|upgrades|item|items|gear|buy|craft|crafting|weapon|boots)\b/i.test(question)) {
    lines.push(
      'Item comparison uses parsed flats and, for weapons, the panel damage already printed on the item. It does not project skill DPS.',
    );
    if (metrics.mainHandPanelDps != null) {
      lines.push(`Main-hand panel DPS on the equipped weapon is **${metrics.mainHandPanelDps.toLocaleString()}**.`);
    }
    lines.push('Paste a Ctrl+C item on the Item Upgrades tab to compare those parsed stats.');
  } else if (/\b(resist|resistance|resistances|res|chaos|survive|survivability|die|dying|tank|boss|bosses|ehp|life)\b/i.test(question)) {
    const lifeText = metrics.life == null ? 'not calculated' : metrics.life.toLocaleString();
    lines.push(
      `Life **${lifeText}**. Energy Shield **${metrics.energyShield.toLocaleString()}**. ${metrics.lifeNote}`,
    );
    lines.push(
      `Resistance bonuses: Fire ${metrics.resistances.fire}% / Cold ${metrics.resistances.cold}% / Lightning ${metrics.resistances.lightning}% / Chaos ${metrics.resistances.chaos}%. ${metrics.resistanceNote}`,
    );
    lines.push('Effective HP is not calculated.');
  } else {
    const lifeText = metrics.life == null ? 'not calculated' : metrics.life.toLocaleString();
    lines.push(
      `Life **${lifeText}** · Energy Shield **${metrics.energyShield.toLocaleString()}** · Spirit **${metrics.spiritReserved}/${metrics.spiritTotal}**. Skill DPS is not calculated.`,
    );
    if (metrics.reportedSkillDps != null) {
      lines.push(
        `This import already carried a reported skill DPS of ${metrics.reportedSkillDps.toLocaleString()}. That number was not recalculated.`,
      );
    }
    if (metrics.weaknesses[0]) lines.push(`Notable gap: ${metrics.weaknesses[0]}`);
    lines.push(
      'Ask about Spirit, the passive allocation, item stats, or resistances. External AI only runs after a Path of Exile login when this server is public.',
    );
  }

  return lines.join('\n\n');
}
