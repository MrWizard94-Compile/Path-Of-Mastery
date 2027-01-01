import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { evaluateItemUpgrade, parsePoe2ClipboardItem } from './itemParser';
import { computeBuildMetrics } from './buildEngine';
import { emptyStats } from './stats';
import type { Poe2Build } from '../types/poe2';

const WAND_CLIPBOARD_FIXTURE = `Item Class: Wands
Rarity: Rare
Stormcall Spire
Siphoning Wand
--------
Item Level: 82
--------
Grants Skill: Level 19 Power Siphon (implicit)
--------
+5 to Level of all Lightning Spell Skills
118% increased Spell Damage
+158 to maximum Mana
26% increased Cast Speed
+31 to Intelligence
Gain 14% of Damage as Extra Lightning Damage`;

const ARMOUR_WITH_LOCAL_MODS_CRLF =
  'Item Class: Body Armours\r\n' +
  'Rarity: Rare\r\n' +
  'Fortress Shell\r\n' +
  'Expert Vaal Cuirass\r\n' +
  '--------\r\n' +
  'Quality: +20% (augmented)\r\n' +
  'Armour: 1840 (augmented)\r\n' +
  '--------\r\n' +
  'Requirements:\r\n' +
  'Level: 78\r\n' +
  'Str: 168\r\n' +
  '--------\r\n' +
  'Sockets: S S\r\n' +
  '--------\r\n' +
  'Item Level: 82\r\n' +
  '--------\r\n' +
  '{ Prefix Modifier "Titan\'s" (Tier: 1) }\r\n' +
  '120% increased Armour\r\n' +
  '+85 to Armour\r\n' +
  '+128 to maximum Life\r\n' +
  '+34% to Fire Resistance\r\n' +
  'Runeforged: Iron Rune (+20% Armour)\r\n' +
  'Corrupted\r\n';

const SCEPTRE_WITH_AUGMENTED_SPIRIT = `Item Class: Sceptres
Rarity: Rare
Sovereign Rod
Rattling Sceptre
--------
Spirit: 142 (augmented)
--------
Item Level: 81
--------
+42 to Spirit
42% increased Spirit
+18% to Fire and Cold Resistances
+14% to Lightning and Chaos Resistances
+22 to Strength and Intelligence
Allies in your Presence deal 25% increased Damage`;

function createCasterFixture(): Poe2Build {
  return {
    id: 'test-caster',
    characterName: 'TestCaster',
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
        id: 'w1',
        slot: 'MainHand',
        name: 'Current Wand',
        baseType: 'Attuned Wand',
        rarity: 'Rare',
        itemLevel: 80,
        implicits: [],
        explicits: [
          '+4 to Level of all Lightning Spell Skills',
          '86% increased Spell Damage',
          '+112 to maximum Mana',
        ],
        stats: emptyStats({
          gemLevels: 4,
          spellDamagePct: 86,
          mana: 112,
          castOrAttackSpeedPct: 19,
          intelligence: 22,
        }),
      },
      {
        id: 'b1',
        slot: 'BodyArmour',
        name: 'Current Robe',
        baseType: 'Vile Robe',
        rarity: 'Rare',
        itemLevel: 82,
        implicits: [],
        explicits: ['+690 to maximum Energy Shield', '+140% to all Elemental Resistances'],
        stats: emptyStats({
          energyShield: 690,
          fireRes: 140,
          coldRes: 140,
          lightningRes: 140,
          spirit: 90,
        }),
      },
    ],
    skills: [
      {
        id: 's1',
        gemName: 'Spark',
        gemLevel: 20,
        quality: 20,
        category: 'Active',
        weaponSet: 'Set I',
        spiritCost: 0,
        manaCost: 68,
        estimatedDps: 142500,
        tags: ['Spell', 'Lightning'],
        supports: [{ name: 'Controlled Destruction', tag: 'Spell', manaMultiplier: 120, effectSummary: '' }],
      },
      {
        id: 's2',
        gemName: 'Archmage',
        gemLevel: 19,
        quality: 20,
        category: 'Spirit',
        weaponSet: 'Both',
        spiritCost: 100,
        manaCost: 0,
        estimatedDps: 0,
        tags: ['Spirit'],
        supports: [],
      },
    ],
    passiveNodes: [],
  };
}

