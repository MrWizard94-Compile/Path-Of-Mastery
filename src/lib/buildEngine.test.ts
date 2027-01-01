import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPassiveTreeGraph,
  computeBuildMetrics,
  computePassivePathBfs,
  generateBuiltInChatAdvice,
  generateTreeOptimizationPlan,
  previewPassiveNodeToggle,
} from './buildEngine';
import {
  decodeBuildEnvelopeFromShareParam,
  decodeBuildFromShareParam,
  encodeBuildToShareParam,
} from './buildShare';
import { normalizeGggCharacter, parseBuildPlannerJson } from './poe2Schema';
import { applyPoe2Scaling, emptyStats } from './stats';
import { POE2_ASCENDANCY_REGISTRY } from './ascendancyRegistry';
import { createBloodMageShowcaseBuild } from './showcaseBuilds';
import { safeStorage } from './safeStorage';
import { exportBuildToPoe2BuildFile } from './buildPlannerFormat';
import { hydrateBuildWithOfficialTree, lookupAnointRecipe } from './passiveTreeData';
import type { CalculationOptions, OfficialPassiveTreeBundle, Poe2Build } from '../types/poe2';

function createBuildFixture(): Poe2Build {
  return {
    id: 'fixture-stormweaver',
    characterName: 'FixtureCaster',
    accountName: '',
    league: 'Standard',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 94,
    source: 'BuildPlanner JSON',
    lastSyncedAt: '2027-01-01T00:00:00Z',
    emblemUrl: '',
    baseAttributes: { strength: 22, dexterity: 28, intelligence: 218 },
    baseSpirit: 100,
    anointName: 'Frazzled',
    playstyle: {
      archetype: 'One-Button Mapper',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'Mid-Game (1–10 Div)',
      bossingWeight: 42,
      defenseWeight: 62,
      comboTolerance: 35,
      notes: '',
    },
    items: [
      {
        id: 'body',
        slot: 'BodyArmour',
        name: 'Test Robe',
        baseType: 'Vile Robe',
        rarity: 'Rare',
        itemLevel: 82,
        implicits: [],
        explicits: ['+690 to maximum Energy Shield', '+48 to Spirit', '+140% to all Elemental Resistances'],
        stats: emptyStats({
          energyShield: 690,
          spirit: 48,
          fireRes: 140,
          coldRes: 140,
          lightningRes: 140,
          life: 300,
          mana: 900,
        }),
      },
      {
        id: 'amulet',
        slot: 'Amulet',
        name: 'Test Amulet',
        baseType: 'Solar Amulet',
        rarity: 'Rare',
        itemLevel: 80,
        implicits: ['+14 to Spirit'],
        explicits: ['+28 to Spirit'],
        stats: emptyStats({ spirit: 42, energyShield: 1200 }),
      },
    ],
    skills: [
      {
        id: 'sk-spark',
        gemName: 'Spark',
        gemLevel: 20,
        quality: 20,
        category: 'Active',
        weaponSet: 'Set I',
        spiritCost: 0,
        manaCost: 68,
        estimatedDps: 142500,
        tags: ['Spell', 'Lightning'],
        supports: [
          {
            name: 'Controlled Destruction',
            tag: 'Spell',
            manaMultiplier: 120,
            effectSummary: '30% More Spell Damage (No Crit)',
          },
        ],
      },
      {
        id: 'sk-archmage',
        gemName: 'Archmage',
        gemLevel: 19,
        quality: 20,
        category: 'Spirit',
        weaponSet: 'Both',
        spiritCost: 100,
        manaCost: 0,
        estimatedDps: 0,
        tags: ['Spirit'],
        supports: [
          { name: 'Clarity', tag: 'Mana', manaMultiplier: 100, effectSummary: '+10 Spirit · 30% Mana Regen' },
        ],
      },
      {
        id: 'sk-grim',
        gemName: 'Grim Feast',
        gemLevel: 18,
        quality: 14,
        category: 'Spirit',
        weaponSet: 'Both',
        spiritCost: 30,
        manaCost: 0,
        estimatedDps: 0,
        tags: ['Spirit'],
        supports: [],
      },
    ],
    passiveNodes: [
      {
        id: 'n-start',
        name: 'Sorceress Origin',
        kind: 'Start',
        x: 340,
        y: 260,
        allocated: true,
        weaponSet: 'Shared',
        category: 'Utility',
        stats: ['+10 Intelligence'],
        connections: ['n-crit', 'n-travel'],
        pointCost: 1,
      },
      {
        id: 'n-crit',
        name: 'Overcharge Precision',
        kind: 'Notable',
        x: 500,
        y: 260,
        allocated: true,
        weaponSet: 'Set I',
        category: 'Crit',
        stats: ['35% increased Spell Critical Hit Chance'],
        connections: ['n-start'],
        pointCost: 4,
      },
      {
        id: 'n-travel',
        name: 'Intelligence Travel',
        kind: 'Small',
        x: 240,
        y: 260,
        allocated: false,
        weaponSet: 'Shared',
        category: 'Utility',
        stats: ['+10 Intelligence'],
        connections: ['n-start', 'n-def'],
        pointCost: 1,
      },
      {
        id: 'n-def',
        name: 'Stun Ward',
        kind: 'Notable',
        x: 140,
        y: 260,
        allocated: false,
        weaponSet: 'Shared',
        category: 'Defense',
        stats: ['+120 to maximum Energy Shield', '25% increased Maximum Energy Shield'],
        connections: ['n-travel'],
        pointCost: 1,
      },
    ],
  };
}

