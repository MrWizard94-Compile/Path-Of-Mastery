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
import { normalizeGggCharacter, parseMasteryBuildJson } from './poe2Schema';
import { resolvePassiveAllocation, type PassiveTreeFile } from './passiveTree';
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
    source: 'Path of Mastery JSON',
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
        stats: ['+10 to Intelligence'],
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
    passiveAllocation: null,
  };
}

test('computes documented life, spirit, and resistance bonuses without inventing EHP or skill DPS', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build);

  // 28 + (94-1)*12 + 22*2 + 300 flat life. No increased life on these nodes.
  assert.equal(metrics.life, 1488);
  assert.equal(metrics.energyShield, 1890);
  assert.equal(metrics.mana, null);
  assert.equal(metrics.manaFromIntelligenceAndGear, (218 + 10) * 2 + 900);
  assert.equal(metrics.spiritTotal, 190);
  assert.equal(metrics.spiritReserved, 140);
  assert.equal(metrics.spiritAvailable, 50);
  assert.equal(metrics.resistances.fire, 140);
  assert.equal(metrics.resistances.cold, 140);
  assert.equal(metrics.resistances.lightning, 140);
  assert.equal(metrics.effectiveHp, null);
  assert.equal(metrics.primaryDps, null);
  assert.equal(metrics.reportedSkillDps, 142500);
  assert.equal(metrics.mainHandPanelDps, null);
});

test('reports skill DPS as not calculated when no skill carries a figure', () => {
  const build = createBuildFixture();
  build.skills[0].estimatedDps = 0;
  const metrics = computeBuildMetrics(build);
  assert.equal(metrics.primaryDps, null);
  assert.equal(metrics.reportedSkillDps, null);
});

test('refuses life when level is missing and forces life to 1 under Chaos Inoculation', () => {
  const missing = createBuildFixture();
  missing.level = 0;
  assert.equal(computeBuildMetrics(missing).life, null);

  const inoculated = createBuildFixture();
  inoculated.passiveNodes = [
    {
      ...inoculated.passiveNodes[1],
      id: '56349',
      name: 'Chaos Inoculation',
      kind: 'Keystone',
      allocated: true,
      stats: ['Maximum Life is 1', 'Immune to Chaos Damage and Bleeding'],
    },
  ];
  assert.equal(computeBuildMetrics(inoculated).life, 1);
});

test('resolves Chaos Inoculation from the pinned 1.0.1 tree and keeps unknown hashes unresolved', () => {
  const tree = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'game-data/sources/passive-tree-1.0.1.json'), 'utf8'),
  ) as PassiveTreeFile;
  const { nodes, unresolved } = resolvePassiveAllocation(
    {
      hashes: [56349, 999999999],
      specialisations: { set1: [], set2: [], set3: [] },
      questStats: [],
      unresolvedHashes: [],
    },
    tree,
  );
  const ci = nodes.find((node) => node.id === '56349');
  assert.ok(ci);
  assert.equal(ci.name, 'Chaos Inoculation');
  assert.equal(ci.kind, 'Keystone');
  assert.equal(ci.allocated, true);
  assert.ok(ci.stats.some((line) => /maximum life is 1/i.test(line)));
  assert.deepEqual(unresolved, [999999999]);
  assert.equal(nodes.some((node) => node.id === '999999999'), false);
});

test('previewPassiveNodeToggle reports defence flats and refuses DPS or EHP deltas', () => {
  const build = createBuildFixture();

  assert.equal(previewPassiveNodeToggle(build, 'n-start'), null);

  const defPreview = previewPassiveNodeToggle(build, 'n-def');
  assert.ok(defPreview);
  assert.equal(defPreview.action, 'allocate');
  assert.equal(defPreview.ehpDelta, null);
  assert.equal(defPreview.dpsDelta, null);
  assert.equal(defPreview.dpsDeltaPct, null);
  assert.ok(defPreview.esDelta > 0, `Expected positive ES delta, got ${defPreview.esDelta}`);

  const critPreview = previewPassiveNodeToggle(build, 'n-crit');
  assert.ok(critPreview);
  assert.equal(critPreview.action, 'refund');
  assert.equal(critPreview.dpsDeltaPct, null);
});

test('allocation audit does not invent a swap or an anoint', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build);
  const plan = generateTreeOptimizationPlan(build, metrics);

  assert.deepEqual(plan.swaps, []);
  assert.equal(plan.recommendedAnoint, null);
  assert.match(plan.summary, /does not recommend refunds or anoints/);
});