test('prevents local-vs-global double-counting on Body Armour CRLF + Alt-tiers + Runeforged + Corrupted', () => {
  const parsed = parsePoe2ClipboardItem(ARMOUR_WITH_LOCAL_MODS_CRLF);
  assert.equal(parsed.slot, 'BodyArmour');
  assert.equal(parsed.name, 'Fortress Shell');
  assert.equal(parsed.requirements?.level, 78);
  assert.equal(parsed.requirements?.strength, 168);
  // Header Armour: 1840 MUST NOT be double-counted with +85 to Armour or 120% increased Armour!
  assert.equal(parsed.stats.armour, 1840);
  assert.equal(parsed.stats.increasedArmourPct, 0);
  assert.equal(parsed.stats.life, 128);
  assert.equal(parsed.stats.fireRes, 34);
  assert.ok(parsed.consumedLocalMods?.includes('120% increased Armour'));
  assert.ok(parsed.consumedLocalMods?.includes('+85 to Armour'));
  assert.ok(parsed.runes && parsed.runes.length >= 1);
  // Alt-tier metadata line "{ Prefix Modifier ... }" and "Corrupted" must NOT pollute unmodeledMods
  assert.equal(parsed.unmodeledMods?.some((m) => m.includes('Prefix Modifier') || m === 'Corrupted'), false);
});

test('prevents local Sceptre Spirit double-counting when augmented Spirit header is present and flags unmodeled Presence mods', () => {
  const parsed = parsePoe2ClipboardItem(SCEPTRE_WITH_AUGMENTED_SPIRIT);
  assert.equal(parsed.slot, 'MainHand');
  // Spirit header is 142 (augmented) — local +42 Spirit & 42% increased Spirit must NOT be added again!
  assert.equal(parsed.stats.spirit, 142);
  assert.ok(parsed.consumedLocalMods?.includes('+42 to Spirit'));
  assert.ok(parsed.consumedLocalMods?.includes('42% increased Spirit'));
  assert.equal(parsed.stats.fireRes, 18);
  assert.equal(parsed.stats.coldRes, 18);
  assert.equal(parsed.stats.lightningRes, 14);
  assert.equal(parsed.stats.chaosRes, 14);
  assert.equal(parsed.stats.strength, 22);
  assert.equal(parsed.stats.intelligence, 22);
  // Unmodeled ally Presence mod must be transparently surfaced
  assert.ok(parsed.unmodeledMods?.some((m) => m.includes('Allies in your Presence')));
});

test('evaluates candidate in Strict Verified mode without fabricated DPS/EHP vs Projected Estimates mode', () => {
  const caster = createCasterFixture();
  const candidate = parsePoe2ClipboardItem(WAND_CLIPBOARD_FIXTURE);

  const strictMetrics = computeBuildMetrics(caster, { mode: 'strict' });
  const strictEval = evaluateItemUpgrade(caster, strictMetrics, candidate, 'MainHand', { mode: 'strict' });
  assert.equal(strictEval.calculationMode, 'strict');
  assert.equal(strictEval.verdict, 'Strict Comparison');
  assert.equal(strictEval.delta.estimatedDpsPct, null);
  assert.equal(strictEval.delta.ehpDelta, null);
  assert.equal(strictEval.delta.playstyleScoreDelta, null);
  assert.ok(strictEval.delta.mana > 0);

  const projMetrics = computeBuildMetrics(caster, { mode: 'projected' });
  const projEval = evaluateItemUpgrade(caster, projMetrics, candidate, 'MainHand', { mode: 'projected' });
  assert.equal(projEval.calculationMode, 'projected');
  assert.equal(projEval.verdict, 'Upgrade');
  assert.ok(projEval.delta.estimatedDpsPct !== null && projEval.delta.estimatedDpsPct > 15);
  assert.ok(projEval.delta.ehpDelta !== null);
});

test('ReDoS & pathological PoE 2 clipboard fuzzing completes strictly under 25ms per parse', () => {
  const adversarialPayloads = [
    `Item Class: Rings\nRarity: Rare\nAdversarial\nRuby Ring\n--------\n${'+9'.repeat(2000)}% increased ${'Spell '.repeat(400)}Damage`,
    `Item Class: Body Armours\r\nRarity: Unique\r\nChaos Plate\r\nExpert Vaal Cuirass\r\n--------\r\n${'Armour: '.repeat(500)}99999 (augmented)\r\n--------\r\n${'+10% to Fire and Cold and Lightning '.repeat(300)}Resistances`,
    `Item Class: Wands\nRarity: Rare\nNull\nWand\n--------\n${Array.from({ length: 120 }, (_, i) => `{ Prefix Tier ${i} }\nGain ${i}% of Damage as Extra Lightning Damage`).join('\n')}`,
  ];

  for (const payload of adversarialPayloads) {
    const start = performance.now();
    const parsed = parsePoe2ClipboardItem(payload);
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 25, `ReDoS timing guard failed: took ${elapsed.toFixed(2)}ms (limit 25ms)`);
    assert.ok(parsed.name.length > 0);
  }
});

test('rejects empty or invalid clipboard text', () => {
  assert.throws(() => parsePoe2ClipboardItem('   '), /Paste a valid Path of Exile 2 item/);
});