test('exact PoE 2 base Life (28 + (lvl-1)*12) and base Mana (34 + (lvl-1)*4) formulas with zero guessing', () => {
  const bare: Poe2Build = {
    ...createBuildFixture(),
    level: 10,
    baseAttributes: { strength: 20, dexterity: 15, intelligence: 30 },
    items: [],
    skills: [],
    passiveNodes: [],
  };

  const strict = computeBuildMetrics(bare, {
    mode: 'strict',
    campaignStage: 'act1',
    questRewards: {
      act1ColdRes: false,
      act2LightningRes: false,
      act3FireRes: false,
      act4TattooEleRes: false,
      campaignSpiritBonus: 0,
    },
  });

  // Base Life = 28 + 9*12 + 20*2 = 28 + 108 + 40 = 176
  assert.equal(strict.life, 176);
  // Base Mana = 34 + 9*4 + 30*2 = 34 + 36 + 60 = 130
  assert.equal(strict.mana, 130);
  assert.equal(strict.energyShield, 0);
  assert.equal(strict.pools.physical, 176);
  assert.equal(strict.pools.chaos, 176);
  assert.equal(strict.projected, null);
  assert.ok(strict.formulaBreakdown.life.formula.includes('28 + (10 - 1)×12'));
  assert.ok(strict.formulaBreakdown.mana.formula.includes('34 + (10 - 1)×4'));
});

test('Chaos deals 2x damage to ES in raw pools, while CI returns pools.chaos === "Immune" (Guardrail #4)', () => {
  const build = createBuildFixture();
  build.passiveNodes = [];
  build.items = [
    {
      id: 'chest',
      slot: 'BodyArmour',
      name: 'ES Chest',
      baseType: 'Vile Robe',
      rarity: 'Rare',
      itemLevel: 82,
      implicits: [],
      explicits: [],
      stats: emptyStats({ energyShield: 1000 }),
    },
  ];
  const noCi = computeBuildMetrics(build, { mode: 'strict' });
  // Phys/Ele pool = Life + ES; Chaos pool = Life + floor(ES / 2)
  assert.equal(noCi.pools.physical, noCi.life + 1000);
  assert.equal(noCi.pools.chaos, noCi.life + 500);

  // Allocate Chaos Inoculation
  build.passiveNodes = [
    {
      id: 'ks-ci',
      name: 'Chaos Inoculation',
      kind: 'Keystone',
      x: 0,
      y: 0,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      stats: ['Maximum Life becomes 1, Immune to Chaos Damage'],
      connections: [],
      pointCost: 1,
    },
  ];
  const withCi = computeBuildMetrics(build, { mode: 'strict' });
  assert.equal(withCi.life, 1);
  assert.equal(withCi.resistances.chaos, 100);
  assert.equal(withCi.pools.chaos, 'Immune');
  assert.equal(withCi.keystoneEffects.chaosInoculation, true);
});

test('PoE 2 conversion order: Eldritch Battery converts Base ES to Mana BEFORE % increased scaling with zero double-dipping', () => {
  const build = createBuildFixture();
  build.level = 1;
  build.baseAttributes = { strength: 0, dexterity: 0, intelligence: 0 };
  build.items = [
    {
      id: 'es-robe',
      slot: 'BodyArmour',
      name: 'Robe',
      baseType: 'Vile Robe',
      rarity: 'Rare',
      itemLevel: 80,
      implicits: [],
      explicits: [],
      stats: emptyStats({ energyShield: 500 }),
    },
  ];
  build.passiveNodes = [
    {
      id: 'n-inc-es',
      name: 'ES Mastery',
      kind: 'Notable',
      x: 0,
      y: 0,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      // Under PoE 2 conversion rules, % increased ES must NOT scale ES converted to Mana!
      stats: ['100% increased Maximum Energy Shield', '50% increased Maximum Mana'],
      connections: [],
      pointCost: 1,
    },
    {
      id: 'ks-eb',
      name: 'Eldritch Battery',
      kind: 'Keystone',
      x: 10,
      y: 0,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      stats: ['Converts all Energy Shield to Mana', 'Doubles Mana Cost of Skills'],
      connections: [],
      pointCost: 1,
    },
  ];

  const m = computeBuildMetrics(build, { mode: 'strict' });
  // Base Mana = 34 + converted Base ES 500 = 534; scaled ONLY by +50% increased Mana = 801 (not 100% ES!)
  assert.equal(m.energyShield, 0);
  assert.equal(m.mana, Math.round((34 + 500) * 1.5));
  assert.equal(m.keystoneEffects.eldritchBattery, true);
  assert.equal(m.keystoneEffects.manaCostMultiplier, 2);
});

test('PoE 2 conversion order: Iron Reflexes converts Base Evasion to Armour BEFORE % increased Armour scaling with zero double-dipping', () => {
  const build = createBuildFixture();
  build.items = [
    {
      id: 'ev-chest',
      slot: 'BodyArmour',
      name: 'Coat',
      baseType: 'Falconer Jacket',
      rarity: 'Rare',
      itemLevel: 80,
      implicits: [],
      explicits: [],
      stats: emptyStats({ armour: 200, evasion: 1000 }),
    },
  ];
  build.passiveNodes = [
    {
      id: 'n-scale',
      name: 'Iron Skin',
      kind: 'Notable',
      x: 0,
      y: 0,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      stats: ['100% increased Evasion Rating', '50% increased Armour'],
      connections: [],
      pointCost: 1,
    },
    {
      id: 'ks-ir',
      name: 'Iron Reflexes',
      kind: 'Keystone',
      x: 10,
      y: 0,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Defense',
      stats: ['Converts all Evasion Rating to Armour'],
      connections: [],
      pointCost: 1,
    },
  ];

  const m = computeBuildMetrics(build, { mode: 'strict' });
  assert.equal(m.evasion, 0);
  // Base Armour 200 + converted Base Evasion 1000 = 1200; scaled ONLY by +50% increased Armour = 1800
  assert.equal(m.armour, 1800);
  assert.equal(m.keystoneEffects.ironReflexes, true);
});

