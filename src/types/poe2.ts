export type ItemRarity = 'Normal' | 'Magic' | 'Rare' | 'Unique';

export type ItemSlot =
  | 'MainHand'
  | 'OffHand'
  | 'WeaponSet2Main'
  | 'WeaponSet2Off'
  | 'Helmet'
  | 'BodyArmour'
  | 'Gloves'
  | 'Boots'
  | 'Amulet'
  | 'Ring1'
  | 'Ring2'
  | 'Belt';

export type CalculationMode = 'strict' | 'projected';

export type CampaignStage = 'act1' | 'act2' | 'act3' | 'act4' | 'act5' | 'act6' | 'maps';

export interface CampaignQuestRewards {
  /** Act 1 (Beira of the Rotten Pack): +10% Cold Resistance */
  act1ColdRes: boolean;
  /** Act 2 (Sisters of Garukhan): +10% Lightning Resistance */
  act2LightningRes: boolean;
  /** Act 3 (Blackjaw): +10% Fire Resistance */
  act3FireRes: boolean;
  /** Act 4 permanent Elemental Resistance tattoos: +5% Fire, Cold, and Lightning Resistance */
  act4TattooEleRes: boolean;
  /** Permanent campaign Spirit boss bonuses (Act 1 +30, Act 3 +30, Cruel Act 3 +40 = 100 max) */
  campaignSpiritBonus: 0 | 30 | 60 | 100;
}

export interface CalculationOptions {
  mode: CalculationMode;
  campaignStage: CampaignStage;
  questRewards: CampaignQuestRewards;
  /** Configurable incoming Physical hit size for PoE 2 Armour / (Armour + 10 * HitDamage) in Projected mode */
  referenceHitDamage: number;
}

export interface ItemRequirements {
  level?: number;
  strength?: number;
  dexterity?: number;
  intelligence?: number;
}

export interface ItemStats {
  life: number;
  energyShield: number;
  mana: number;
  armour: number;
  evasion: number;
  spirit: number;
  fireRes: number;
  coldRes: number;
  lightningRes: number;
  chaosRes: number;
  strength: number;
  dexterity: number;
  intelligence: number;
  spellDamagePct: number;
  elementalDamagePct: number;
  physicalDps: number;
  elementalDps: number;
  critChancePct: number;
  castOrAttackSpeedPct: number;
  movementSpeedPct: number;
  gemLevels: number;
  rarityFindPct: number;
  /** Global % increased scaling modifiers (local armour/weapon/sceptre mods are excluded when header totals exist) */
  increasedLifePct: number;
  increasedEnergyShieldPct: number;
  increasedManaPct: number;
  increasedArmourPct: number;
  increasedEvasionPct: number;
  gainAsExtraPct: number;
  /** Additive % reduced buckets (subtracted from ΣInc inside (1 + ΣInc - ΣRed)) */
  reducedLifePct?: number;
  reducedEnergyShieldPct?: number;
  reducedManaPct?: number;
  reducedArmourPct?: number;
  reducedEvasionPct?: number;
  /** Multiplicative % more / % less arrays (applied strictly as Π(1 + More) × Π(1 - Less)) */
  moreLifePct?: number[];
  lessLifePct?: number[];
  moreEnergyShieldPct?: number[];
  lessEnergyShieldPct?: number[];
  moreManaPct?: number[];
  lessManaPct?: number[];
  moreArmourPct?: number[];
  lessArmourPct?: number[];
  moreEvasionPct?: number[];
  lessEvasionPct?: number[];
  /** +X% to Maximum Resistance modifiers (clamped at PoE 2's 90% hard cap) */
  maxFireRes?: number;
  maxColdRes?: number;
  maxLightningRes?: number;
  maxChaosRes?: number;
  /** Categorized PoE 2 1.0 + to Level of Skills bonuses keyed by normalized tag (e.g. 'All', 'Spell', 'Chaos Spell', 'Melee', 'Minion') */
  skillLevelBonuses?: Record<string, number>;
}

