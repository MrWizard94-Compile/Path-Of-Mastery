import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBuildMetrics,
  generateBuiltInChatAdvice,
  generateTreeOptimizationPlan,
  previewPassiveNodeToggle,
} from './buildEngine';
import { decodeBuildFromShareParam, encodeBuildToShareParam } from './buildShare';
import { normalizeGggCharacter, parseBuildPlannerJson } from './poe2Schema';
import { emptyStats } from './stats';
import type { Poe2Build } from '../types/poe2';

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
          { name: 'Controlled Destruction', tag: 'Spell', manaMultiplier: 120, effectSummary: '30% More Spell Damage (No Crit)' },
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
        supports: [{ name: 'Clarity', tag: 'Mana', manaMultiplier: 100, effectSummary: '+10 Spirit · 30% Mana Regen' }],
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
        connections: ['n-crit', 'n-def'],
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
        id: 'n-def',
        name: 'Stun Ward',
        kind: 'Notable',
        x: 180,
        y: 260,
        allocated: false,
        weaponSet: 'Shared',
        category: 'Defense',
        stats: ['Gain Stun Threshold equal to 100% of Maximum Energy Shield', '+120 to maximum Energy Shield'],
        connections: ['n-start'],
        pointCost: 3,
      },
    ],
  };
}

test('computes accurate Spirit reservation, resistances, and EHP', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build);

  // Base 100 + Body 48 + Amulet 42 = 190 Spirit total
  assert.equal(metrics.spiritTotal, 190);
  // Archmage 100 + Clarity (+10 Spirit) + Grim Feast 30 = 140 reserved
  assert.equal(metrics.spiritReserved, 140);
  assert.equal(metrics.spiritAvailable, 50);

  // Elemental resists capped (75+) after -60 Cruel penalty
  assert.ok(metrics.resistances.fire >= 75);
  assert.ok(metrics.resistances.cold >= 75);
  assert.ok(metrics.resistances.lightning >= 75);
  assert.ok(metrics.effectiveHp > 5000);
});

test('returns 0 primaryDps rather than fabricated fallback when no skill reports DPS', () => {
  const build = createBuildFixture();
  build.skills[0].estimatedDps = 0;
  const metrics = computeBuildMetrics(build);
  assert.equal(metrics.primaryDps, 0);
});

test('previewPassiveNodeToggle calculates accurate DPS and EHP deltas for hover tooltips', () => {
  const build = createBuildFixture();

  // Start node cannot be toggled
  assert.equal(previewPassiveNodeToggle(build, 'n-start'), null);

  // Unallocated Defense node should show allocate action and positive EHP + ES delta
  const defPreview = previewPassiveNodeToggle(build, 'n-def');
  assert.ok(defPreview);
  assert.equal(defPreview.action, 'allocate');
  assert.ok(defPreview.ehpDelta > 0, `Expected positive EHP delta, got ${defPreview.ehpDelta}`);
  assert.ok(defPreview.esDelta > 0, `Expected positive ES delta, got ${defPreview.esDelta}`);

  // Allocated Crit node should show refund action and negative DPS % delta
  const critPreview = previewPassiveNodeToggle(build, 'n-crit');
  assert.ok(critPreview);
  assert.equal(critPreview.action, 'refund');
  assert.ok(critPreview.dpsDeltaPct < 0, `Expected negative DPS % delta, got ${critPreview.dpsDeltaPct}`);
});