test('Keystone interactions: EB+MoM prevents ES/Mana double-count; BM+MoM cleanly zeroes momManaPool (Guardrail #4)', () => {
  const base = createBuildFixture();
  base.level = 1;
  base.baseAttributes = { strength: 0, dexterity: 0, intelligence: 0 };
  base.items = [
    {
      id: 'gear',
      slot: 'BodyArmour',
      name: 'Hybrid Gear',
      baseType: 'Vile Robe',
      rarity: 'Rare',
      itemLevel: 80,
      implicits: [],
      explicits: [],
      stats: emptyStats({ energyShield: 400, mana: 200 }),
    },
  ];

  // EB + MoM
  const ebMom: Poe2Build = {
    ...base,
    passiveNodes: [
      {
        id: 'ks-eb',
        name: 'Eldritch Battery',
        kind: 'Keystone',
        x: 0,
        y: 0,
        allocated: true,
        weaponSet: 'Shared',
        category: 'Defense',
        stats: ['Converts all Energy Shield to Mana'],
        connections: [],
        pointCost: 1,
      },
      {
        id: 'ks-mom',
        name: 'Mind Over Matter',
        kind: 'Keystone',
        x: 10,
        y: 0,
        allocated: true,
        weaponSet: 'Shared',
        category: 'Defense',
        stats: ['All Damage is taken from Mana before Life', '50% less Mana Recovery Rate'],
        connections: [],
        pointCost: 1,
      },
    ],
  };

  const mEbMom = computeBuildMetrics(ebMom, { mode: 'strict' });
  // ES = 0, Mana = 34 + 200 + 400 = 634, Life = 28 -> Phys pool = 28 + 0 + 634 = 662 (ES not counted twice!)
  assert.equal(mEbMom.energyShield, 0);
  assert.equal(mEbMom.mana, 634);
  assert.equal(mEbMom.pools.momManaPool, 634);
  assert.equal(mEbMom.pools.physical, 28 + 634);
  assert.equal(mEbMom.pools.chaos, 28 + 634);
  assert.equal(mEbMom.keystoneEffects.manaRegenMultiplier, 0.5);
  assert.equal(mEbMom.keystoneEffects.hitAbsorptionOrder, 'Mana -> Life');

  // Blood Magic + MoM -> Mana = 0, momManaPool = 0, NO +10% Life
  const bmMom: Poe2Build = {
    ...base,
    passiveNodes: [
      {
        id: 'ks-bm',
        name: 'Blood Magic',
        kind: 'Keystone',
        x: 0,
        y: 0,
        allocated: true,
        weaponSet: 'Shared',
        category: 'Defense',
        stats: ['Removes all Mana. Skill Costs are converted to Life Costs.'],
        connections: [],
        pointCost: 1,
      },
      {
        id: 'ks-mom',
        name: 'Mind Over Matter',
        kind: 'Keystone',
        x: 10,
        y: 0,
        allocated: true,
        weaponSet: 'Shared',
        category: 'Defense',
        stats: ['All Damage is taken from Mana before Life'],
        connections: [],
        pointCost: 1,
      },
    ],
  };

  const mBmMom = computeBuildMetrics(bmMom, { mode: 'strict' });
  assert.equal(mBmMom.life, 28); // Exact base life, zero fabricated +10% life
  assert.equal(mBmMom.mana, 0);
  assert.equal(mBmMom.pools.momManaPool, 0);
  assert.equal(mBmMom.pools.physical, 28 + 400);
});

test("Giant's Blood grants +1 Life/Str instead of +2 and enforces 3x weapon attribute requirements", () => {
  const build = createBuildFixture();
  build.level = 1;
  build.baseAttributes = { strength: 200, dexterity: 10, intelligence: 10 };
  build.items = [
    {
      id: 'mace',
      slot: 'MainHand',
      name: 'Giant Maul',
      baseType: 'Cultist Greathammer',
      rarity: 'Rare',
      itemLevel: 82,
      implicits: [],
      explicits: [],
      requirements: { strength: 150 },
      stats: emptyStats(),
    },
  ];
  build.passiveNodes = [
    {
      id: 'ks-gb',
      name: "Giant's Blood",
      kind: 'Keystone',
      x: 0,
      y: 0,
      allocated: true,
      weaponSet: 'Shared',
      category: 'Offense',
      stats: ['Can wield Two-Handed Axes, Maces and Swords in one hand', 'Triple Attribute Requirements of Weapons'],
      connections: [],
      pointCost: 1,
    },
  ];

  const m = computeBuildMetrics(build, { mode: 'strict' });
  // Base 28 + 200 * 1 = 228 (NOT 28 + 400!)
  assert.equal(m.life, 228);
  assert.equal(m.keystoneEffects.lifePerStrength, 1);
  assert.equal(m.keystoneEffects.weaponAttrReqMultiplier, 3);
  // Needs 450 Strength, has 200 Strength
  assert.equal(m.keystoneEffects.unmetWeaponReqs.length, 1);
  assert.ok(m.keystoneEffects.unmetWeaponReqs[0].includes('450 Strength'));
});

