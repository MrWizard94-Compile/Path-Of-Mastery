import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateItemUpgrade, parsePoe2ClipboardItem } from './itemParser';
import { computeBuildMetrics } from './buildEngine';
import { SEED_BUILDS } from '../data/seedBuilds';
import { SAMPLE_CLIPBOARD_ITEMS } from '../data/poe2Compendium';

test('parses a Path of Exile 2 rare wand from Ctrl+C clipboard text', () => {
  const wandText = SAMPLE_CLIPBOARD_ITEMS[0].rawText;
  const parsed = parsePoe2ClipboardItem(wandText);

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
  const maceText = SAMPLE_CLIPBOARD_ITEMS[2].rawText;
  const parsed = parsePoe2ClipboardItem(maceText);

  assert.equal(parsed.slot, 'MainHand');
  assert.equal(parsed.name, 'Cataclysm Maul');
  // Avg phys = (468 + 742) / 2 = 605 * 1.15 = 695.75 -> 696
  assert.equal(parsed.stats.physicalDps, 696);
  assert.equal(parsed.stats.gemLevels, 6);
});

test('rejects empty or invalid clipboard text', () => {
  assert.throws(() => parsePoe2ClipboardItem('   '), /Paste a valid Path of Exile 2 item/);
});

test('evaluates +5 Lightning wand as a clear Upgrade for Stormweaver', () => {
  const stormweaver = SEED_BUILDS[0];
  const metrics = computeBuildMetrics(stormweaver);
  const candidate = parsePoe2ClipboardItem(SAMPLE_CLIPBOARD_ITEMS[0].rawText);

  const result = evaluateItemUpgrade(stormweaver, metrics, candidate, 'MainHand');
  assert.equal(result.verdict, 'Upgrade');
  assert.ok(result.delta.estimatedDpsPct > 15, `Expected >15% DPS gain, got ${result.delta.estimatedDpsPct}`);
  assert.ok(result.delta.mana > 0);
  assert.ok(result.highlights.length >= 1);
});