test('detects Controlled Destruction + Crit passive conflict and recommends swap', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build);
  const plan = generateTreeOptimizationPlan(build, metrics);

  assert.ok(plan.swaps.length >= 1);
  assert.equal(plan.swaps[0].refundNodeName, 'Overcharge Precision');
  assert.equal(plan.swaps[0].priority, 'High');
  assert.ok(plan.recommendedAnoint.notable.length > 0);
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
  assert.throws(
    () => parseBuildPlannerJson('{}'),
    /missing required field "name"/,
  );

  const validJson = JSON.stringify({
    name: 'Kaelen_Storm',
    class: 'Monk',
    ascendancy: 'Invoker',
    level: 90,
    skills: [{ name: 'Tempest Flurry', level: 20, supports: ['Martial Tempo', 'Lightning Infusion'] }],
  });
  const imported = parseBuildPlannerJson(validJson);
  assert.equal(imported.characterName, 'Kaelen_Storm');
  assert.equal(imported.className, 'Monk');
  assert.equal(imported.ascendancy, 'Invoker');
  assert.equal(imported.level, 90);
  assert.equal(imported.skills.length, 1);
  assert.equal(imported.skills[0].estimatedDps, 0);
  assert.equal(imported.passiveNodes.length, 0);
  assert.equal(imported.league, '');
});

test('normalizeGggCharacter extracts real API fields without fabricating DPS or passives', () => {
  const normalized = normalizeGggCharacter({
    character: {
      name: 'LiveChar',
      class: 'Ranger',
      ascendancyClass: 'Deadeye',
      level: 88,
      league: 'Standard',
      equipment: [
        {
          id: 'am1',
          inventoryId: 'Amulet',
          name: 'Solaris',
          baseType: 'Solar Amulet',
          frameType: 2,
          ilvl: 81,
          enchantMods: ['Allocates Wild Storm'],
          implicitMods: ['+15 to Spirit'],
          explicitMods: ['+30 to Spirit'],
        },
      ],
      skills: [],
    },
  });

  assert.equal(normalized.characterName, 'LiveChar');
  assert.equal(normalized.anointName, 'Wild Storm');
  assert.equal(normalized.items.length, 1);
  assert.equal(normalized.items[0].stats.spirit, 45);
  assert.equal(normalized.passiveNodes.length, 0);
});

test('encodes and decodes compressed client-side build share links cleanly', async () => {
  const build = createBuildFixture();
  const token = await encodeBuildToShareParam(build);
  assert.ok(token.startsWith('z.') || token.startsWith('r.'));

  const decoded = await decodeBuildFromShareParam(token);
  assert.equal(decoded.characterName, build.characterName);
  assert.equal(decoded.className, build.className);
  assert.equal(decoded.ascendancy, build.ascendancy);
  assert.equal(decoded.level, build.level);
  assert.equal(decoded.passiveNodes.length, build.passiveNodes.length);
  assert.equal(decoded.skills.length, build.skills.length);
});

test('versioned game data bundle exists and passes 100% mod parser coverage', () => {
  const bundlePath = path.resolve(process.cwd(), 'public', 'game-data', 'poe2-bundle.json');
  assert.ok(fs.existsSync(bundlePath), 'Expected public/game-data/poe2-bundle.json to exist');

  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8')) as {
    bundleVersion: string;
    checksum: string;
    gems: unknown[];
    mechanics: unknown[];
    classes: unknown[];
    modParserCheck: { checked: number; unrecognized: string[] };
  };

  assert.ok(bundle.bundleVersion.length > 0);
  assert.ok(bundle.checksum.length >= 8);
  assert.ok(bundle.gems.length >= 20);
  assert.ok(bundle.mechanics.length >= 6);
  assert.ok(bundle.classes.length >= 8);
  assert.ok(bundle.modParserCheck.checked >= 20, `Expected >=20 checked mods, got ${bundle.modParserCheck.checked}`);
  assert.equal(bundle.modParserCheck.unrecognized.length, 0);
});

test('preserves reported skill DPS without penalty when no passive nodes are imported', () => {
  const build = createBuildFixture();
  build.passiveNodes = [];
  const metrics = computeBuildMetrics(build);
  assert.equal(metrics.primaryDps, 142500);
});

