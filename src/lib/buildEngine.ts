import type {
  BuildMetrics,
  CalculationOptions,
  PassiveNode,
  PassiveNodePreviewDelta,
  Poe2Build,
  StatBreakdown,
  TreeOptimizationPlan,
  TreeSwapRecommendation,
  UnmodeledModEntry,
} from '../types/poe2.ts';
import {
  CAMPAIGN_STAGE_PENALTIES,
  applyPoe2Scaling,
  normalizeCalculationOptions,
} from './stats.ts';
import { extractStatsWithProvenance } from './itemParser.ts';
import { resolveAscendancyHooks } from './ascendancyRegistry.ts';

const WEAPON_SLOTS = new Set(['MainHand', 'OffHand', 'WeaponSet2Main', 'WeaponSet2Off']);

const SUPPORT_ATTRIBUTE_MAP: Record<string, 'Strength' | 'Dexterity' | 'Intelligence'> = {
  // Strength supports (+5 STR each)
  brutality: 'Strength',
  'heft': 'Strength',
  'heavy swing': 'Strength',
  'fist of war': 'Strength',
  'aftershock': 'Strength',
  'impact shockwave': 'Strength',
  'meat shield': 'Strength',
  'life tap': 'Strength',
  'lifetap': 'Strength',
  'inspiration': 'Strength',
  'fire infusion': 'Strength',
  'immolate': 'Strength',
  'magnified effect': 'Strength',
  'vitality': 'Strength',
  'persistence': 'Strength',
  'armour explosion': 'Strength',
  'splinter': 'Strength',
  'rage': 'Strength',
  'devastate': 'Strength',
  // Dexterity supports (+5 DEX each)
  'martial tempo': 'Dexterity',
  'acceleration': 'Dexterity',
  'chain': 'Dexterity',
  'pierce': 'Dexterity',
  'scattershot': 'Dexterity',
  'fork': 'Dexterity',
  'swift affliction': 'Dexterity',
  'deadly poison': 'Dexterity',
  'cold infusion': 'Dexterity',
  'primal armament': 'Dexterity',
  'mobility': 'Dexterity',
  'fast forward': 'Dexterity',
  'second wind': 'Dexterity',
  'withering touch': 'Dexterity',
  'pin': 'Dexterity',
  'precision': 'Dexterity',
  'herbalism': 'Dexterity',
  // Intelligence supports (+5 INT each)
  'arcane tempo': 'Intelligence',
  'controlled destruction': 'Intelligence',
  'considered casting': 'Intelligence',
  'unleash': 'Intelligence',
  'spell echo': 'Intelligence',
  'concentrated effect': 'Intelligence',
  'lightning infusion': 'Intelligence',
  'conduction': 'Intelligence',
  'overcharge': 'Intelligence',
  'heightened curse': 'Intelligence',
  'focused curse': 'Intelligence',
  'clarity': 'Intelligence',
  'arcane surge': 'Intelligence',
  'elemental focus': 'Intelligence',
  'chaos mastery': 'Intelligence',
  'lightning mastery': 'Intelligence',
  'fire mastery': 'Intelligence',
  'cold mastery': 'Intelligence',
  'minion mastery': 'Intelligence',
  'feeding frenzy': 'Intelligence',
};

export function inferSupportAttribute(
  supportName: string,
  tag?: string,
  explicitAttr?: 'Strength' | 'Dexterity' | 'Intelligence',
): 'Strength' | 'Dexterity' | 'Intelligence' {
  if (explicitAttr) return explicitAttr;
  const key = supportName.trim().toLowerCase();
  if (SUPPORT_ATTRIBUTE_MAP[key]) return SUPPORT_ATTRIBUTE_MAP[key];
  const combined = `${key} ${(tag || '').toLowerCase()}`;
  if (/\b(melee|slam|fire|armour|stun|life|aoe|duration|warcry)\b/.test(combined)) return 'Strength';
  if (/\b(projectile|bow|poison|cold|speed|attack|evasion|bleed|movement)\b/.test(combined)) return 'Dexterity';
  return 'Intelligence';
}

/**
 * Matches a categorized PoE 2 "+X to Level of all <Tag> Skills" key against a skill's tags.
 * E.g. "Chaos Spell" requires BOTH "chaos" AND "spell"; "Spell" requires "spell"; "All" matches every skill.
 */
export function skillMatchesLevelTag(skillTags: string[], bonusTag: string): boolean {
  const norm = bonusTag.trim().toLowerCase();
  if (!norm || norm === 'all') return true;
  const requiredTokens = norm.split(/\s+/).filter(Boolean);
  const tagSet = new Set(skillTags.map((t) => t.trim().toLowerCase()));
  return requiredTokens.every((tok) => {
    if (tagSet.has(tok)) return true;
    // Elemental matches Fire / Cold / Lightning
    if (tok === 'elemental') {
      return tagSet.has('fire') || tagSet.has('cold') || tagSet.has('lightning') || tagSet.has('elemental');
    }
    return false;
  });
}

/**
 * Guardrail #5: Path of Exile 2 disallows Weapon Set I/II-specific allocation on Keystones and Jewel sockets.
 */
export function isWeaponSetRestrictedNode(node: Pick<PassiveNode, 'kind'>): boolean {
  return node.kind === 'Keystone' || node.kind === 'Jewel';
}

export function canAssignNodeWeaponSet(
  node: Pick<PassiveNode, 'kind'>,
  weaponSet: PassiveNode['weaponSet'],
): boolean {
  return !isWeaponSetRestrictedNode(node) || weaponSet === 'Shared';
}

export interface PassiveTreeGraph {
  nodeMap: Map<string, PassiveNode>;
  adjacency: Map<string, string[]>;
}

/**
 * Builds an undirected adjacency index once for O(V+E) BFS queries over 1,500+ node trees.
 */
export function buildPassiveTreeGraph(nodes: PassiveNode[]): PassiveTreeGraph {
  const nodeMap = new Map<string, PassiveNode>();
  const adjacency = new Map<string, string[]>();

  for (const n of nodes) {
    nodeMap.set(n.id, n);
    adjacency.set(n.id, []);
  }
  for (const n of nodes) {
    const list = adjacency.get(n.id)!;
    for (const targetId of n.connections) {
      if (!nodeMap.has(targetId) || targetId === n.id) continue;
      if (!list.includes(targetId)) list.push(targetId);
      const rev = adjacency.get(targetId)!;
      if (!rev.includes(n.id)) rev.push(n.id);
    }
  }
  return { nodeMap, adjacency };
}

/**
 * Computes multi-node shortest-path BFS from the allocated frontier to an unallocated target node,
 * or determines affected nodes on refund. Enforces Weapon Set restrictions on Keystones and Jewel sockets.
 */