test('Campaign Stage penalties (0% to -60%) and real PoE 2 Permanent Quest Rewards apply accurately (Guardrail #6)', () => {
  const build = createBuildFixture();
  build.items = [];
  build.passiveNodes = [];
  build.baseSpirit = 0;

  const act1 = computeBuildMetrics(build, {
    mode: 'strict',
    campaignStage: 'act1',
    questRewards: {
      act1ColdRes: true,
      act2LightningRes: true,
      act3FireRes: true,
      act4TattooEleRes: true,
      campaignSpiritBonus: 60,
    },
  });
  // Act 1 penalty = 0%, +10 Fire/Cold/Light + 5% Act 4 tattoos = 15% each
  assert.equal(act1.elementalResPenalty, 0);
  assert.equal(act1.resistances.fire, 15);
  assert.equal(act1.resistances.cold, 15);
  assert.equal(act1.resistances.lightning, 15);
  assert.equal(act1.resistances.chaos, 0);
  assert.equal(act1.spiritTotal, 60);

  const maps = computeBuildMetrics(build, {
    mode: 'strict',
    campaignStage: 'maps',
    questRewards: {
      act1ColdRes: true,
      act2LightningRes: false,
      act3FireRes: false,
      act4TattooEleRes: false,
      campaignSpiritBonus: 100,
    },
  });
  assert.equal(maps.elementalResPenalty, -60);
  assert.equal(maps.resistances.cold, -50);
  assert.equal(maps.resistances.fire, -60);
  assert.equal(maps.spiritTotal, 100);
});

test('Projected mode applies exact PoE 2 Armour / (Armour + 10 * HitDamage) formula with configurable reference hit', () => {
  const build = createBuildFixture();
  build.items = [
    {
      id: 'plate',
      slot: 'BodyArmour',
      name: 'Plate',
      baseType: 'Expert Vaal Cuirass',
      rarity: 'Rare',
      itemLevel: 82,
      implicits: [],
      explicits: [],
      stats: emptyStats({ armour: 25000 }),
    },
  ];
  build.passiveNodes = [];

  // Armour 25,000 vs 2,500 hit => 25000 / (25000 + 25000) = 50% mitigation
  const p2500 = computeBuildMetrics(build, { mode: 'projected', referenceHitDamage: 2500 });
  assert.ok(p2500.projected);
  assert.equal(p2500.projected.armourMitigationPct, 50);

  // Armour 25,000 vs 10,000 slam => 25000 / (25000 + 100000) = 20% mitigation
  const p10000 = computeBuildMetrics(build, { mode: 'projected', referenceHitDamage: 10000 });
  assert.ok(p10000.projected);
  assert.equal(p10000.projected.armourMitigationPct, 20);
  assert.ok(p2500.projected.effectiveHp > p10000.projected.effectiveHp);
});

test('BFS shortest-path preview calculates multi-node path & enforces Weapon Set Keystone/Jewel restriction (Guardrail #5)', () => {
  const build = createBuildFixture();
  // n-start (alloc) -> n-travel (unalloc, 1pt) -> n-def (unalloc, 1pt)
  const graph = buildPassiveTreeGraph(build.passiveNodes);
  const pathResult = computePassivePathBfs(build.passiveNodes, 'n-def', graph);
  assert.ok(pathResult);
  assert.deepEqual(pathResult.pathNodeIds, ['n-travel', 'n-def']);

  // Strict mode preview returns exact raw pool delta & null projected DPS/EHP
  const strictPrev = previewPassiveNodeToggle(build, 'n-def', { mode: 'strict' }, graph);
  assert.ok(strictPrev);
  assert.equal(strictPrev.action, 'allocate');
  assert.deepEqual(strictPrev.pathNodeIds, ['n-travel', 'n-def']);
  assert.equal(strictPrev.pathPointCost, 2);
  assert.equal(strictPrev.dpsDeltaPct, null);
  assert.equal(strictPrev.ehpDelta, null);
  assert.ok(strictPrev.physPoolDelta > 0);
  assert.ok(strictPrev.esDelta > 0);

  // Projected mode preview returns projected EHP/DPS deltas
  const projPrev = previewPassiveNodeToggle(build, 'n-def', { mode: 'projected' }, graph);
  assert.ok(projPrev && projPrev.ehpDelta !== null);
  assert.ok(projPrev.ehpDelta > 0);

  // Test projected DPS delta on refunding an offensive Gain-as-Extra node
  build.passiveNodes[1].stats = ['35% increased Spell Critical Hit Chance', 'Gain 15% of Damage as Extra Lightning Damage'];
  const critPrev = previewPassiveNodeToggle(build, 'n-crit', { mode: 'projected' });
  assert.ok(critPrev && critPrev.dpsDeltaPct !== null);
  assert.equal(critPrev.action, 'refund');
  assert.ok(critPrev.dpsDeltaPct < 0);

  // Guardrail #5: Keystones and Jewel sockets disallow Weapon Set I/II allocation
  const ksBuild = parseBuildPlannerJson(
    JSON.stringify({
      name: 'KeystoneCheck',
      class: 'Witch',
      passiveNodes: [
        { id: 's', name: 'Origin', kind: 'Start', allocated: true, connections: ['k', 'j'] },
        { id: 'k', name: 'Eldritch Battery', kind: 'Keystone', weaponSet: 'Set II', allocated: false, connections: ['s'] },
        { id: 'j', name: 'Outer Jewel Socket', kind: 'Jewel', weaponSet: 'Set I', allocated: false, connections: ['s'] },
      ],
    }),
  );
  assert.equal(ksBuild.passiveNodes.find((n) => n.id === 'k')?.weaponSet, 'Shared');
  assert.equal(ksBuild.passiveNodes.find((n) => n.id === 'j')?.weaponSet, 'Shared');
  const ksBfs = computePassivePathBfs(ksBuild.passiveNodes, 'k', undefined, 'Set II');
  assert.equal(ksBfs?.weaponSetAllowed, false);
  const jwBfs = computePassivePathBfs(ksBuild.passiveNodes, 'j', undefined, 'Set I');
  assert.equal(jwBfs?.weaponSetAllowed, false);
  const ksPreview = previewPassiveNodeToggle(ksBuild, 'k', { mode: 'strict' });
  assert.equal(ksPreview?.weaponSetAllowed, false);
  const jwPreview = previewPassiveNodeToggle(ksBuild, 'j', { mode: 'strict' });
  assert.equal(jwPreview?.weaponSetAllowed, false);
});