test('sanitizes malformed passiveNodes and invalid item slots safely during import', () => {
  const malformed = JSON.stringify({
    name: 'SanitizeTest',
    class: 'Ranger',
    items: [{ slot: 'InvalidSlotName', name: 'Weird Gear', itemLevel: 999 }],
    passiveNodes: [null, 'bad-entry', { name: 'Partial Node', x: 'NaN', connections: 'not-an-array' }],
  });
  const parsed = parseBuildPlannerJson(malformed);
  assert.equal(parsed.items[0].slot, 'MainHand');
  assert.equal(parsed.items[0].itemLevel, 100);
  assert.equal(parsed.passiveNodes.length, 1);
  assert.deepEqual(parsed.passiveNodes[0].connections, []);
  assert.deepEqual(parsed.passiveNodes[0].stats, []);
  assert.equal(parsed.passiveNodes[0].x, 0);

  // Must compute cleanly without throwing
  const metrics = computeBuildMetrics(parsed);
  assert.ok(Number.isFinite(metrics.effectiveHp));
});

test('generates grounded built-in chat advice referencing character stats and routes intents accurately', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build);
  const survReply = generateBuiltInChatAdvice(build, metrics, 'How can I survive pinnacle bosses better?');
  assert.ok(survReply.includes('FixtureCaster'));
  assert.ok(survReply.includes('EHP'));

  const spiritReply = generateBuiltInChatAdvice(build, metrics, 'Audit my Spirit reservation and Support Gem links.');
  assert.ok(spiritReply.includes('140 / 190 Spirit'));

  const respecReply = generateBuiltInChatAdvice(build, metrics, 'Which passive nodes should I respec for my playstyle?');
  assert.ok(respecReply.includes('Overcharge Precision'));
});

test('sanitizes string/NaN item stats, null items/skills, and invalid playstyle in parseBuildPlannerJson', () => {
  const hostile = JSON.stringify({
    name: 'HostilePayload',
    class: 'Monk',
    items: [
      null,
      {
        slot: 'Ring1',
        name: 'Corrupt Ring',
        stats: { life: '120', fireRes: 'NaN', mana: 'Infinity', extraInjected: 999 },
      },
    ],
    skills: [null, { name: 'Ice Strike', supports: [null, 'Martial Tempo'] }],
    playstyle: {
      archetype: 'BOGUS_ARCHETYPE',
      contentFocus: 'BOGUS_CONTENT',
      budgetTier: 'BOGUS_BUDGET',
      bossingWeight: 999,
      defenseWeight: -25,
      comboTolerance: 'NaN',
    },
  });

  const parsed = parseBuildPlannerJson(hostile);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].stats.life, 120);
  assert.equal(parsed.items[0].stats.fireRes, 0);
  assert.equal(parsed.items[0].stats.mana, 0);
  assert.equal('extraInjected' in parsed.items[0].stats, false);
  assert.equal(parsed.skills.length, 1);
  assert.equal(parsed.skills[0].supports.length, 1);
  assert.equal(parsed.playstyle.archetype, 'One-Button Mapper');
  assert.equal(parsed.playstyle.bossingWeight, 100);
  assert.equal(parsed.playstyle.defenseWeight, 0);
  assert.equal(parsed.playstyle.comboTolerance, 50);

  const metrics = computeBuildMetrics(parsed);
  assert.ok(Number.isFinite(metrics.life));
  assert.ok(Number.isFinite(metrics.effectiveHp));
  const plan = generateTreeOptimizationPlan(parsed, metrics);
  assert.equal(plan.recommendedAnoint.notable, 'Subterfuge Mask');
});

test('normalizeGggCharacter extracts item base defences and weapon DPS from GGG properties array', () => {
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
          explicitMods: ['+110 to maximum Life'],
        },
        {
          id: 'weap1',
          inventoryId: 'Weapon',
          name: 'Colossus Breaker',
          baseType: 'Cultist Greathammer',
          frameType: 2,
          ilvl: 82,
          properties: [
            { name: 'Physical Damage', values: [['400-600', 1]] },
            { name: 'Attacks per Second', values: [['1.20', 0]] },
          ],
          explicitMods: [],
        },
      ],
      skills: [],
    },
  });

  const chest = normalized.items.find((i) => i.slot === 'BodyArmour');
  const weap = normalized.items.find((i) => i.slot === 'MainHand');
  assert.equal(chest?.stats.armour, 1450);
  assert.equal(chest?.stats.life, 110);
  assert.equal(weap?.stats.physicalDps, 600);
});
