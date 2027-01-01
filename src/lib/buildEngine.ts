import type {
  BuildMetrics,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  TreeSwapRecommendation,
} from '../types/poe2.ts';
import { extractStatsFromModLines } from './itemParser.ts';

/**
 * Computes complete PoE 2 character sheet metrics (Life, ES, Mana, Spirit, Resists, EHP, DPS, Weaknesses)
 * from equipped gear, skills, and allocated passive tree nodes — independent of Path of Building.
 */
export function computeBuildMetrics(build: Poe2Build): BuildMetrics {
  let lifeFromGear = 0;
  let esFromGear = 0;
  let manaFromGear = 0;
  let armour = 0;
  let evasion = 0;
  let spiritFromGear = 0;
  let fireRes = -60; // PoE 2 Cruel endgame resistance penalty
  let coldRes = -60;
  let lightningRes = -60;
  let chaosRes = 0;

  let strength = build.baseAttributes.strength;
  let dexterity = build.baseAttributes.dexterity;
  let intelligence = build.baseAttributes.intelligence;

  for (const item of build.items) {
    lifeFromGear += item.stats.life;
    esFromGear += item.stats.energyShield;
    manaFromGear += item.stats.mana;
    armour += item.stats.armour;
    evasion += item.stats.evasion;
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
  for (const node of allocatedNodes) {
    const nodeStats = extractStatsFromModLines(node.stats);
    lifeFromGear += nodeStats.life;
    esFromGear += nodeStats.energyShield;
    manaFromGear += nodeStats.mana;
    armour += nodeStats.armour;
    evasion += nodeStats.evasion;
    spiritFromGear += nodeStats.spirit;
    fireRes += nodeStats.fireRes;
    coldRes += nodeStats.coldRes;
    lightningRes += nodeStats.lightningRes;
    chaosRes += nodeStats.chaosRes;
    strength += nodeStats.strength;
    dexterity += nodeStats.dexterity;
    intelligence += nodeStats.intelligence;
  }

  const hasCI = allocatedNodes.some((n) => n.name.toLowerCase().includes('chaos inoculation'));
  const hasMoM = allocatedNodes.some((n) => n.name.toLowerCase().includes('mind over matter'));
  const hasEB = allocatedNodes.some((n) => n.name.toLowerCase().includes('eldritch battery'));
  const hasBloodMagic = allocatedNodes.some((n) => n.name.toLowerCase().includes('blood magic'));

  // Passive multipliers derived from allocated categories
  const defenseNodes = allocatedNodes.filter((n) => n.category === 'Defense').length;
  const offenseNodes = allocatedNodes.filter((n) => n.category === 'Offense' || n.category === 'Crit' || n.category === 'Ailment').length;

  const baseLife = 40 + build.level * 12 + strength * 2 + lifeFromGear;
  let life = hasCI ? 1 : Math.round(baseLife * (hasBloodMagic ? 1.1 : 1));
  let energyShield = Math.round(esFromGear * (1 + defenseNodes * 0.24));
  let mana = hasBloodMagic ? 0 : Math.round(40 + build.level * 4 + intelligence * 2 + manaFromGear);

  if (hasEB) {
    mana += energyShield;
    energyShield = 0;
  }

  if (hasCI) {
    chaosRes = 100;
  }

  const totalArmour = Math.round(armour * (1 + defenseNodes * 0.22));
  const totalEvasion = Math.round(evasion * (1 + defenseNodes * 0.25));

  const spiritTotal = build.baseSpirit + spiritFromGear;
  const spiritReserved = build.skills.reduce((sum, s) => {
    const extraSupportSpirit = s.supports.reduce((acc, sup) => {
      const m = sup.effectSummary.match(/\+(\d+)\s*Spirit/i);
      return acc + (m ? Number(m[1]) : 0);
    }, 0);
    return sum + s.spiritCost + extraSupportSpirit;
  }, 0);
  const spiritAvailable = spiritTotal - spiritReserved;

  const avgEleRes = (Math.min(75, fireRes) + Math.min(75, coldRes) + Math.min(75, lightningRes)) / 3;
  const eleMitigationFactor = 1 / Math.max(0.25, 1 - avgEleRes / 100);
  const rawPool = life + energyShield + (hasMoM ? mana * 0.85 : 0);
  const effectiveHp = Math.round(rawPool * (eleMitigationFactor * 0.55) + totalArmour * 0.35 + totalEvasion * 0.38);

  const primarySkill = [...build.skills]
    .filter((s) => s.category === 'Active' && s.estimatedDps > 0)
    .sort((a, b) => b.estimatedDps - a.estimatedDps)[0];
  const primaryDps = primarySkill
    ? build.passiveNodes.length === 0
      ? Math.round(primarySkill.estimatedDps)
      : Math.round(primarySkill.estimatedDps * (1 + offenseNodes * 0.04))
    : 0;

  const allocatedPassives = allocatedNodes.reduce((sum, n) => sum + n.pointCost, 0);
  const weaponSet1Passives = allocatedNodes.filter((n) => n.weaponSet === 'Set I').reduce((sum, n) => sum + n.pointCost, 0);
  const weaponSet2Passives = allocatedNodes.filter((n) => n.weaponSet === 'Set II').reduce((sum, n) => sum + n.pointCost, 0);

  const weaknesses: string[] = [];
  const strengths: string[] = [];

  if (fireRes < 75) weaknesses.push(`Fire Resistance uncapped (${fireRes}% / 75%)`);
  if (coldRes < 75) weaknesses.push(`Cold Resistance uncapped (${coldRes}% / 75%)`);
  if (lightningRes < 75) weaknesses.push(`Lightning Resistance uncapped (${lightningRes}% / 75%)`);
  if (!hasCI && chaosRes < 45) weaknesses.push(`Low Chaos Resistance (${chaosRes}%) for T15+ Waystones`);
  if (spiritAvailable < 0) weaknesses.push(`Over-reserved Spirit by ${Math.abs(spiritAvailable)}`);
  if (spiritAvailable >= 30) weaknesses.push(`${spiritAvailable} unspent Spirit — room for a 30-Spirit defensive aura`);

  const boots = build.items.find((i) => i.slot === 'Boots');
  if (boots && boots.stats.movementSpeedPct < 30) {
    weaknesses.push(`Boots Movement Speed is ${boots.stats.movementSpeedPct}% (target 30–35% for Dodge Roll tempo)`);
  }

  if (fireRes >= 75 && coldRes >= 75 && lightningRes >= 75) strengths.push('All Elemental Resistances capped (75%+)');
  if (effectiveHp >= 14000) strengths.push(`Strong Effective HP cushion (${effectiveHp.toLocaleString()} EHP)`);
  if (primaryDps >= 140000) strengths.push(`Endgame-ready primary DPS (${primaryDps.toLocaleString()} est.)`);
  if (weaponSet2Passives > 0) strengths.push(`Active Dual Weapon Set II specialization (${weaponSet2Passives} pts)`);

  return {
    life,
    energyShield,
    mana,
    effectiveHp,
    armour: totalArmour,
    evasion: totalEvasion,
    spiritTotal,
    spiritReserved,
    spiritAvailable,
    resistances: {
      fire: fireRes,
      cold: coldRes,
      lightning: lightningRes,
      chaos: chaosRes,
    },
    attributes: {
      strength,
      dexterity,
      intelligence,
    },
    primaryDps,
    allocatedPassives,
    weaponSet1Passives,
    weaponSet2Passives,
    weaknesses,
    strengths,
  };
}

/**
 * Pure off-thread-safe calculation for hovering over a passive node on the Canvas:
 * simulates toggling the node (allocate <-> refund) and returns exact stat deltas.
 */
export function previewPassiveNodeToggle(
  build: Poe2Build,
  nodeId: string,
): PassiveNodePreviewDelta | null {
  const target = build.passiveNodes.find((n) => n.id === nodeId);
  if (!target || target.kind === 'Start') return null;

  const before = computeBuildMetrics(build);
  const simulatedBuild: Poe2Build = {
    ...build,
    passiveNodes: build.passiveNodes.map((n) =>
      n.id === nodeId ? { ...n, allocated: !n.allocated } : n,
    ),
  };
  const after = computeBuildMetrics(simulatedBuild);

  const dpsDelta = after.primaryDps - before.primaryDps;
  const dpsDeltaPct =
    before.primaryDps > 0
      ? Math.round((dpsDelta / before.primaryDps) * 1000) / 10
      : 0;

  return {
    nodeId,
    action: target.allocated ? 'refund' : 'allocate',
    dpsDelta,
    dpsDeltaPct,
    ehpDelta: after.effectiveHp - before.effectiveHp,
    lifeDelta: after.life - before.life,
    esDelta: after.energyShield - before.energyShield,
    manaDelta: after.mana - before.mana,
    spiritDelta: after.spiritTotal - before.spiritTotal,
    fireResDelta: after.resistances.fire - before.resistances.fire,
    coldResDelta: after.resistances.cold - before.resistances.cold,
    lightningResDelta: after.resistances.lightning - before.resistances.lightning,
    chaosResDelta: after.resistances.chaos - before.resistances.chaos,
  };
}

/**
 * Generates concrete, playstyle-tailored passive skill tree swaps (Refund -> Allocate),
 * amulet anoint recommendations, and Weapon Set I/II split advice.
 */
export function generateTreeOptimizationPlan(
  build: Poe2Build,
  metrics: BuildMetrics,
): TreeOptimizationPlan {
  const ps = build.playstyle;
  const allocated = build.passiveNodes.filter((n) => n.allocated && n.kind !== 'Start' && n.kind !== 'Ascendancy');
  const unallocated = build.passiveNodes.filter((n) => !n.allocated);

  const swaps: TreeSwapRecommendation[] = [];

  // Check if a spell build is using Controlled Destruction (no crit) while allocating Crit passives
  const hasControlledDestruction = build.skills.some((s) =>
    s.supports.some((sup) => sup.name.toLowerCase().includes('controlled destruction')),
  );

  if (hasControlledDestruction) {
    const critNode = allocated.find((n) => n.category === 'Crit');
    const defenseCandidate = unallocated.find((n) => n.category === 'Defense' && !n.name.includes('Chaos Inoculation'));
    const offenseCandidate = unallocated.find((n) => n.category === 'Offense');
    const targetNode = ps.defenseWeight >= 55 ? (defenseCandidate || offenseCandidate) : (offenseCandidate || defenseCandidate);

    if (critNode && targetNode) {
      swaps.push({
        refundNodeId: critNode.id,
        refundNodeName: critNode.name,
        allocateNodeId: targetNode.id,
        allocateNodeName: targetNode.name,
        priority: 'High',
        reason: `Your main skill runs Controlled Destruction (disables Critical Hits), so ${critNode.name} provides zero DPS. Reallocating into ${targetNode.name} directly serves your ${ps.contentFocus} setup.`,
        impactSummary: `Reclaims ${critNode.pointCost} dead points -> activates ${targetNode.stats[0] || targetNode.name}`,
      });
    }
  }

  // Defense-focused playstyle swap
  if (ps.defenseWeight >= 60) {
    const nonEssentialOffense = allocated.find(
      (n) =>
        (n.category === 'Offense' || n.category === 'Crit') &&
        !swaps.some((s) => s.refundNodeId === n.id),
    );
    const bestDefNode = unallocated.find(
      (n) =>
        n.category === 'Defense' &&
        !swaps.some((s) => s.allocateNodeId === n.id),
    );

    if (nonEssentialOffense && bestDefNode) {
      swaps.push({
        refundNodeId: nonEssentialOffense.id,
        refundNodeName: nonEssentialOffense.name,
        allocateNodeId: bestDefNode.id,
        allocateNodeName: bestDefNode.name,
        priority: metrics.resistances.chaos < 40 || ps.contentFocus === 'Pinnacle Bosses' ? 'High' : 'Medium',
        reason: `With survivability weighted at ${ps.defenseWeight}% for ${ps.contentFocus}, trading ${nonEssentialOffense.name} for ${bestDefNode.name} smooths out burst damage spikes.`,
        impactSummary: `Net survivability gain: ${bestDefNode.stats[0] || bestDefNode.name}`,
      });
    }
  }

  // Bossing / Combo playstyle swap
  if (ps.bossingWeight >= 60 || ps.archetype === 'Weapon-Swap Combo') {
    const clearNode = allocated.find(
      (n) =>
        n.weaponSet === 'Set I' &&
        !swaps.some((s) => s.refundNodeId === n.id),
    );
    const bossNode = unallocated.find(
      (n) =>
        (n.weaponSet === 'Set II' || n.category === 'Offense') &&
        !swaps.some((s) => s.allocateNodeId === n.id),
    );

    if (clearNode && bossNode) {
      swaps.push({
        refundNodeId: clearNode.id,
        refundNodeName: clearNode.name,
        allocateNodeId: bossNode.id,
        allocateNodeName: bossNode.name,
        priority: 'Medium',
        reason: `Your bossing priority (${ps.bossingWeight}%) rewards single-target burst over map-clear speed. Moving points from Set I (${clearNode.name}) to ${bossNode.name} sharpens Pinnacle kills.`,
        impactSummary: `Higher single-target ceiling: ${bossNode.stats[0] || bossNode.name}`,
      });
    }
  }

  // Guarantee at least one concrete suggestion if unallocated high-value nodes exist
  if (swaps.length === 0 && allocated.length > 0 && unallocated.length > 0) {
    const lowestPriorityAllocated = allocated[allocated.length - 1];
    const topUnallocated = unallocated[0];
    swaps.push({
      refundNodeId: lowestPriorityAllocated.id,
      refundNodeName: lowestPriorityAllocated.name,
      allocateNodeId: topUnallocated.id,
      allocateNodeName: topUnallocated.name,
      priority: 'Medium',
      reason: `Tests an alternative branch toward ${topUnallocated.name} tuned to your ${ps.archetype} preference (${ps.budgetTier}).`,
      impactSummary: `${topUnallocated.stats[0] || topUnallocated.name}`,
    });
  }

  const classKey = build.className.toLowerCase();
  const hasQuiver = build.items.some((i) => i.baseType.toLowerCase().includes('quiver'));
  const recommendedAnoint =
    classKey.includes('sorceress') || classKey.includes('witch')
      ? ps.defenseWeight >= 65
        ? {
            notable: 'Patient Barrier',
            distilledEmotions: 'Distilled Paranoia + Distilled Fear + Distilled Despair',
            reason: 'Saves travel points on the upper Energy Shield wheel so you can invest into Stun Threshold or Chaos mitigation.',
          }
        : {
            notable: 'Wild Storm',
            distilledEmotions: 'Distilled Envy + Distilled Suffering + Distilled Isolation',
            reason: '15% more Maximum Lightning Damage scales top-end spell and Archmage damage cleanly.',
          }
      : classKey.includes('warrior') || classKey.includes('duelist')
        ? {
            notable: 'Unnatural Resilience',
            distilledEmotions: 'Distilled Greed + Distilled Despair + Distilled Disgust',
            reason: 'Adds +2% Maximum Elemental Resistances without stretching across the outer Strength highway.',
          }
        : classKey.includes('ranger') || hasQuiver
          ? {
              notable: 'Master Fletching',
              distilledEmotions: 'Distilled Ire + Distilled Paranoia + Distilled Guilt',
              reason: 'Scales every affix on your equipped Quiver by 30%, multiplying +Projectile Levels and flat elemental rolls.',
            }
          : classKey.includes('monk')
            ? {
                notable: 'Subterfuge Mask',
                distilledEmotions: 'Distilled Paranoia + Distilled Envy + Distilled Greed',
                reason: 'Converts Helmet Energy Shield into Evasion Rating for high-tempo hybrid ES/Evasion Monk setups.',
              }
            : {
                notable: 'Spaghettification',
                distilledEmotions: 'Distilled Despair + Distilled Paranoia + Distilled Isolation',
                reason: 'Adds Chaos Resistance, Movement Speed, and Attributes across non-quiver endgame setups.',
              };

  const weaponSetTip =
    ps.comboTolerance < 40
      ? `Low-APM setup (${ps.comboTolerance}% combo tolerance): keep 90% of points on Shared/Set I and bind only your single boss curse or warcry to Set II so the swap happens automatically.`
      : `Dual-Set optimization: allocate up to 24 points on Weapon Set II dedicated to Curse Magnitude / Exposure / Cooldown Burst while keeping Weapon Set I tuned for Projectile Speed & AoE clear.`;

  const levelLabel = build.level > 0 ? `, Lv.${build.level}` : '';
  return {
    summary: `Analyzed ${build.characterName} (${build.ascendancy}${levelLabel}) for ${ps.archetype} in ${ps.contentFocus}. Found ${swaps.length} targeted passive swap${swaps.length === 1 ? '' : 's'} and an optimal Distilled Emotion anoint.`,
    swaps,
    recommendedAnoint,
    weaponSetTip,
    providerUsed: 'Path Of Mastery Built-in Theorycraft Engine',
  };
}

/**
 * Built-in deterministic PoE 2 advisor response when no external AI subscription env var is active,
 * or when the user selects the Built-in PoE 2 Engine.
 */
export function generateBuiltInChatAdvice(
  build: Poe2Build,
  metrics: BuildMetrics,
  userMessage: string,
): string {
  const q = userMessage.toLowerCase();
  const ps = build.playstyle;
  const lines: string[] = [];

  lines.push(`### ${build.characterName} (${build.ascendancy}${build.level > 0 ? ` · Lv.${build.level}` : ''})`);

  if (/\b(spirit|gem|gems|support|supports|reservation|aura|auras)\b/i.test(q)) {
    lines.push(
      `You are reserving **${metrics.spiritReserved} / ${metrics.spiritTotal} Spirit** (${metrics.spiritAvailable} available).`,
    );
    const mainSkill = build.skills.find((s) => s.category === 'Active');
    if (mainSkill) {
      lines.push(
        `Your primary skill **${mainSkill.gemName} (Lv.${mainSkill.gemLevel})** currently runs ${mainSkill.supports.map((s) => s.name).join(', ') || 'no support gems'}. Remember that PoE 2 Support Gems are unique per build, so reserve your highest-impact multipliers (Considered Casting / Martial Tempo / Inspiration) for your main skill first.`,
      );
    }
    if (metrics.spiritAvailable >= 30) {
      lines.push(`With **${metrics.spiritAvailable} Spirit** free, you can add a 30-Spirit persistent buff without replacing gear.`);
    }
  } else if (/\b(tree|passive|passives|anoint|respec|node|nodes)\b/i.test(q)) {
    const plan = generateTreeOptimizationPlan(build, metrics);
    lines.push(plan.summary);
    for (const swap of plan.swaps) {
      lines.push(`- **Swap (${swap.priority}):** Refund *${swap.refundNodeName}* -> Allocate *${swap.allocateNodeName}*. ${swap.reason}`);
    }
    lines.push(`- **Amulet Anoint:** *${plan.recommendedAnoint.notable}* (${plan.recommendedAnoint.distilledEmotions}) — ${plan.recommendedAnoint.reason}`);
  } else if (/\b(upgrade|upgrades|item|items|gear|buy|craft|crafting|weapon|boots)\b/i.test(q)) {
    const lowestRes = Math.min(metrics.resistances.fire, metrics.resistances.cold, metrics.resistances.lightning);
    const boots = build.items.find((i) => i.slot === 'Boots');
    const weapon = build.items.find((i) => i.slot === 'MainHand');
    lines.push(`For your **${ps.budgetTier}** budget and **${ps.archetype}** playstyle, target these slots first:`);
    if (weapon) {
      lines.push(`1. **Main Hand (${weapon.name})**: Biggest DPS multiplier slot. Look for +1 higher Skill Gem Levels or a higher-tier flat damage roll before spending divines on jewellery.`);
    }
    if (boots && boots.stats.movementSpeedPct < 35) {
      lines.push(`2. **Boots (${boots.name})**: Currently ${boots.stats.movementSpeedPct}% Movement Speed. Upgrading to 35% MS directly improves Dodge Roll safety and Waystone clear speed.`);
    }
    if (metrics.resistances.chaos < 50 || lowestRes < 75) {
      lines.push(`3. **Jewellery & Runes**: Patch ${lowestRes < 75 ? 'uncapped Elemental Resistance' : `Chaos Resistance (${metrics.resistances.chaos}%)`} using Soul Cores of Tacati or an Amethyst Ring upgrade.`);
    }
    lines.push(`Tip: Copy any trade item with **Ctrl+C** in Path of Exile 2 and paste it into the **Item Upgrades** tab for exact DPS & EHP deltas.`);
  } else if (/\b(resist|resistance|resistances|res|chaos|survive|survivability|die|dying|tank|boss|bosses|ehp)\b/i.test(q)) {
    lines.push(
      `Your current defensive snapshot is **${metrics.effectiveHp.toLocaleString()} EHP** (${metrics.life.toLocaleString()} Life · ${metrics.energyShield.toLocaleString()} ES · Fire ${metrics.resistances.fire}% / Cold ${metrics.resistances.cold}% / Lightning ${metrics.resistances.lightning}% / Chaos ${metrics.resistances.chaos}%).`,
    );
    if (metrics.weaknesses.length > 0) {
      lines.push(`**Priority Fixes for ${ps.contentFocus}:**`);
      for (const w of metrics.weaknesses.slice(0, 3)) {
        lines.push(`- ${w}`);
      }
    }
    if (metrics.spiritAvailable >= 30) {
      lines.push(
        `- You have **${metrics.spiritAvailable} unspent Spirit** — socket a 30-Spirit defensive layer (Grim Feast for ES overflow, Wind Dancer for Evasion, or Scavenged Plating for Armour) immediately.`,
      );
    }
  } else {
    lines.push(
      `Tuned for **${ps.archetype}** focusing on **${ps.contentFocus}** (${ps.bossingWeight}% Bossing / ${ps.defenseWeight}% Defense).`,
    );
    lines.push(
      `- **Est. Primary DPS:** ${metrics.primaryDps > 0 ? metrics.primaryDps.toLocaleString() : 'Not reported'} · **Effective HP:** ${metrics.effectiveHp.toLocaleString()} · **Spirit:** ${metrics.spiritReserved}/${metrics.spiritTotal}`,
    );
    if (metrics.weaknesses.length > 0) {
      lines.push(`- **Top Bottleneck:** ${metrics.weaknesses[0]}`);
    }
    const plan = generateTreeOptimizationPlan(build, metrics);
    if (plan.swaps[0]) {
      lines.push(`- **Quick Tree Win:** Refund *${plan.swaps[0].refundNodeName}* -> Allocate *${plan.swaps[0].allocateNodeName}*.`);
    }
    lines.push(`Ask me about **item upgrades**, **passive tree respecs**, **Spirit/gem links**, or **boss survivability** — or connect OpenAI, Claude, OpenRouter, or Ollama in your server environment to route questions to your AI subscription.`);
  }

  return lines.join('\n\n');
}