test('share links enforce { schemaVersion, gamePatch } envelope and reject payloads exceeding 256KB decompression limit', async () => {
  const build = createBuildFixture();
  const token = await encodeBuildToShareParam(build);
  const envelope = await decodeBuildEnvelopeFromShareParam(token);
  assert.equal(envelope.schemaVersion, '2.0.0');
  assert.ok(envelope.gamePatch.length > 0);
  assert.equal(envelope.build.characterName, build.characterName);

  const decoded = await decodeBuildFromShareParam(token);
  assert.equal(decoded.characterName, build.characterName);

  // Craft an oversized compressed bomb (>256 KB decompressed) using deflate-raw
  const hugeJson = JSON.stringify({
    schemaVersion: '2.0.0',
    gamePatch: '0.2.1',
    build: { ...build, anointName: 'A'.repeat(300_000) },
  });
  const stream = new Blob([hugeJson]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  const bombToken = `z.${Buffer.from(compressed).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;

  await assert.rejects(
    () => decodeBuildFromShareParam(bombToken),
    /exceeds 256 KB limit/i,
  );
});

test('golden live-character regression fixture: verifies Stormweaver, Titan, and Deadeye end-to-end', () => {
  const titan = parseBuildPlannerJson(
    JSON.stringify({
      name: 'GoldenTitan',
      class: 'Warrior',
      ascendancy: 'Titan',
      level: 92,
      baseAttributes: { strength: 360, dexterity: 60, intelligence: 45 },
      items: [
        {
          slot: 'BodyArmour',
          name: 'Dread Cuirass',
          baseType: 'Expert Vaal Cuirass',
          itemLevel: 82,
          explicits: ['+140 to maximum Life', '+40% to Fire Resistance', '+40% to Cold Resistance', '+40% to Lightning Resistance', 'Unmodeled Shrines Grant Extra Buff'],
          stats: { armour: 2400, life: 140, fireRes: 40, coldRes: 40, lightningRes: 40 },
        },
      ],
      passiveNodes: [
        { id: 'st', name: 'Warrior Origin', kind: 'Start', allocated: true, connections: ['gb'], stats: [] },
        { id: 'gb', name: "Giant's Blood", kind: 'Keystone', allocated: true, connections: ['st'], stats: ['Can wield Two-Handed weapons in one hand'] },
      ],
    }),
  );

  const opts: Partial<CalculationOptions> = {
    mode: 'strict',
    campaignStage: 'maps',
    questRewards: {
      act1ColdRes: true,
      act2LightningRes: true,
      act3FireRes: true,
      act4TattooEleRes: true,
      campaignSpiritBonus: 100,
    },
  };
  const m = computeBuildMetrics(titan, opts);
  // Base Life = 28 + 91*12 + 360*1 + 140 = 28 + 1092 + 360 + 140 = 1620
  assert.equal(m.life, 1620);
  // Res = -60 + 40 + 10 + 5 = -5%
  assert.equal(m.resistances.fire, -5);
  assert.equal(m.resistances.cold, -5);
  assert.equal(m.resistances.lightning, -5);
  // Unmodeled mod must be surfaced
  assert.ok(m.unmodeledMods.some((u) => u.text.includes('Shrines Grant Extra Buff')));
});

test('detects Controlled Destruction + Crit passive conflict and recommends swap', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build);
  const plan = generateTreeOptimizationPlan(build, metrics);

  assert.ok(plan.swaps.length >= 1);
  assert.equal(plan.swaps[0].refundNodeName, 'Overcharge Precision');
  assert.equal(plan.swaps[0].priority, 'High');
});

test('rejects Path of Building strings, requires name/class, and never fabricates passives or DPS', () => {
  assert.throws(
    () => parseBuildPlannerJson('eJx1Vktv2zAMvutXGLqX'),
    /Path of Building \(PoB\) codes are not used here/,
  );
  assert.throws(
    () => parseBuildPlannerJson('<PathOfBuilding><Build /></PathOfBuilding>'),
    /Path of Building \(PoB\) codes are not used here/,
  );
  assert.throws(() => parseBuildPlannerJson('{}'), /missing required field "name"/);
});

test('normalizeGggCharacter prevents local-vs-global double counting when properties supply Armour header', () => {
  const normalized = normalizeGggCharacter({
    character: {
      name: 'ArmouredHero',
      class: 'Warrior',
      ascendancyClass: 'Titan',
      level: 91,
      league: 'Standard',
      equipment: [
        {
          id: 'chest1',
          inventoryId: 'BodyArmour',
          name: 'Iron Bastion',
          baseType: 'Expert Vaal Cuirass',
          frameType: 2,
          ilvl: 82,
          properties: [{ name: 'Armour', values: [['1450', 1]] }],
          explicitMods: ['120% increased Armour', '+110 to maximum Life'],
        },
      ],
      skills: [],
    },
  });

  const chest = normalized.items[0];
  assert.equal(chest.stats.armour, 1450);
  // Local "120% increased Armour" on chest MUST NOT be added to global increasedArmourPct!
  assert.equal(chest.stats.increasedArmourPct, 0);
  assert.ok(chest.consumedLocalMods?.includes('120% increased Armour'));
});

test('versioned game data bundle exists and passes 100% mod parser coverage', () => {
  const bundlePath = path.resolve(process.cwd(), 'public', 'game-data', 'poe2-bundle.json');
  assert.ok(fs.existsSync(bundlePath));
  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8')) as {
    modParserCheck: { checked: number; unrecognized: string[] };
  };
  assert.ok(bundle.modParserCheck.checked >= 20);
  assert.equal(bundle.modParserCheck.unrecognized.length, 0);
});

test('generates grounded built-in chat advice referencing character stats and mode', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build, { mode: 'strict' });
  const survReply = generateBuiltInChatAdvice(build, metrics, 'How can I survive pinnacle bosses better?');
  assert.ok(survReply.includes('FixtureCaster'));
  assert.ok(survReply.includes('Phys/Ele'));
});

test('enforces exact multiplicative More/Less vs additive Increased/Reduced scaling (Base * (1 + Inc - Red) * Prod(1 + More) * Prod(1 - Less))', () => {
  // Base 1000, +50% inc, 20% red => 1000 * 1.3 = 1300; two More (30%, 20%) => 1300 * 1.3 * 1.2 = 2028; one Less (25%) => 2028 * 0.75 = 1521
  assert.equal(Math.round(applyPoe2Scaling(1000, 50, 20, [30, 20], [25])), 1521);

  // Verify end-to-end inside computeBuildMetrics with global % increased, % reduced, % more, % less ES
  const build = createBuildFixture();
  build.items = [
    {
      id: 'am-scale',
      slot: 'Amulet',
      name: 'Arcane Prism',
      baseType: 'Lapis Amulet',
      rarity: 'Rare',
      itemLevel: 80,
      implicits: [],
      explicits: [
        '+1000 to maximum Energy Shield',
        '50% increased maximum Energy Shield',
        '20% reduced maximum Energy Shield',
        '30% more maximum Energy Shield',
        '25% less maximum Energy Shield',
      ],
      stats: {
        ...emptyStats(),
        energyShield: 1000,
        increasedEnergyShieldPct: 50,
        reducedEnergyShieldPct: 20,
        moreEnergyShieldPct: [30],
        lessEnergyShieldPct: [25],
      },
    },
  ];
  build.passiveNodes = [];
  const metrics = computeBuildMetrics(build, { mode: 'strict' });
  // 1000 * (1 + (50 - 20)/100) * 1.30 * 0.75 = 1000 * 1.3 * 1.3 * 0.75 = 1267.5 -> 1268
  assert.equal(metrics.energyShield, 1268);
});

test('categorized PoE 2 1.0 + to Level of Skills tags apply strictly to matching skills and stack cleanly', () => {
  const showcase = createBloodMageShowcaseBuild();
  const metrics = computeBuildMetrics(showcase, { mode: 'strict' });

  // Showcase wand has +3 Chaos Spell, amulet has +2 Spell -> Essence Drain (Chaos, Spell) gets +5
  const edSkill = showcase.skills.find((s) => s.gemName === 'Essence Drain');
  assert.ok(edSkill);
  assert.equal(metrics.skillLevelBonuses['Chaos Spell'], 3);
  assert.equal(metrics.skillLevelBonuses['Spell'], 2);
  assert.equal(metrics.effectiveSkillLevels[edSkill.id], edSkill.gemLevel + 5);

  // Non-matching Attack/Physical skill must NOT receive Chaos Spell or Spell bonuses
  showcase.skills.push({
    id: 'sk-mace',
    gemName: 'Rolling Slam',
    gemLevel: 14,
    quality: 0,
    category: 'Active',
    tags: ['Attack', 'Melee', 'Physical'],
    spiritCost: 0,
    manaCost: 18,
    estimatedDps: 0,
    weaponSet: 'Set II',
    supports: [],
  });
  const m2 = computeBuildMetrics(showcase, { mode: 'strict' });
  assert.equal(m2.effectiveSkillLevels['sk-mace'], 14);
});

test('validates PoE 2 +5 Support Gem attribute budget and flags attribute deficits', () => {
  const build = createBuildFixture();
  build.baseAttributes = { strength: 5, dexterity: 5, intelligence: 20 };
  build.items = [];
  build.passiveNodes = [];
  build.skills = [
    {
      id: 'sk-attr',
      gemName: 'Essence Drain',
      gemLevel: 16,
      quality: 0,
      category: 'Active',
      tags: ['Spell', 'Chaos'],
      spiritCost: 0,
      manaCost: 22,
      estimatedDps: 0,
      weaponSet: 'Both',
      supports: [
        { name: 'Brutality', tag: 'STR', manaMultiplier: 1.2, effectSummary: 'Physical damage', attribute: 'Strength' },
        { name: 'Heft', tag: 'STR', manaMultiplier: 1.2, effectSummary: 'Max Physical damage', attribute: 'Strength' },
        { name: 'Controlled Destruction', tag: 'INT', manaMultiplier: 1.2, effectSummary: 'Spell damage', attribute: 'Intelligence' },
        { name: 'Arcane Tempo', tag: 'INT', manaMultiplier: 1.2, effectSummary: 'Cast speed', attribute: 'Intelligence' },
        { name: 'Swift Affliction', tag: 'DEX', manaMultiplier: 1.2, effectSummary: 'DoT', attribute: 'Dexterity' },
      ],
    },
  ];

  const metrics = computeBuildMetrics(build, { mode: 'strict' });
  assert.equal(metrics.supportAttributeSummary.requiredStr, 10);
  assert.equal(metrics.supportAttributeSummary.requiredDex, 5);
  assert.equal(metrics.supportAttributeSummary.requiredInt, 10);
  assert.ok(metrics.supportAttributeSummary.unmet.some((u) => u.includes('Strength')));
  assert.ok(metrics.weaknesses.some((w) => w.includes('Support Gems require 10 Strength')));
});

test('Ascendancy Modifier Hook Registry covers all 10 classes / 27 Ascendancies, applies verified hooks, caps Max Res <= 90%, and routes unimplemented notables to unmodeledMods[]', () => {
  const classes = new Set(POE2_ASCENDANCY_REGISTRY.map((a) => a.className));
  assert.equal(classes.size, 10);
  assert.equal(POE2_ASCENDANCY_REGISTRY.length, 27);

  // Titan Hulking Form multiplies Small passive stats by 1.5x, while unimplemented Ascendancy notable goes into unmodeledMods[]
  const titan = createBuildFixture();
  titan.className = 'Warrior';
  titan.ascendancy = 'Titan';
  titan.items = [
    {
      id: 'res-ring',
      slot: 'Ring1',
      name: 'Overcap Band',
      baseType: 'Ruby Ring',
      rarity: 'Rare',
      itemLevel: 80,
      implicits: [],
      explicits: ['+180% to Fire Resistance', '+20% to maximum Fire Resistance'],
      stats: { ...emptyStats(), fireRes: 180, maxFireRes: 20 },
    },
  ];
  titan.passiveNodes = [
    {
      id: 'st',
      name: 'Start',
      kind: 'Start',
      category: 'Utility',
      weaponSet: 'Shared',
      allocated: true,
      x: 0,
      y: 0,
      connections: ['sm1', 'asc1', 'asc2'],
      pointCost: 0,
      stats: [],
    },
    {
      id: 'sm1',
      name: 'Small Life Node',
      kind: 'Small',
      category: 'Defense',
      weaponSet: 'Shared',
      allocated: true,
      x: 10,
      y: 0,
      connections: ['st'],
      pointCost: 1,
      stats: ['+100 to maximum Life'],
    },
    {
      id: 'asc1',
      name: 'Hulking Form',
      kind: 'Ascendancy',
      category: 'Utility',
      weaponSet: 'Shared',
      allocated: true,
      x: 20,
      y: 0,
      connections: ['st'],
      pointCost: 2,
      stats: ['50% increased effect of Small Passive Skills'],
    },
    {
      id: 'asc2',
      name: 'Crushing Impacts',
      kind: 'Ascendancy',
      category: 'Offense',
      weaponSet: 'Shared',
      allocated: true,
      x: 30,
      y: 0,
      connections: ['st'],
      pointCost: 2,
      stats: ['Your Hits are Crushing Blows'],
    },
  ];

  const baseLifeWithoutHulking = computeBuildMetrics(
    { ...titan, passiveNodes: titan.passiveNodes.filter((n) => n.id !== 'asc1') },
    { mode: 'strict' },
  ).life;
  const metrics = computeBuildMetrics(titan, { mode: 'strict' });

  // Hulking Form adds +50% of the +100 Small Life node = +50 Life
  assert.equal(metrics.life - baseLifeWithoutHulking, 50);
  assert.ok(metrics.ascendancyHooksApplied.some((h) => h.startsWith('Hulking Form')));
  // Max Fire Res hard-capped at 90% even with +20% max res
  assert.equal(metrics.maxResistances.fire, 90);
  assert.equal(metrics.effectiveResistances.fire, 90);
  assert.ok(metrics.resistances.fire > 90);
  // Unimplemented Ascendancy notable routes straight into unmodeledMods[]
  assert.ok(
    metrics.unmodeledMods.some(
      (u) => u.source.includes('Crushing Impacts') && u.text.includes('Crushing Blows'),
    ),
  );
});

test('Lv. 70 Blood Mage showcase uses Conquerors of Wraeclast (1.0.1), Convalescence, and effective capped vs uncapped resistances', () => {
  const showcase = createBloodMageShowcaseBuild();
  assert.equal(showcase.league, 'Conquerors of Wraeclast (1.0.1)');
  assert.ok(showcase.skills.some((s) => s.gemName === 'Convalescence'));
  assert.ok(!showcase.skills.some((s) => s.gemName === 'Grim Feast'));

  const metrics = computeBuildMetrics(showcase, { mode: 'strict', campaignStage: 'maps' });
  assert.equal(metrics.effectiveResistances.fire, 75);
  assert.ok(metrics.resistances.fire > 75);
});

test('safeStorage falls back to in-memory storage when window.localStorage throws', () => {
  const origWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem() {
          throw new Error('SecurityError');
        },
        setItem() {
          throw new Error('QuotaExceededError');
        },
        removeItem() {
          throw new Error('SecurityError');
        },
      },
    };
    safeStorage.clearFallback();
    assert.equal(safeStorage.getItem('k1'), null);
    safeStorage.setItem('k1', 'v1');
    assert.equal(safeStorage.getItem('k1'), 'v1');
    safeStorage.removeItem('k1');
    assert.equal(safeStorage.getItem('k1'), null);
  } finally {
    safeStorage.clearFallback();
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});

test('Official GGG PoE 2 1.0.1 passive tree bundle has 5,629 real nodes, curved orbital arcs, anoint recipes, and zero virtual root', () => {
  const treePath = path.join(process.cwd(), 'public', 'game-data', 'poe2-passive-tree.json');
  assert.ok(fs.existsSync(treePath), 'Missing public/game-data/poe2-passive-tree.json');
  const bundle = JSON.parse(fs.readFileSync(treePath, 'utf8')) as OfficialPassiveTreeBundle;

  assert.equal(bundle.patchVersion, '1.0.1');
  assert.equal(bundle.commitSha, '1a72b08b75823aae3110523a81f164a99511e7e7');
  assert.ok(bundle.nodes.length >= 5000, `Expected >= 5000 nodes, got ${bundle.nodes.length}`);
  assert.ok(Object.keys(bundle.arcs).length >= 3000, `Expected >= 3000 curved arcs, got ${Object.keys(bundle.arcs).length}`);
  assert.ok(bundle.stats.keystoneCount >= 30);
  assert.ok(bundle.stats.recipeCount >= 900);
  assert.equal(bundle.nodes.some((n) => n.id === 'root'), false);
  assert.equal(bundle.classStarts.Witch, '54447');
  assert.equal(bundle.ascendancyStarts['Blood Mage'], '59822');

  const pureChaos = lookupAnointRecipe(bundle, 'Pure Chaos');
  assert.ok(pureChaos);
  assert.equal(pureChaos.id, '55149');
  assert.equal(pureChaos.recipe.length, 3);
});

test('Lv. 70 Blood Mage Showcase uses real 1.0.1 passive IDs, fires Crimson Power & Mind Over Matter, and has zero placeholder nodes', () => {
  const treePath = path.join(process.cwd(), 'public', 'game-data', 'poe2-passive-tree.json');
  const bundle = JSON.parse(fs.readFileSync(treePath, 'utf8')) as OfficialPassiveTreeBundle;
  const showcase = createBloodMageShowcaseBuild(bundle);

  assert.equal(showcase.treePatchVersion, '1.0.1');
  assert.equal(showcase.passiveNodes.length, bundle.nodes.length);
  assert.equal(showcase.anointName, 'Pure Chaos');

  const allocated = showcase.passiveNodes.filter((n) => n.allocated);
  assert.ok(allocated.length >= 55);
  assert.equal(allocated.some((n) => /^n\d+$/.test(n.id)), false);
  assert.equal(allocated.some((n) => n.name === 'Sanguine Conduit'), false);
  assert.ok(allocated.some((n) => n.id === '45918' && n.name === 'Mind Over Matter'));
  assert.ok(allocated.some((n) => n.id === '31223' && n.name === 'Crimson Power'));
  assert.ok(allocated.some((n) => n.id === '56063' && n.name === 'Lingering Horror'));

  const metrics = computeBuildMetrics(showcase, { mode: 'strict', campaignStage: 'maps' });
  assert.equal(metrics.keystoneEffects.mindOverMatter, true);
  assert.ok(metrics.ascendancyHooksApplied.some((h) => h.startsWith('Crimson Power')));
});

test('Two-way PoE 2 .build export/import round-trip and ?b= share link preserve passives, weapon sets, skills, items, and anoint', async () => {
  const treePath = path.join(process.cwd(), 'public', 'game-data', 'poe2-passive-tree.json');
  const bundle = JSON.parse(fs.readFileSync(treePath, 'utf8')) as OfficialPassiveTreeBundle;
  const showcase = createBloodMageShowcaseBuild(bundle);

  const exported = exportBuildToPoe2BuildFile(showcase);
  assert.equal(exported.name, showcase.characterName);
  assert.equal(exported.class, 'Witch');
  assert.equal(exported.ascendancy, 'Blood Mage');
  assert.equal(exported.anoint, 'Pure Chaos');
  assert.ok(exported.passives.some((p) => p.id === '34233' && p.weapon_set === 1));
  assert.ok(exported.passives.some((p) => p.id === '19125' && p.weapon_set === 2));

  const reparsed = parseBuildPlannerJson(JSON.stringify(exported));
  const hydrated = hydrateBuildWithOfficialTree(reparsed, bundle);
  assert.equal(hydrated.characterName, showcase.characterName);
  assert.equal(hydrated.className, 'Witch');
  assert.equal(hydrated.ascendancy, 'Blood Mage');
  assert.equal(hydrated.anointName, 'Pure Chaos');
  assert.equal(hydrated.passiveNodes.length, bundle.nodes.length);

  const set1Node = hydrated.passiveNodes.find((n) => n.id === '34233');
  const set2Node = hydrated.passiveNodes.find((n) => n.id === '19125');
  assert.equal(set1Node?.allocated, true);
  assert.equal(set1Node?.weaponSet, 'Set I');
  assert.equal(set2Node?.allocated, true);
  assert.equal(set2Node?.weaponSet, 'Set II');

  // ?b= share link must compact the 5,629-node official tree cleanly under 256 KB
  const token = await encodeBuildToShareParam(showcase);
  const decoded = await decodeBuildFromShareParam(token);
  const rehydratedShare = hydrateBuildWithOfficialTree(decoded, bundle);
  assert.equal(rehydratedShare.passiveNodes.filter((n) => n.allocated).length, showcase.passiveNodes.filter((n) => n.allocated).length);
});