test('rejects Path of Building strings, requires name/class, and never fabricates passives or DPS', () => {
  assert.throws(
    () => parseMasteryBuildJson('eJx1Vktv2zAMvutXGLqX'),
    /Path of Building codes are not imported/,
  );
  assert.throws(
    () => parseMasteryBuildJson('<PathOfBuilding><Build /></PathOfBuilding>'),
    /Path of Building codes are not imported/,
  );
  assert.throws(
    () => parseMasteryBuildJson('{}'),
    /missing required field "name"/,
  );

  const validJson = JSON.stringify({
    name: 'Kaelen_Storm',
    class: 'Monk',
    ascendancy: 'Invoker',
    level: 90,
    skills: [{ name: 'Tempest Flurry', level: 20, supports: ['Martial Tempo', 'Lightning Infusion'] }],
  });
  const imported = parseMasteryBuildJson(validJson);
  assert.equal(imported.characterName, 'Kaelen_Storm');
  assert.equal(imported.className, 'Monk');
  assert.equal(imported.ascendancy, 'Invoker');
  assert.equal(imported.level, 90);
  assert.equal(imported.skills.length, 1);
  assert.equal(imported.skills[0].estimatedDps, 0);
  assert.equal(imported.passiveNodes.length, 0);
  assert.equal(imported.source, 'Path of Mastery JSON');
  assert.equal(imported.league, '');
  assert.equal(computeBuildMetrics(imported).primaryDps, null);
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

test('keeps an imported skill DPS figure as reported, and does not turn it into calculated DPS', () => {
  const build = createBuildFixture();
  build.passiveNodes = [];
  const metrics = computeBuildMetrics(build);
  assert.equal(metrics.primaryDps, null);
  assert.equal(metrics.reportedSkillDps, 142500);
});

test('sanitizes malformed passiveNodes and invalid item slots safely during import', () => {
  const malformed = JSON.stringify({
    name: 'SanitizeTest',
    class: 'Ranger',
    items: [{ slot: 'InvalidSlotName', name: 'Weird Gear', itemLevel: 999 }],
    passiveNodes: [null, 'bad-entry', { name: 'Partial Node', x: 'NaN', connections: 'not-an-array' }],
  });
  const parsed = parseMasteryBuildJson(malformed);
  assert.equal(parsed.items[0].slot, 'MainHand');
  assert.equal(parsed.items[0].itemLevel, 100);
  assert.equal(parsed.passiveNodes.length, 1);
  assert.deepEqual(parsed.passiveNodes[0].connections, []);
  assert.deepEqual(parsed.passiveNodes[0].stats, []);
  assert.equal(parsed.passiveNodes[0].x, 0);

  const metrics = computeBuildMetrics(parsed);
  assert.equal(metrics.life, null);
  assert.equal(metrics.effectiveHp, null);
  assert.equal(metrics.primaryDps, null);
});

test('generates grounded built-in chat advice without inventing EHP, DPS, or a respec', () => {
  const build = createBuildFixture();
  const metrics = computeBuildMetrics(build);
  const survReply = generateBuiltInChatAdvice(build, metrics, 'How can I survive pinnacle bosses better?');
  assert.ok(survReply.includes('FixtureCaster'));
  assert.ok(survReply.includes('1,488') || survReply.includes('1488'));
  assert.ok(survReply.includes('Effective HP is not calculated.'));

  const spiritReply = generateBuiltInChatAdvice(build, metrics, 'Audit my Spirit reservation and Support Gem links.');
  assert.ok(spiritReply.includes('140 reserved / 190 total'));

  const respecReply = generateBuiltInChatAdvice(build, metrics, 'Which passive nodes should I respec for my playstyle?');
  assert.ok(respecReply.includes('does not recommend refunds or anoints'));
  assert.equal(respecReply.includes('Overcharge Precision'), false);
});

test('sanitizes string/NaN item stats, null items/skills, and invalid playstyle', () => {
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

  const parsed = parseMasteryBuildJson(hostile);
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
  assert.equal(metrics.life, null);
  assert.equal(metrics.effectiveHp, null);
  const plan = generateTreeOptimizationPlan(parsed, metrics);
  assert.equal(plan.recommendedAnoint, null);
  assert.deepEqual(plan.swaps, []);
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
