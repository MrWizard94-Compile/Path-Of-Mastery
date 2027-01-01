import test from 'node:test';
import assert from 'node:assert/strict';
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

const MACE_CLIPBOARD_FIXTURE = `Item Class: Two Hand Maces
Rarity: Rare
Cataclysm Maul
Cultist Greathammer
--------
Quality: +20% (augmented)
Physical Damage: 468-742 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.15
--------
Sockets: S S
--------
Item Level: 82
--------
Strikes deal Splash damage (implicit)
--------
172% increased Physical Damage
Adds 42 to 76 Physical Damage
+6 to Level of all Melee Skills
+38 to Strength
14% increased Attack Speed
+29% to Fire Resistance`;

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
        explicits: ['+4 to Level of all Lightning Spell Skills', '86% increased Spell Damage', '+112 to maximum Mana'],
        stats: emptyStats({ gemLevels: 4, spellDamagePct: 86, mana: 112, castOrAttackSpeedPct: 19, intelligence: 22 }),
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
        stats: emptyStats({ energyShield: 690, fireRes: 140, coldRes: 140, lightningRes: 140, spirit: 90 }),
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

test('parses a Path of Exile 2 rare wand from Ctrl+C clipboard text', () => {
  const parsed = parsePoe2ClipboardItem(WAND_CLIPBOARD_FIXTURE);

  assert.equal(parsed.slot, 'MainHand');
  assert.equal(parsed.rarity, 'Rare');
  assert.equal(parsed.name, 'Stormcall Spire');
  assert.equal(parsed.baseType, 'Siphoning Wand');
  assert.equal(parsed.itemLevel, 82);
  assert.equal(parsed.stats.gemLevels, 5);
  assert.equal(parsed.stats.spellDamagePct, 118);
  assert.equal(parsed.stats.mana, 158);
  assert.equal(parsed.stats.castOrAttackSpeedPct, 26);
  assert.equal(parsed.stats.intelligence, 31);
});

test('parses a two-hand mace weapon physical DPS accurately', () => {
  const parsed = parsePoe2ClipboardItem(MACE_CLIPBOARD_FIXTURE);

  assert.equal(parsed.slot, 'MainHand');
  assert.equal(parsed.name, 'Cataclysm Maul');
  // Avg phys = (468 + 742) / 2 = 605 * 1.15 = 695.75 -> 696
  assert.equal(parsed.stats.physicalDps, 696);
  assert.equal(parsed.stats.gemLevels, 6);
});

test('does not fabricate itemLevel when omitted from clipboard snippet', () => {
  const minimal = `Item Class: Rings
Rarity: Rare
Iron Loop
Ruby Ring
--------
+30% to Fire Resistance`;
  const parsed = parsePoe2ClipboardItem(minimal);
  assert.equal(parsed.itemLevel, 0);
  assert.equal(parsed.stats.fireRes, 30);
});

test('rejects empty or invalid clipboard text', () => {
  assert.throws(() => parsePoe2ClipboardItem('   '), /Paste a valid Path of Exile 2 item/);
});

test('evaluates +5 Lightning wand as a clear Upgrade for caster fixture', () => {
  const caster = createCasterFixture();
  const metrics = computeBuildMetrics(caster);
  const candidate = parsePoe2ClipboardItem(WAND_CLIPBOARD_FIXTURE);

  const result = evaluateItemUpgrade(caster, metrics, candidate, 'MainHand');
  assert.equal(result.verdict, 'Upgrade');
  assert.ok(result.delta.estimatedDpsPct > 15, `Expected >15% DPS gain, got ${result.delta.estimatedDpsPct}`);
  assert.ok(result.delta.mana > 0);
  assert.ok(result.highlights.length >= 1);
});