export function computePassivePathBfs(
  nodes: PassiveNode[],
  targetNodeId: string,
  graph?: PassiveTreeGraph,
  requestedWeaponSet: PassiveNode['weaponSet'] = 'Shared',
): {
  action: 'allocate' | 'refund';
  pathNodeIds: string[];
  pathPointCost: number;
  weaponSetAllowed: boolean;
} | null {
  const g = graph ?? buildPassiveTreeGraph(nodes);
  const target = g.nodeMap.get(targetNodeId);
  if (!target || target.kind === 'Start') return null;

  const weaponSetAllowed = canAssignNodeWeaponSet(target, requestedWeaponSet);

  if (target.allocated) {
    // Refund: check if removing target disconnects any allocated nodes from Start node(s)
    const starts = nodes.filter((n) => n.allocated && n.kind === 'Start');
    if (starts.length === 0) {
      return {
        action: 'refund',
        pathNodeIds: [target.id],
        pathPointCost: target.pointCost,
        weaponSetAllowed: true,
      };
    }

    const reachable = new Set<string>();
    const queue: string[] = [];
    for (const s of starts) {
      if (s.id === target.id) continue;
      reachable.add(s.id);
      queue.push(s.id);
    }
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      const neighbors = g.adjacency.get(curr) || [];
      for (const nextId of neighbors) {
        if (nextId === target.id || reachable.has(nextId)) continue;
        const nextNode = g.nodeMap.get(nextId);
        if (nextNode?.allocated) {
          reachable.add(nextId);
          queue.push(nextId);
        }
      }
    }

    const refundedIds: string[] = [];
    let pointCost = 0;
    for (const n of nodes) {
      if (n.allocated && n.kind !== 'Start' && !reachable.has(n.id)) {
        refundedIds.push(n.id);
        pointCost += n.pointCost;
      }
    }
    if (refundedIds.length === 0) {
      refundedIds.push(target.id);
      pointCost = target.pointCost;
    }

    return {
      action: 'refund',
      pathNodeIds: refundedIds,
      pathPointCost: pointCost,
      weaponSetAllowed: true,
    };
  }

  // Allocate: BFS from all currently allocated nodes to targetNodeId
  const parent = new Map<string, string | null>();
  const visited = new Set<string>();
  const queue: string[] = [];

  for (const n of nodes) {
    if (n.allocated) {
      visited.add(n.id);
      parent.set(n.id, null);
      queue.push(n.id);
    }
  }

  if (queue.length === 0) {
    return {
      action: 'allocate',
      pathNodeIds: [target.id],
      pathPointCost: target.pointCost,
      weaponSetAllowed,
    };
  }

  let found = false;
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    if (curr === target.id) {
      found = true;
      break;
    }
    const neighbors = g.adjacency.get(curr) || [];
    for (const nextId of neighbors) {
      if (visited.has(nextId)) continue;
      const nextNode = g.nodeMap.get(nextId);
      if (!nextNode) continue;
      // Guardrail #5: if allocating for Weapon Set I/II, do not traverse/allocate Keystones or Jewel sockets
      if (requestedWeaponSet !== 'Shared' && isWeaponSetRestrictedNode(nextNode)) {
        continue;
      }
      visited.add(nextId);
      parent.set(nextId, curr);
      queue.push(nextId);
    }
  }

  if (!found) {
    return {
      action: 'allocate',
      pathNodeIds: [target.id],
      pathPointCost: target.pointCost,
      weaponSetAllowed,
    };
  }

  const path: string[] = [];
  let cursor: string | null | undefined = target.id;
  while (cursor) {
    const node = g.nodeMap.get(cursor);
    if (node && !node.allocated) {
      path.push(cursor);
    }
    cursor = parent.get(cursor);
  }
  path.reverse();

  let pathPointCost = 0;
  let allAllowed = weaponSetAllowed;
  for (const id of path) {
    const node = g.nodeMap.get(id);
    if (node) {
      pathPointCost += node.pointCost;
      if (!canAssignNodeWeaponSet(node, requestedWeaponSet)) {
        allAllowed = false;
      }
    }
  }

  return {
    action: 'allocate',
    pathNodeIds: path,
    pathPointCost,
    weaponSetAllowed: allAllowed,
  };
}

/**
 * Computes complete PoE 2 character sheet metrics using verified Path of Exile 2 formulas,
 * strict PoE 2 conversion ordering (base conversion before % increased scaling, zero double-dipping),
 * full Keystone mechanics, Chaos 2x ES damage, Campaign Stage + Quest Rewards, and per-stat provenance.
 */