export interface PoeItem {
  id: string;
  slot: ItemSlot;
  name: string;
  baseType: string;
  rarity: ItemRarity;
  itemLevel: number;
  quality?: number;
  runes?: string[];
  implicits: string[];
  explicits: string[];
  requirements?: ItemRequirements;
  /** Local Armour/Evasion/ES/Spirit affixes already baked into item header totals (preventing double-counting) */
  consumedLocalMods?: string[];
  /** Mod lines not recognized by the parser, surfaced for Strict Verified provenance */
  unmodeledMods?: string[];
  stats: ItemStats;
}

export interface SupportGemSocket {
  name: string;
  tag: string;
  manaMultiplier: number;
  effectSummary: string;
  attribute?: 'Strength' | 'Dexterity' | 'Intelligence';
}

export interface SkillSetup {
  id: string;
  gemName: string;
  gemLevel: number;
  quality: number;
  category: 'Active' | 'Spirit' | 'Meta';
  weaponSet: 'Both' | 'Set I' | 'Set II';
  spiritCost: number;
  manaCost: number;
  estimatedDps: number;
  tags: string[];
  supports: SupportGemSocket[];
}

export interface PassiveNode {
  id: string;
  name: string;
  kind: 'Start' | 'Small' | 'Notable' | 'Keystone' | 'Ascendancy' | 'Jewel';
  x: number;
  y: number;
  allocated: boolean;
  weaponSet: 'Shared' | 'Set I' | 'Set II';
  category: 'Offense' | 'Defense' | 'Utility' | 'Spirit' | 'Crit' | 'Ailment';
  stats: string[];
  connections: string[];
  pointCost: number;
  /** Optional official PoE 2 tree group & orbit metadata */
  group?: number;
  orbit?: number;
  orbitIndex?: number;
  /** Optional Ascendancy display name when node belongs to an Ascendancy cluster */
  ascendancyName?: string;
  /** Optional Distilled Emotion / Liquid anoint recipe (for Notables) */
  recipe?: string[];
  /** Optional class start names for Start hubs */
  classStartNames?: string[];
}

/** Official GGG PoE 2 Build Planner `.build` passive entry */
export interface BuildPlannerPassiveEntry {
  id: string;
  level_interval?: number;
  /** 0 = Shared, 1 = Weapon Set I, 2 = Weapon Set II */
  weapon_set?: 0 | 1 | 2;
}

/** Precomputed curved orbital arc for a canonical edge `minId--maxId` */
export interface PassiveTreeArcEdge {
  /** Center X in normalized tree coordinates */
  cx: number;
  /** Center Y in normalized tree coordinates */
  cy: number;
  /** Arc radius in normalized tree coordinates */
  r: number;
  /** Start angle in radians (from center to `from` endpoint) */
  startAngle: number;
  /** End angle in radians (from center to `to` endpoint) */
  endAngle: number;
  /** Sweep direction for shorter arc */
  ccw: boolean;
}

export interface CompactPassiveTreeNode {
  id: string;
  name: string;
  kind: PassiveNode['kind'];
  x: number;
  y: number;
  category: PassiveNode['category'];
  stats: string[];
  connections: string[];
  group?: number;
  orbit?: number;
  orbitIndex?: number;
  ascendancyName?: string;
  recipe?: string[];
  classStartNames?: string[];
}

export interface OfficialPassiveTreeBundle {
  schemaVersion: string;
  patchVersion: string;
  commitSha: string;
  shortSha: string;
  sourceRepo: string;
  coordScale: number;
  generatedAt: string;
  checksum: string;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  classStarts: Record<string, string>;
  ascendancyStarts: Record<string, string>;
  stats: {
    nodeCount: number;
    keystoneCount: number;
    notableCount: number;
    jewelCount: number;
    ascendancyCount: number;
    recipeCount: number;
    curvedArcCount: number;
  };
  nodes: CompactPassiveTreeNode[];
  /** Curved orbital arcs keyed by canonical edge `minId--maxId` */
  arcs: Record<string, [number, number, number, number, number, 0 | 1]>;
}

export type PlaystyleArchetype =
  | 'One-Button Mapper'
  | 'Weapon-Swap Combo'
  | 'Dodge-Roll Glass Cannon'
  | 'Facetank Bruiser'
  | 'Minion & Aura Commander';

