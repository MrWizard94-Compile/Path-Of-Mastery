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
  stats: ItemStats;
}

export interface SupportGemSocket {
  name: string;
  tag: string;
  manaMultiplier: number;
  effectSummary: string;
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
  weaponSet: 'Shared' | 'Set I' | 'Set II' | 'Set III';
  category: 'Offense' | 'Defense' | 'Utility' | 'Spirit' | 'Crit' | 'Ailment';
  stats: string[];
  connections: string[];
  pointCost: number;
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

export interface PassiveAllocation {
  hashes: number[];
  specialisations: {
    set1: number[];
    set2: number[];
    set3: number[];
  };
  questStats: string[];
  unresolvedHashes: number[];
}

export interface Poe2Build {
  id: string;
  characterName: string;
  accountName: string;
  league: string;
  className: string;
  ascendancy: string;
  level: number;
  source: 'GGG API Sync' | 'Path of Mastery JSON';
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
  passiveAllocation: PassiveAllocation | null;
  anointName: string;
  playstyle: PlaystyleProfile;
}

export interface BuildMetrics {
  /** Null when level is missing. Otherwise the documented 1.0 life curve, not a defence score. */
  life: number | null;
  lifeNote: string;
  energyShield: number;
  /** Null. Base mana per level is not in the 1.0.1 tree export, so no mana total is invented. */
  mana: number | null;
  manaFromIntelligenceAndGear: number;
  /** Always null. Effective HP is not calculated. */
  effectiveHp: null;
  armour: number;
  evasion: number;
  spiritTotal: number;
  spiritReserved: number;
  spiritAvailable: number;
  spiritNote: string;
  resistances: {
    fire: number;
    cold: number;
    lightning: number;
    chaos: number;
  };
  resistanceNote: string;
  attributes: {
    strength: number;
    dexterity: number;
    intelligence: number;
  };
  /** Always null. Skill DPS is not calculated. */
  primaryDps: null;
  /** Present only when an import already carried an estimatedDps figure. Not calculated here. */
  reportedSkillDps: number | null;
  /** Displayed weapon damage times attacks per second. Not skill DPS. */
  mainHandPanelDps: number | null;
  allocatedPassives: number;
  weaponSet1Passives: number;
  weaponSet2Passives: number;
  weaponSet3Passives: number;
  unresolvedPassives: number;
  weaknesses: string[];
  strengths: string[];
}

export interface UpgradeDelta {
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
  /** Null unless both items expose a weapon-panel damage number. Not skill DPS. */
  weaponPanelDpsDelta: number | null;
  ehpDelta: null;
  playstyleScoreDelta: number;
}

export interface UpgradeEvaluation {
  verdict: 'Upgrade' | 'Sidegrade' | 'Downgrade';
  confidence: 'High' | 'Medium';
  candidate: PoeItem;
  current: PoeItem | null;
  delta: UpgradeDelta;
  highlights: string[];
  warnings: string[];
  runeRecommendation: string;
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
  } | null;
  weaponSetTip: string;
  providerUsed: string;
}

export interface PassiveNodePreviewDelta {
  nodeId: string;
  action: 'allocate' | 'refund';
  dpsDelta: null;
  dpsDeltaPct: null;
  ehpDelta: null;
  lifeDelta: number;
  esDelta: number;
  manaDelta: number;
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
    published?: boolean;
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