export function computeBuildMetrics(
  build: Poe2Build,
  options?: Partial<CalculationOptions>,
): BuildMetrics {
  const opts = normalizeCalculationOptions(options);
  const stageMeta = CAMPAIGN_STAGE_PENALTIES[opts.campaignStage];

  let flatLife = 0;
  let flatEs = 0;
  let flatMana = 0;
  let flatArmour = 0;
  let flatEvasion = 0;
  let spiritFromGearAndPassives = 0;

  let globalIncLifePct = 0;
  let globalIncEsPct = 0;
  let globalIncManaPct = 0;
  let globalIncArmourPct = 0;
  let globalIncEvasionPct = 0;
  let globalRedLifePct = 0;
  let globalRedEsPct = 0;
  let globalRedManaPct = 0;
  let globalRedArmourPct = 0;
  let globalRedEvasionPct = 0;

  const moreLifePct: number[] = [];
  const lessLifePct: number[] = [];
  const moreEsPct: number[] = [];
  const lessEsPct: number[] = [];
  const moreManaPct: number[] = [];
  const lessManaPct: number[] = [];
  const moreArmourPct: number[] = [];
  const lessArmourPct: number[] = [];
  const moreEvasionPct: number[] = [];
  const lessEvasionPct: number[] = [];

  let bonusMaxFireRes = 0;
  let bonusMaxColdRes = 0;
  let bonusMaxLightningRes = 0;
  let bonusMaxChaosRes = 0;
  let totalGainAsExtraPct = 0;

  const skillLevelBonuses: Record<string, number> = {};
  const addSkillLevelBonuses = (map?: Record<string, number>) => {
    if (!map) return;
    for (const [tag, val] of Object.entries(map)) {
      if (!tag || !Number.isFinite(val) || val === 0) continue;
      skillLevelBonuses[tag] = (skillLevelBonuses[tag] || 0) + val;
    }
  };

  const questFireRes = (opts.questRewards.act3FireRes ? 10 : 0) + (opts.questRewards.act4TattooEleRes ? 5 : 0);
  const questColdRes = (opts.questRewards.act1ColdRes ? 10 : 0) + (opts.questRewards.act4TattooEleRes ? 5 : 0);
  const questLightningRes =
    (opts.questRewards.act2LightningRes ? 10 : 0) + (opts.questRewards.act4TattooEleRes ? 5 : 0);

  let gearAndNodeFireRes = 0;
  let gearAndNodeColdRes = 0;
  let gearAndNodeLightningRes = 0;
  let gearAndNodeChaosRes = 0;

  let strength = build.baseAttributes.strength;
  let dexterity = build.baseAttributes.dexterity;
  let intelligence = build.baseAttributes.intelligence;

  const unmodeledMods: UnmodeledModEntry[] = [];

  const allocatedNodes = build.passiveNodes.filter((n) => n.allocated);
  // Resolve verified Ascendancy Modifier Hooks across all 10 PoE 2 1.0 classes / 27 Ascendancies
  const ascendancyAdj = resolveAscendancyHooks(build, allocatedNodes);
  const smallPassiveMult = ascendancyAdj.smallPassiveEffectMultiplier;

  for (const item of build.items) {
    flatLife += item.stats.life;
    flatEs += item.stats.energyShield;
    flatMana += item.stats.mana;
    flatArmour += item.stats.armour;
    flatEvasion += item.stats.evasion;
    spiritFromGearAndPassives += item.stats.spirit;
    gearAndNodeFireRes += item.stats.fireRes;
    gearAndNodeColdRes += item.stats.coldRes;
    gearAndNodeLightningRes += item.stats.lightningRes;
    gearAndNodeChaosRes += item.stats.chaosRes;
    bonusMaxFireRes += item.stats.maxFireRes || 0;
    bonusMaxColdRes += item.stats.maxColdRes || 0;
    bonusMaxLightningRes += item.stats.maxLightningRes || 0;
    bonusMaxChaosRes += item.stats.maxChaosRes || 0;
    strength += item.stats.strength;
    dexterity += item.stats.dexterity;
    intelligence += item.stats.intelligence;

    // Only global % increased values remain on item.stats because local armour/weapon/sceptre mods were consumed at parse time
    globalIncLifePct += item.stats.increasedLifePct || 0;
    globalIncEsPct += item.stats.increasedEnergyShieldPct || 0;
    globalIncManaPct += item.stats.increasedManaPct || 0;
    globalIncArmourPct += item.stats.increasedArmourPct || 0;
    globalIncEvasionPct += item.stats.increasedEvasionPct || 0;
    globalRedLifePct += item.stats.reducedLifePct || 0;
    globalRedEsPct += item.stats.reducedEnergyShieldPct || 0;
    globalRedManaPct += item.stats.reducedManaPct || 0;
    globalRedArmourPct += item.stats.reducedArmourPct || 0;
    globalRedEvasionPct += item.stats.reducedEvasionPct || 0;

    if (item.stats.moreLifePct?.length) moreLifePct.push(...item.stats.moreLifePct);
    if (item.stats.lessLifePct?.length) lessLifePct.push(...item.stats.lessLifePct);
    if (item.stats.moreEnergyShieldPct?.length) moreEsPct.push(...item.stats.moreEnergyShieldPct);
    if (item.stats.lessEnergyShieldPct?.length) lessEsPct.push(...item.stats.lessEnergyShieldPct);
    if (item.stats.moreManaPct?.length) moreManaPct.push(...item.stats.moreManaPct);
    if (item.stats.lessManaPct?.length) lessManaPct.push(...item.stats.lessManaPct);
    if (item.stats.moreArmourPct?.length) moreArmourPct.push(...item.stats.moreArmourPct);
    if (item.stats.lessArmourPct?.length) lessArmourPct.push(...item.stats.lessArmourPct);
    if (item.stats.moreEvasionPct?.length) moreEvasionPct.push(...item.stats.moreEvasionPct);
    if (item.stats.lessEvasionPct?.length) lessEvasionPct.push(...item.stats.lessEvasionPct);

    totalGainAsExtraPct += item.stats.gainAsExtraPct || 0;
    addSkillLevelBonuses(item.stats.skillLevelBonuses);

    if (Array.isArray(item.unmodeledMods)) {
      for (const modText of item.unmodeledMods) {
        unmodeledMods.push({ source: `${item.slot}: ${item.name}`, text: modText });
      }
    }
  }

  for (const node of allocatedNodes) {
    // Skip parsing stats of Ascendancy nodes handled directly by the Ascendancy Hook Registry
    if (node.kind === 'Ascendancy') {
      continue;
    }
    const parsedNode = extractStatsWithProvenance(node.stats, {}, { isLocalSlot: false });
    const ns = parsedNode.stats;
    // Titan Hulking Form scales Small Passive Skills by 1.5x (floor per PoE 2 integer truncation)
    const scaleSmall = (v: number) => (node.kind === 'Small' && smallPassiveMult !== 1 ? Math.floor(v * smallPassiveMult) : v);

    flatLife += scaleSmall(ns.life);
    flatEs += scaleSmall(ns.energyShield);
    flatMana += scaleSmall(ns.mana);
    flatArmour += scaleSmall(ns.armour);
    flatEvasion += scaleSmall(ns.evasion);
    spiritFromGearAndPassives += scaleSmall(ns.spirit);
    gearAndNodeFireRes += scaleSmall(ns.fireRes);
    gearAndNodeColdRes += scaleSmall(ns.coldRes);
    gearAndNodeLightningRes += scaleSmall(ns.lightningRes);
    gearAndNodeChaosRes += scaleSmall(ns.chaosRes);
    bonusMaxFireRes += ns.maxFireRes || 0;
    bonusMaxColdRes += ns.maxColdRes || 0;
    bonusMaxLightningRes += ns.maxLightningRes || 0;
    bonusMaxChaosRes += ns.maxChaosRes || 0;
    strength += scaleSmall(ns.strength);
    dexterity += scaleSmall(ns.dexterity);
    intelligence += scaleSmall(ns.intelligence);

    globalIncLifePct += scaleSmall(ns.increasedLifePct);
    globalIncEsPct += scaleSmall(ns.increasedEnergyShieldPct);
    globalIncManaPct += scaleSmall(ns.increasedManaPct);
    globalIncArmourPct += scaleSmall(ns.increasedArmourPct);
    globalIncEvasionPct += scaleSmall(ns.increasedEvasionPct);
    globalRedLifePct += scaleSmall(ns.reducedLifePct || 0);
    globalRedEsPct += scaleSmall(ns.reducedEnergyShieldPct || 0);
    globalRedManaPct += scaleSmall(ns.reducedManaPct || 0);
    globalRedArmourPct += scaleSmall(ns.reducedArmourPct || 0);
    globalRedEvasionPct += scaleSmall(ns.reducedEvasionPct || 0);

    if (ns.moreLifePct?.length) moreLifePct.push(...ns.moreLifePct);
    if (ns.lessLifePct?.length) lessLifePct.push(...ns.lessLifePct);
    if (ns.moreEnergyShieldPct?.length) moreEsPct.push(...ns.moreEnergyShieldPct);
    if (ns.lessEnergyShieldPct?.length) lessEsPct.push(...ns.lessEnergyShieldPct);
    if (ns.moreManaPct?.length) moreManaPct.push(...ns.moreManaPct);
    if (ns.lessManaPct?.length) lessManaPct.push(...ns.lessManaPct);
    if (ns.moreArmourPct?.length) moreArmourPct.push(...ns.moreArmourPct);
    if (ns.lessArmourPct?.length) lessArmourPct.push(...ns.lessArmourPct);
    if (ns.moreEvasionPct?.length) moreEvasionPct.push(...ns.moreEvasionPct);
    if (ns.lessEvasionPct?.length) lessEvasionPct.push(...ns.lessEvasionPct);

    totalGainAsExtraPct += ns.gainAsExtraPct;
    addSkillLevelBonuses(ns.skillLevelBonuses);

    for (const modText of parsedNode.unmodeledMods) {
      unmodeledMods.push({ source: `Passive: ${node.name}`, text: modText });
    }
  }

  // Apply verified Ascendancy hook adjustments & route unimplemented Ascendancy notables to unmodeledMods[]
  flatLife += ascendancyAdj.flatLife;
  flatMana += ascendancyAdj.flatMana;
  flatArmour += ascendancyAdj.flatArmour;
  spiritFromGearAndPassives += ascendancyAdj.flatSpirit;
  gearAndNodeFireRes += ascendancyAdj.fireRes;
  gearAndNodeColdRes += ascendancyAdj.coldRes;
  gearAndNodeLightningRes += ascendancyAdj.lightningRes;
  gearAndNodeChaosRes += ascendancyAdj.chaosRes;
  bonusMaxFireRes += ascendancyAdj.maxFireRes;
  bonusMaxColdRes += ascendancyAdj.maxColdRes;
  bonusMaxLightningRes += ascendancyAdj.maxLightningRes;
  bonusMaxChaosRes += ascendancyAdj.maxChaosRes;
  if (ascendancyAdj.moreArmourPct.length) moreArmourPct.push(...ascendancyAdj.moreArmourPct);
  if (ascendancyAdj.moreLifePct.length) moreLifePct.push(...ascendancyAdj.moreLifePct);
  for (const u of ascendancyAdj.unmodeledAscendancyMods) {
    unmodeledMods.push(u);
  }

  // Detect active PoE 2 Keystones
  const hasCI = allocatedNodes.some((n) => n.name.toLowerCase().includes('chaos inoculation'));
  const hasMoM = allocatedNodes.some((n) => n.name.toLowerCase().includes('mind over matter'));
  const hasEB = allocatedNodes.some((n) => n.name.toLowerCase().includes('eldritch battery'));
  const hasBloodMagic = allocatedNodes.some((n) => n.name.toLowerCase().includes('blood magic'));
  const hasGiantsBlood = allocatedNodes.some((n) => /giant'?s blood/i.test(n.name));
  const hasIronReflexes = allocatedNodes.some((n) => n.name.toLowerCase().includes('iron reflexes'));

  const lifePerStrength: 1 | 2 = hasGiantsBlood ? 1 : 2;
  const effectiveLifePerStr = ascendancyAdj.doubleInherentAttributes ? lifePerStrength * 2 : lifePerStrength;
  const effectiveManaPerInt = ascendancyAdj.doubleInherentAttributes ? 4 : 2;
  const weaponAttrReqMultiplier: 1 | 3 = hasGiantsBlood ? 3 : 1;
  const manaCostMultiplier = hasEB ? 2 : 1;
  const manaRegenMultiplier = hasMoM ? 0.5 : 1;

  // Check weapon attribute requirements (3x under Giant's Blood)
  const unmetWeaponReqs: string[] = [];
  for (const item of build.items) {
    if (!WEAPON_SLOTS.has(item.slot) || !item.requirements) continue;
    const reqStr = (item.requirements.strength || 0) * weaponAttrReqMultiplier;
    const reqDex = (item.requirements.dexterity || 0) * weaponAttrReqMultiplier;
    const reqInt = (item.requirements.intelligence || 0) * weaponAttrReqMultiplier;
    if (reqStr > strength) {
      unmetWeaponReqs.push(`${item.name} requires ${reqStr} Strength (have ${strength}${hasGiantsBlood ? ' · 3× Giant’s Blood' : ''})`);
    }
    if (reqDex > dexterity) {
      unmetWeaponReqs.push(`${item.name} requires ${reqDex} Dexterity (have ${dexterity}${hasGiantsBlood ? ' · 3× Giant’s Blood' : ''})`);
    }
    if (reqInt > intelligence) {
      unmetWeaponReqs.push(`${item.name} requires ${reqInt} Intelligence (have ${intelligence}${hasGiantsBlood ? ' · 3× Giant’s Blood' : ''})`);
    }
  }

  // PoE 2 +5 Support Gem Attribute Budget Validation across all socketed supports
  let supportReqStr = 0;
  let supportReqDex = 0;
  let supportReqInt = 0;
  for (const sk of build.skills) {
    for (const sup of sk.supports) {
      const attr = inferSupportAttribute(sup.name, sup.tag, sup.attribute);
      if (attr === 'Strength') supportReqStr += 5;
      else if (attr === 'Dexterity') supportReqDex += 5;
      else supportReqInt += 5;
    }
  }
  const unmetSupportAttrs: string[] = [];
  if (supportReqStr > strength) {
    unmetSupportAttrs.push(`Support Gems require ${supportReqStr} Strength (+5/support), have ${strength}`);
  }
  if (supportReqDex > dexterity) {
    unmetSupportAttrs.push(`Support Gems require ${supportReqDex} Dexterity (+5/support), have ${dexterity}`);
  }
  if (supportReqInt > intelligence) {
    unmetSupportAttrs.push(`Support Gems require ${supportReqInt} Intelligence (+5/support), have ${intelligence}`);
  }

  // Verified PoE 2 Level Base Formulas:
  // Level 1 starts at 28 Life (+12 per level up) and 34 Mana (+4 per level up)
  const effectiveLevel = Math.max(1, build.level || 1);
  const levelBaseLife = 28 + (effectiveLevel - 1) * 12;
  const levelBaseMana = 34 + (effectiveLevel - 1) * 4;

  const baseFlatLife = levelBaseLife + strength * effectiveLifePerStr + flatLife;
  const baseFlatMana = levelBaseMana + intelligence * effectiveManaPerInt + flatMana;
  const baseFlatEs = flatEs;
  const baseFlatArmour = flatArmour;
  const baseFlatEvasion = flatEvasion;

  // =========================================================================
  // PoE 2 Conversion Step: Convert BASE values BEFORE % increased / more scaling
  // (Zero double-dipping: converted values scale ONLY with destination buckets)
  // =========================================================================
  const convertedArmourFromEvasion = hasIronReflexes ? baseFlatEvasion : 0;
  const postConvArmourBase = baseFlatArmour + convertedArmourFromEvasion;
  const postConvEvasionBase = hasIronReflexes ? 0 : baseFlatEvasion;

  const convertedManaFromEs = hasEB ? baseFlatEs : 0;
  const postConvManaBase = baseFlatMana + convertedManaFromEs;
  const postConvEsBase = hasEB ? 0 : baseFlatEs;

  // Exact PoE 2 Scaling: Base × max(0, 1 + (ΣInc - ΣRed)/100) × Π(1 + More_i/100) × Π(1 - Less_j/100)
  const life = hasCI
    ? 1
    : Math.max(1, Math.round(applyPoe2Scaling(baseFlatLife, globalIncLifePct, globalRedLifePct, moreLifePct, lessLifePct)));
  const energyShield = hasEB
    ? 0
    : Math.max(0, Math.round(applyPoe2Scaling(postConvEsBase, globalIncEsPct, globalRedEsPct, moreEsPct, lessEsPct)));
  // PoE 2 Blood Magic sets Mana to 0 ("You have no Mana") with NO +10% Life bonus
  const mana = hasBloodMagic
    ? 0
    : Math.max(0, Math.round(applyPoe2Scaling(postConvManaBase, globalIncManaPct, globalRedManaPct, moreManaPct, lessManaPct)));
  const totalArmour = Math.max(
    0,
    Math.round(applyPoe2Scaling(postConvArmourBase, globalIncArmourPct, globalRedArmourPct, moreArmourPct, lessArmourPct)),
  );
  const totalEvasion = hasIronReflexes
    ? 0
    : Math.max(
        0,
        Math.round(applyPoe2Scaling(postConvEvasionBase, globalIncEvasionPct, globalRedEvasionPct, moreEvasionPct, lessEvasionPct)),
      );

  // Spirit: Campaign quest Spirit rewards + any extra base Spirit > 100 + gear/passive Spirit
  const extraBaseSpirit = Math.max(0, build.baseSpirit - 100);
  const spiritTotal = opts.questRewards.campaignSpiritBonus + extraBaseSpirit + spiritFromGearAndPassives;
  const spiritReserved = build.skills.reduce((sum, s) => {
    const extraSupportSpirit = s.supports.reduce((acc, sup) => {
      const m = sup.effectSummary.match(/\+(\d+)\s*Spirit/i);
      return acc + (m ? Number(m[1]) : 0);
    }, 0);
    return sum + s.spiritCost + extraSupportSpirit;
  }, 0);
  const spiritAvailable = spiritTotal - spiritReserved;

  // Resistances: Campaign Stage Elemental penalty + permanent Quest rewards + Gear/Passives
  // Chaos Resistance has NO campaign/map penalty in Path of Exile 2
  const fireRes = stageMeta.elementalResPenalty + questFireRes + gearAndNodeFireRes;
  const coldRes = stageMeta.elementalResPenalty + questColdRes + gearAndNodeColdRes;
  const lightningRes = stageMeta.elementalResPenalty + questLightningRes + gearAndNodeLightningRes;
  const chaosRes = hasCI ? 100 : gearAndNodeChaosRes;

  // PoE 2 Maximum Resistance caps (75% default, hard cap 90%; Chaos Immune = 100% under CI)
  const clampMaxRes = (bonus: number) => Math.max(0, Math.min(90, 75 + bonus));
  const maxResistances = {
    fire: clampMaxRes(bonusMaxFireRes),
    cold: clampMaxRes(bonusMaxColdRes),
    lightning: clampMaxRes(bonusMaxLightningRes),
    chaos: hasCI ? 100 : clampMaxRes(bonusMaxChaosRes),
  };
  const effectiveResistances = {
    fire: Math.min(maxResistances.fire, fireRes),
    cold: Math.min(maxResistances.cold, coldRes),
    lightning: Math.min(maxResistances.lightning, lightningRes),
    chaos: hasCI ? 100 : Math.min(maxResistances.chaos, chaosRes),
  };

  // Categorized PoE 2 1.0 + to Level of Skills matching per socketed skill
  const effectiveSkillLevels: Record<string, number> = {};
  for (const sk of build.skills) {
    let bonus = 0;
    for (const [tagKey, lvlBonus] of Object.entries(skillLevelBonuses)) {
      if (skillMatchesLevelTag(sk.tags || [], tagKey)) {
        bonus += lvlBonus;
      }
    }
    effectiveSkillLevels[sk.id] = sk.gemLevel + bonus;
  }

  // =========================================================================
  // Guardrail #4: Exact Raw Damage Pools & Hit Absorption Order
  // - BM + MoM -> momManaPool = 0 cleanly
  // - EB + MoM -> energyShield = 0 (converted to Mana before scaling), zero double-counting
  // - Chaos deals 2x damage to ES; Chaos Inoculation -> pools.chaos = 'Immune'
  // =========================================================================
  const momManaPool = hasMoM && !hasBloodMagic ? mana : 0;
  const physicalPool = life + energyShield + momManaPool;
  const elementalPool = physicalPool;
  const chaosPool: number | 'Immune' = hasCI ? 'Immune' : life + momManaPool + Math.floor(energyShield / 2);

  const hitAbsorptionOrder =
    energyShield > 0 && momManaPool > 0
      ? 'ES -> Mana -> Life'
      : energyShield > 0
        ? 'ES -> Life'
        : momManaPool > 0
          ? 'Mana -> Life'
          : 'Life';

  // Primary Skill Reported DPS (no synthetic per-node guesses!)
  const primarySkill = [...build.skills]
    .filter((s) => s.category === 'Active' && s.estimatedDps > 0)
    .sort((a, b) => b.estimatedDps - a.estimatedDps)[0];
  const reportedPrimaryDps = primarySkill ? Math.round(primarySkill.estimatedDps) : 0;

  // Projected Mode Calculations (strictly null in Strict Verified mode)
  let projected: BuildMetrics['projected'] = null;
  if (opts.mode === 'projected') {
    const refHit = opts.referenceHitDamage;
    const armourMit = totalArmour > 0 ? Math.min(0.9, totalArmour / (totalArmour + 10 * refHit)) : 0;
    const armourMitigationPct = Math.round(armourMit * 1000) / 10;
    const physEffective = Math.round(physicalPool / Math.max(0.1, 1 - armourMit));
    const avgEleRes =
      (effectiveResistances.fire + effectiveResistances.cold + effectiveResistances.lightning) / 3;
    const eleMitFactor = 1 / Math.max(0.1, 1 - avgEleRes / 100);
    const eleEffective = Math.round(elementalPool * eleMitFactor);
    const projectedEhp = Math.round((physEffective + eleEffective) / 2);
    const projectedDps =
      reportedPrimaryDps > 0
        ? Math.round(reportedPrimaryDps * (1 + Math.min(2, totalGainAsExtraPct / 100)))
        : 0;
    projected = {
      armourMitigationPct,
      referenceHitDamage: refHit,
      effectiveHp: projectedEhp,
      primaryDps: projectedDps,
    };
  }

  const effectiveHp = projected ? projected.effectiveHp : physicalPool;
  const primaryDps = projected ? projected.primaryDps : reportedPrimaryDps;

  const allocatedPassives = allocatedNodes.reduce((sum, n) => sum + n.pointCost, 0);
  const weaponSet1Passives = allocatedNodes
    .filter((n) => n.weaponSet === 'Set I' && !isWeaponSetRestrictedNode(n))
    .reduce((sum, n) => sum + n.pointCost, 0);
  const weaponSet2Passives = allocatedNodes
    .filter((n) => n.weaponSet === 'Set II' && !isWeaponSetRestrictedNode(n))
    .reduce((sum, n) => sum + n.pointCost, 0);

  // Build Per-Stat Formula Provenance Breakdown
  const formulaBreakdown: Record<string, StatBreakdown> = {
    life: {
      label: 'Maximum Life',
      value: life,
      formula: hasCI
        ? 'Chaos Inoculation sets Maximum Life = 1'
        : `(28 + (${effectiveLevel} - 1)×12 + ${strength}×${lifePerStrength} + ${flatLife}) × (1 + ${globalIncLifePct}%)`,
      terms: hasCI
        ? [{ label: 'Keystone Override', value: 'Chaos Inoculation -> 1 Life' }]
        : [
            { label: `Level ${effectiveLevel} Base`, value: String(levelBaseLife) },
            { label: `Strength (${strength} × ${lifePerStrength}${hasGiantsBlood ? ' Giant’s Blood' : ''})`, value: `+${strength * lifePerStrength}` },
            { label: 'Flat Gear & Passives', value: `+${flatLife}` },
            { label: 'Global % Increased Life', value: `${globalIncLifePct >= 0 ? '+' : ''}${globalIncLifePct}%` },
          ],
    },
    energyShield: {
      label: 'Maximum Energy Shield',
      value: energyShield,
      formula: hasEB
        ? 'Eldritch Battery converts 100% Base ES -> Base Mana (ES = 0)'
        : `${postConvEsBase} × (1 + ${globalIncEsPct}%)`,
      terms: hasEB
        ? [{ label: 'Converted Base ES -> Mana', value: `${convertedManaFromEs} (pre-% scaling)` }]
        : [
            { label: 'Base ES (Gear Headers + Passives)', value: String(postConvEsBase) },
            { label: 'Global % Increased ES', value: `${globalIncEsPct >= 0 ? '+' : ''}${globalIncEsPct}%` },
          ],
    },
    mana: {
      label: 'Maximum Mana',
      value: mana,
      formula: hasBloodMagic
        ? 'Blood Magic sets Maximum Mana = 0'
        : `(34 + (${effectiveLevel} - 1)×4 + ${intelligence}×2 + ${flatMana}${hasEB ? ` + ${convertedManaFromEs} EB` : ''}) × (1 + ${globalIncManaPct}%)`,
      terms: hasBloodMagic
        ? [{ label: 'Keystone Override', value: 'Blood Magic -> 0 Mana (Skills cost Life)' }]
        : [
            { label: `Level ${effectiveLevel} Base`, value: String(levelBaseMana) },
            { label: `Intelligence (${intelligence} × 2)`, value: `+${intelligence * 2}` },
            { label: 'Flat Gear & Passives', value: `+${flatMana}` },
            ...(hasEB ? [{ label: 'Eldritch Battery Base ES Conversion', value: `+${convertedManaFromEs}` }] : []),
            { label: 'Global % Increased Mana', value: `${globalIncManaPct >= 0 ? '+' : ''}${globalIncManaPct}%` },
          ],
    },
    armour: {
      label: 'Armour',
      value: totalArmour,
      formula: `(${baseFlatArmour}${hasIronReflexes ? ` + ${convertedArmourFromEvasion} IR` : ''}) × (1 + ${globalIncArmourPct}%)`,
      terms: [
        { label: 'Base Armour (Gear Headers + Global Flat)', value: String(baseFlatArmour) },
        ...(hasIronReflexes ? [{ label: 'Iron Reflexes (Base Evasion -> Armour)', value: `+${convertedArmourFromEvasion}` }] : []),
        { label: 'Global % Increased Armour', value: `${globalIncArmourPct >= 0 ? '+' : ''}${globalIncArmourPct}%` },
      ],
    },
    evasion: {
      label: 'Evasion Rating',
      value: totalEvasion,
      formula: hasIronReflexes
        ? 'Iron Reflexes converts 100% Base Evasion -> Armour (Evasion = 0)'
        : `${postConvEvasionBase} × (1 + ${globalIncEvasionPct}%)`,
      terms: hasIronReflexes
        ? [{ label: 'Converted Base Evasion -> Armour', value: `${convertedArmourFromEvasion} (pre-% scaling)` }]
        : [
            { label: 'Base Evasion (Gear Headers + Global Flat)', value: String(postConvEvasionBase) },
            { label: 'Global % Increased Evasion', value: `${globalIncEvasionPct >= 0 ? '+' : ''}${globalIncEvasionPct}%` },
          ],
    },
    pools: {
      label: 'Raw Damage Pools',
      value: `Phys/Ele ${physicalPool.toLocaleString()} · Chaos ${chaosPool === 'Immune' ? 'Immune' : chaosPool.toLocaleString()}`,
      formula: `Hit Order: ${hitAbsorptionOrder} · Chaos deals 2× to ES`,
      terms: [
        { label: 'Physical / Elemental Raw Pool', value: `${physicalPool.toLocaleString()} (Life ${life} + ES ${energyShield}${momManaPool > 0 ? ` + MoM Mana ${momManaPool}` : ''})` },
        {
          label: 'Chaos Raw Pool (2× ES dmg)',
          value: chaosPool === 'Immune' ? 'Immune (Chaos Inoculation)' : `${chaosPool.toLocaleString()} (Life ${life}${momManaPool > 0 ? ` + MoM Mana ${momManaPool}` : ''} + floor(ES/2) ${Math.floor(energyShield / 2)})`,
        },
        ...(hasEB ? [{ label: 'Eldritch Battery Penalty', value: '2× Skill Mana Costs' }] : []),
        ...(hasMoM ? [{ label: 'Mind Over Matter Penalty', value: '50% less Mana Recovery Rate' }] : []),
      ],
    },
    resistances: {
      label: 'Resistances',
      value: `F:${fireRes}% C:${coldRes}% L:${lightningRes}% Ch:${chaosRes}%`,
      formula: `Ele = ${stageMeta.elementalResPenalty}% (${opts.campaignStage}) + Quests + Gear/Passives · Chaos = 0% penalty`,
      terms: [
        { label: `Campaign Penalty (${stageMeta.label})`, value: `${stageMeta.elementalResPenalty}% Ele / 0% Chaos` },
        { label: 'Permanent Quest Rewards', value: `F +${questFireRes}% · C +${questColdRes}% · L +${questLightningRes}%` },
        { label: 'Gear & Passives', value: `F +${gearAndNodeFireRes}% · C +${gearAndNodeColdRes}% · L +${gearAndNodeLightningRes}% · Ch +${gearAndNodeChaosRes}%` },
      ],
    },
    spirit: {
      label: 'Spirit Budget',
      value: `${spiritReserved} / ${spiritTotal} (${spiritAvailable} free)`,
      formula: `Campaign Spirit (${opts.questRewards.campaignSpiritBonus}) + Gear/Passives (${spiritFromGearAndPassives}) - Reserved (${spiritReserved})`,
      terms: [
        { label: 'Campaign Quest Spirit Bonus', value: `+${opts.questRewards.campaignSpiritBonus}` },
        ...(extraBaseSpirit > 0 ? [{ label: 'Extra Base Spirit', value: `+${extraBaseSpirit}` }] : []),
        { label: 'Gear & Passives Spirit', value: `+${spiritFromGearAndPassives}` },
        { label: 'Active Skill & Support Reservations', value: `-${spiritReserved}` },
      ],
    },
    supportAttributes: {
      label: 'Support Gem Attribute Budget (+5 / Support)',
      value: `STR ${supportReqStr}/${strength} · DEX ${supportReqDex}/${dexterity} · INT ${supportReqInt}/${intelligence}`,
      formula: 'Each socketed PoE 2 Support Gem consumes +5 of its matching Attribute budget',
      terms: [
        { label: 'Strength Supports Required', value: `${supportReqStr} (have ${strength})` },
        { label: 'Dexterity Supports Required', value: `${supportReqDex} (have ${dexterity})` },
        { label: 'Intelligence Supports Required', value: `${supportReqInt} (have ${intelligence})` },
      ],
    },
  };

  if (Object.keys(skillLevelBonuses).length > 0) {
    formulaBreakdown.skillLevels = {
      label: 'Categorized + to Skill Levels',
      value: Object.entries(skillLevelBonuses)
        .map(([tag, v]) => `+${v} ${tag}`)
        .join(' · '),
      formula: 'Applied strictly to socketed skills whose PoE 2 1.0 tags match every keyword in the bonus',
      terms: build.skills.map((sk) => ({
        label: sk.gemName,
        value: `Lv.${sk.gemLevel} -> Effective Lv.${effectiveSkillLevels[sk.id] ?? sk.gemLevel}`,
      })),
    };
  }

  if (ascendancyAdj.hooksApplied.length > 0) {
    formulaBreakdown.ascendancy = {
      label: `Ascendancy Hooks (${build.ascendancy || build.className})`,
      value: `${ascendancyAdj.hooksApplied.length} verified`,
      formula: 'Deterministic stat-only Ascendancy notable hooks; unimplemented notables routed to unmodeledMods[]',
      terms: ascendancyAdj.hooksApplied.map((hook, idx) => ({
        label: `Hook #${idx + 1}`,
        value: hook,
      })),
    };
  }

  if (projected) {
    formulaBreakdown.projectedEhp = {
      label: 'Projected EHP',
      value: projected.effectiveHp,
      formula: `Armour Mit = ${totalArmour} / (${totalArmour} + 10×${projected.referenceHitDamage}) = ${projected.armourMitigationPct}%`,
      terms: [
        { label: 'Reference Physical Hit Damage', value: projected.referenceHitDamage.toLocaleString() },
        { label: 'PoE 2 Armour Physical Mitigation', value: `${projected.armourMitigationPct}% (cap 90%)` },
        { label: 'Projected Blended EHP', value: projected.effectiveHp.toLocaleString() },
      ],
    };
  }

  const weaknesses: string[] = [];
  const strengths: string[] = [];

  if (fireRes < maxResistances.fire) weaknesses.push(`Fire Resistance uncapped (${fireRes}% / ${maxResistances.fire}%)`);
  if (coldRes < maxResistances.cold) weaknesses.push(`Cold Resistance uncapped (${coldRes}% / ${maxResistances.cold}%)`);
  if (lightningRes < maxResistances.lightning) weaknesses.push(`Lightning Resistance uncapped (${lightningRes}% / ${maxResistances.lightning}%)`);
  if (!hasCI && chaosRes < 45) weaknesses.push(`Low Chaos Resistance (${chaosRes}%) for T15+ Waystones`);
  if (spiritAvailable < 0) weaknesses.push(`Over-reserved Spirit by ${Math.abs(spiritAvailable)}`);
  if (spiritAvailable >= 30) weaknesses.push(`${spiritAvailable} unspent Spirit — room for a 30-Spirit defensive aura`);
  for (const unmet of unmetWeaponReqs) weaknesses.push(unmet);
  for (const unmetSup of unmetSupportAttrs) weaknesses.push(unmetSup);

  const boots = build.items.find((i) => i.slot === 'Boots');
  if (boots && boots.stats.movementSpeedPct < 30) {
    weaknesses.push(`Boots Movement Speed is ${boots.stats.movementSpeedPct}% (target 30–35% for Dodge Roll tempo)`);
  }

  if (
    fireRes >= maxResistances.fire &&
    coldRes >= maxResistances.cold &&
    lightningRes >= maxResistances.lightning
  ) {
    strengths.push('All Elemental Resistances capped (75%+)');
  }
  if (hasCI) strengths.push('Chaos Inoculation active — 100% immune to Chaos damage');
  if (projected && projected.effectiveHp >= 14000) {
    strengths.push(`Strong Projected EHP cushion (${projected.effectiveHp.toLocaleString()} Projected EHP)`);
  } else if (!projected && physicalPool >= 4500) {
    strengths.push(`Verified Physical/Elemental raw pool: ${physicalPool.toLocaleString()}`);
  }
  if (primaryDps >= 140000) {
    strengths.push(`Endgame-ready primary DPS (${primaryDps.toLocaleString()}${projected ? ' projected' : ' reported'})`);
  }
  if (weaponSet2Passives > 0) strengths.push(`Active Dual Weapon Set II specialization (${weaponSet2Passives} pts)`);

  return {
    calculationMode: opts.mode,
    campaignStage: opts.campaignStage,
    elementalResPenalty: stageMeta.elementalResPenalty,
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
    maxResistances,
    effectiveResistances,
    skillLevelBonuses,
    effectiveSkillLevels,
    supportAttributeSummary: {
      requiredStr: supportReqStr,
      requiredDex: supportReqDex,
      requiredInt: supportReqInt,
      unmet: unmetSupportAttrs,
    },
    ascendancyHooksApplied: ascendancyAdj.hooksApplied,
    attributes: {
      strength,
      dexterity,
      intelligence,
    },
    pools: {
      life,
      energyShield,
      mana,
      momManaPool,
      physical: physicalPool,
      elemental: elementalPool,
      chaos: chaosPool,
    },
    keystoneEffects: {
      chaosInoculation: hasCI,
      eldritchBattery: hasEB,
      mindOverMatter: hasMoM,
      bloodMagic: hasBloodMagic,
      giantsBlood: hasGiantsBlood,
      ironReflexes: hasIronReflexes,
      lifePerStrength,
      manaCostMultiplier,
      manaRegenMultiplier,
      weaponAttrReqMultiplier,
      hitAbsorptionOrder,
      unmetWeaponReqs,
    },
    reportedPrimaryDps,
    primaryDps,
    projected,
    allocatedPassives,
    weaponSet1Passives,
    weaponSet2Passives,
    formulaBreakdown,
    unmodeledMods,
    weaknesses,
    strengths,
  };
}

/**
 * Pure off-thread-safe calculation for hovering over a passive node on the Canvas:
 * computes multi-node shortest-path BFS and simulates allocating/refunding the full path.
 */
export function previewPassiveNodeToggle(
  build: Poe2Build,
  nodeId: string,
  options?: Partial<CalculationOptions>,
  graph?: PassiveTreeGraph,
  baseMetrics?: BuildMetrics,
): PassiveNodePreviewDelta | null {
  const opts = normalizeCalculationOptions(options);
  const pathInfo = computePassivePathBfs(build.passiveNodes, nodeId, graph);
  if (!pathInfo) return null;

  const before = baseMetrics ?? computeBuildMetrics(build, opts);
  const affectedSet = new Set(pathInfo.pathNodeIds);
  const nextAllocated = pathInfo.action === 'allocate';

  const simulatedBuild: Poe2Build = {
    ...build,
    passiveNodes: build.passiveNodes.map((n) =>
      affectedSet.has(n.id) ? { ...n, allocated: nextAllocated } : n,
    ),
  };
  const after = computeBuildMetrics(simulatedBuild, opts);

  let dpsDelta: number | null = null;
  let dpsDeltaPct: number | null = null;
  let ehpDelta: number | null = null;

  if (opts.mode === 'projected') {
    dpsDelta = after.primaryDps - before.primaryDps;
    dpsDeltaPct =
      before.primaryDps > 0 ? Math.round((dpsDelta / before.primaryDps) * 1000) / 10 : 0;
    ehpDelta = (after.projected?.effectiveHp ?? 0) - (before.projected?.effectiveHp ?? 0);
  }

  const chaosPoolDelta: number | 'Immune' =
    after.pools.chaos === 'Immune' || before.pools.chaos === 'Immune'
      ? 'Immune'
      : after.pools.chaos - before.pools.chaos;

  const targetNode = graph ? graph.nodeMap.get(nodeId) : build.passiveNodes.find((n) => n.id === nodeId);

  return {
    nodeId,
    calculationMode: opts.mode,
    action: pathInfo.action,
    pathNodeIds: pathInfo.pathNodeIds,
    pathPointCost: pathInfo.pathPointCost,
    weaponSetAllowed: targetNode ? !isWeaponSetRestrictedNode(targetNode) : true,
    dpsDelta,
    dpsDeltaPct,
    ehpDelta,
    physPoolDelta: after.pools.physical - before.pools.physical,
    chaosPoolDelta,
    lifeDelta: after.life - before.life,
    esDelta: after.energyShield - before.energyShield,
    manaDelta: after.mana - before.mana,
    armourDelta: after.armour - before.armour,
    evasionDelta: after.evasion - before.evasion,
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

  if (ps.bossingWeight >= 60 || ps.archetype === 'Weapon-Swap Combo') {
    const clearNode = allocated.find(
      (n) =>
        n.weaponSet === 'Set I' &&
        !isWeaponSetRestrictedNode(n) &&
        !swaps.some((s) => s.refundNodeId === n.id),
    );
    const bossNode = unallocated.find(
      (n) =>
        (n.weaponSet === 'Set II' || n.category === 'Offense') &&
        !isWeaponSetRestrictedNode(n) &&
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
      ? `Low-APM setup (${ps.comboTolerance}% combo tolerance): keep 90% of points on Shared/Set I and bind only your single boss curse or warcry to Set II so the swap happens automatically. (Keystones and Jewel sockets always remain Shared.)`
      : `Dual-Set optimization: allocate up to 24 non-Keystone/non-Jewel points on Weapon Set II dedicated to Curse Magnitude / Exposure / Cooldown Burst while keeping Weapon Set I tuned for Projectile Speed & AoE clear.`;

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
 * Built-in deterministic PoE 2 advisor response respecting Strict Verified vs. Projected Estimates mode.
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
    if (!metrics.keystoneEffects.chaosInoculation && (metrics.resistances.chaos < 50 || lowestRes < 75)) {
      lines.push(`3. **Jewellery & Runes**: Patch ${lowestRes < 75 ? 'uncapped Elemental Resistance' : `Chaos Resistance (${metrics.resistances.chaos}%)`} using Soul Cores of Tacati or an Amethyst Ring upgrade.`);
    }
    lines.push(`Tip: Copy any trade item with **Ctrl+C** in Path of Exile 2 and paste it into the **Item Upgrades** tab for exact verified stat deltas.`);
  } else if (/\b(resist|resistance|resistances|res|chaos|survive|survivability|die|dying|tank|boss|bosses|ehp)\b/i.test(q)) {
    const poolSummary =
      metrics.calculationMode === 'projected' && metrics.projected
        ? `**${metrics.projected.effectiveHp.toLocaleString()} Projected EHP** (${metrics.projected.armourMitigationPct}% Armour mitigation vs ${metrics.projected.referenceHitDamage.toLocaleString()} hit)`
        : `**${metrics.pools.physical.toLocaleString()} Phys/Ele Pool · ${metrics.pools.chaos === 'Immune' ? 'Chaos Immune' : `${metrics.pools.chaos.toLocaleString()} Chaos Pool`}** (Hit order: ${metrics.keystoneEffects.hitAbsorptionOrder})`;
    lines.push(
      `Your current defensive snapshot is ${poolSummary} (${metrics.life.toLocaleString()} Life · ${metrics.energyShield.toLocaleString()} ES · Fire ${metrics.resistances.fire}% / Cold ${metrics.resistances.cold}% / Lightning ${metrics.resistances.lightning}% / Chaos ${metrics.resistances.chaos}%).`,
    );
    if (metrics.weaknesses.length > 0) {
      lines.push(`**Priority Fixes for ${ps.contentFocus}:**`);
      for (const w of metrics.weaknesses.slice(0, 3)) {
        lines.push(`- ${w}`);
      }
    }
    if (metrics.spiritAvailable >= 30) {
      lines.push(
        `- You have **${metrics.spiritAvailable} unspent Spirit** — socket a 30-Spirit defensive layer (Convalescence for ES recharge, Wind Dancer for Evasion, or Scavenged Plating for Armour) immediately.`,
      );
    }
  } else {
    lines.push(
      `Tuned for **${ps.archetype}** focusing on **${ps.contentFocus}** (${ps.bossingWeight}% Bossing / ${ps.defenseWeight}% Defense · Mode: ${metrics.calculationMode === 'strict' ? 'Strict Verified' : 'Projected Estimates'}).`,
    );
    lines.push(
      `- **Primary DPS:** ${metrics.primaryDps > 0 ? metrics.primaryDps.toLocaleString() : 'Not reported'} · **Phys/Ele Pool:** ${metrics.pools.physical.toLocaleString()} · **Chaos Pool:** ${metrics.pools.chaos === 'Immune' ? 'Immune' : metrics.pools.chaos.toLocaleString()} · **Spirit:** ${metrics.spiritReserved}/${metrics.spiritTotal}`,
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