export type ContentFocus =
  | 'Waystone T15+ Mapping'
  | 'Pinnacle Bosses'
  | 'Trial of the Sekhemas'
  | 'Trial of Chaos / Simulacrum';

export type BudgetTier = 'League Start / SSF' | 'Mid-Game (1–10 Div)' | 'Endgame (20+ Div)';

export interface PlaystyleProfile {
  archetype: PlaystyleArchetype;
  contentFocus: ContentFocus;
  budgetTier: BudgetTier;
  /** 0 = Pure Clear Speed, 100 = Pure Single-Target Bossing */
  bossingWeight: number;
  /** 0 = Max Glass Cannon DPS, 100 = Max Survivability / Hardcore */
  defenseWeight: number;
  /** 0 = Low Button Intensity, 100 = High APM Combo Rotations */
  comboTolerance: number;
  notes: string;
}

export interface Poe2Build {
  id: string;
  characterName: string;
  accountName: string;
  league: string;
  className: string;
  ascendancy: string;
  level: number;
  source: 'GGG API Sync' | 'BuildPlanner JSON';
  lastSyncedAt: string;
  emblemUrl: string;
  baseAttributes: {
    strength: number;
    dexterity: number;
    intelligence: number;
  };
  baseSpirit: number;
  items: PoeItem[];
  skills: SkillSetup[];
  passiveNodes: PassiveNode[];
  /** Compact GGG `.build` passive selections (used for tiny persistence, sharing, and official tree hydration) */
  passives?: BuildPlannerPassiveEntry[];
  /** Official passive tree patch tag when bound to the bundled GGG export (e.g. "1.0.1") */
  treePatchVersion?: string;
  anointName: string;
  playstyle: PlaystyleProfile;
}

export interface UnmodeledModEntry {
  source: string;
  text: string;
}

export interface StatBreakdownTerm {
  label: string;
  value: string;
}

export interface StatBreakdown {
  label: string;
  value: number | string;
  formula: string;
  terms: StatBreakdownTerm[];
}

export interface KeystoneEffectsSummary {
  chaosInoculation: boolean;
  eldritchBattery: boolean;
  mindOverMatter: boolean;
  bloodMagic: boolean;
  giantsBlood: boolean;
  ironReflexes: boolean;
  lifePerStrength: 1 | 2;
  manaCostMultiplier: number;
  manaRegenMultiplier: number;
  weaponAttrReqMultiplier: 1 | 3;
  hitAbsorptionOrder: string;
  unmetWeaponReqs: string[];
}

export interface RawDamagePools {
  life: number;
  energyShield: number;
  mana: number;
  momManaPool: number;
  physical: number;
  elemental: number;
  chaos: number | 'Immune';
}

export interface ProjectedMetrics {
  armourMitigationPct: number;
  referenceHitDamage: number;
  effectiveHp: number;
  primaryDps: number;
}

export interface BuildMetrics {
  calculationMode: CalculationMode;
  campaignStage: CampaignStage;
  elementalResPenalty: number;
  life: number;
  energyShield: number;
  mana: number;
  effectiveHp: number;
  armour: number;
  evasion: number;
  spiritTotal: number;
  spiritReserved: number;
  spiritAvailable: number;
  resistances: {
    fire: number;
    cold: number;
    lightning: number;
    chaos: number;
  };
  /** PoE 2 Maximum Resistance caps (default 75%, modifiable up to hard cap 90%) */
  maxResistances: {
    fire: number;
    cold: number;
    lightning: number;
    chaos: number;
  };
  /** Effective capped resistances = min(maxResistances[elem], resistances[elem]) */
  effectiveResistances: {
    fire: number;
    cold: number;
    lightning: number;
    chaos: number;
  };
  /** Categorized PoE 2 1.0 + to Level of Skills totals across gear & passives */
  skillLevelBonuses: Record<string, number>;
  /** Effective level per socketed skill ID matching its PoE 2 skill tags */
  effectiveSkillLevels: Record<string, number>;
  /** PoE 2 +5 attribute budget validation across all socketed Support Gems */
  supportAttributeSummary: {
    requiredStr: number;
    requiredDex: number;
    requiredInt: number;
    unmet: string[];
  };
  /** Verified Ascendancy notable hooks applied deterministically */
  ascendancyHooksApplied: string[];
  attributes: {
    strength: number;
    dexterity: number;
    intelligence: number;
  };
  pools: RawDamagePools;
  keystoneEffects: KeystoneEffectsSummary;
  reportedPrimaryDps: number;
  primaryDps: number;
  projected: ProjectedMetrics | null;
  allocatedPassives: number;
  weaponSet1Passives: number;
  weaponSet2Passives: number;
  formulaBreakdown: Record<string, StatBreakdown>;
  unmodeledMods: UnmodeledModEntry[];
  weaknesses: string[];
  strengths: string[];
}

export interface UpgradeDelta {
  calculationMode: CalculationMode;
  life: number;
  energyShield: number;
  mana: number;
  armour: number;
  evasion: number;
  spirit: number;
  fireRes: number;
  coldRes: number;
  lightningRes: number;
  chaosRes: number;
  physPoolDelta: number;
  chaosPoolDelta: number | 'Immune';
  estimatedDpsPct: number | null;
  ehpDelta: number | null;
  playstyleScoreDelta: number | null;
}

export interface UpgradeEvaluation {
  calculationMode: CalculationMode;
  verdict: 'Upgrade' | 'Sidegrade' | 'Downgrade' | 'Strict Comparison';
  confidence: 'High' | 'Medium' | 'Verified';
  candidate: PoeItem;
  current: PoeItem | null;
  delta: UpgradeDelta;
  highlights: string[];
  warnings: string[];
  runeRecommendation: string;
  unmodeledMods: string[];
  consumedLocalMods: string[];
  aiNarrative?: string;
  providerUsed?: string;
}

export interface TreeSwapRecommendation {
  refundNodeId: string;
  refundNodeName: string;
  allocateNodeId: string;
  allocateNodeName: string;
  reason: string;
  impactSummary: string;
  priority: 'High' | 'Medium';
}

export interface TreeOptimizationPlan {
  summary: string;
  swaps: TreeSwapRecommendation[];
  recommendedAnoint: {
    notable: string;
    distilledEmotions: string;
    reason: string;
  };
  weaponSetTip: string;
  providerUsed: string;
}

export interface PassiveNodePreviewDelta {
  nodeId: string;
  calculationMode: CalculationMode;
  action: 'allocate' | 'refund';
  /** Shortest-path BFS node IDs affected by allocating/refunding this node */
  pathNodeIds: string[];
  pathPointCost: number;
  weaponSetAllowed: boolean;
  dpsDelta: number | null;
  dpsDeltaPct: number | null;
  ehpDelta: number | null;
  physPoolDelta: number;
  chaosPoolDelta: number | 'Immune';
  lifeDelta: number;
  esDelta: number;
  manaDelta: number;
  armourDelta: number;
  evasionDelta: number;
  spiritDelta: number;
  fireResDelta: number;
  coldResDelta: number;
  lightningResDelta: number;
  chaosResDelta: number;
}

export interface CompendiumGem {
  id: string;
  name: string;
  type: 'Active Skill' | 'Support' | 'Spirit';
  attribute: 'Strength' | 'Dexterity' | 'Intelligence' | 'Hybrid';
  weaponReq: string;
  spiritCost?: number;
  manaMultiplier?: number;
  tier: number;
  tags: string[];
  summary: string;
  synergies: string[];
}

export interface CompendiumMechanic {
  id: string;
  title: string;
  category: 'Core Systems' | 'Combat & Ailments' | 'Defenses' | 'Endgame & Crafting';
  patchTag: string;
  summary: string;
  formulaOrRule: string;
  builderTakeaway: string;
}

export interface CompendiumClass {
  name: string;
  primaryAttributes: string;
  ascendancies: {
    name: string;
    signature: string;
  }[];
  playstyleIdentity: string;
}

export interface AiProviderInfo {
  id: 'built-in' | 'openai' | 'anthropic' | 'openrouter' | 'ollama' | 'custom';
  label: string;
  model: string;
  configured: boolean;
  envVarHint: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  providerUsed?: string;
  timestamp: string;
}
