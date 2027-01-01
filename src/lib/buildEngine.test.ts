import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBuildMetrics,
  generateBuiltInChatAdvice,
  generateTreeOptimizationPlan,
} from './buildEngine';
import { parseBuildPlannerJson } from './poe2Schema';
import { SEED_BUILDS } from '../data/seedBuilds';

test('computes accurate Spirit reservation, resistances, and EHP for Stormweaver', () => {
  const stormweaver = SEED_BUILDS[0];
  const metrics = computeBuildMetrics(stormweaver);

  // Base 100 + Body 48 + Amulet 42 = 190 Spirit total
  assert.equal(metrics.spiritTotal, 190);
  // Archmage 100 + Clarity (+10 Spirit) + Grim Feast 30 = 140 reserved
  assert.equal(metrics.spiritReserved, 140);
  assert.equal(metrics.spiritAvailable, 50);

  // Elemental resists capped (75+) after -60 Cruel penalty
  assert.ok(metrics.resistances.fire >= 75);
  assert.ok(metrics.resistances.cold >= 75);
  assert.ok(metrics.resistances.lightning >= 75);
  assert.ok(metrics.effectiveHp > 10000);
});

test('detects Controlled Destruction + Crit passive conflict and recommends swap', () => {
  const stormweaver = SEED_BUILDS[0];
  const metrics = computeBuildMetrics(stormweaver);
  const plan = generateTreeOptimizationPlan(stormweaver, metrics);

  assert.ok(plan.swaps.length >= 1);
  assert.equal(plan.swaps[0].refundNodeName, 'Overcharge Precision');
  assert.equal(plan.swaps[0].priority, 'High');
  assert.ok(plan.recommendedAnoint.notable.length > 0);
});

test('rejects Path of Building (PoB) strings and accepts native PoE 2 BuildPlanner JSON', () => {
  assert.throws(
    () => parseBuildPlannerJson('eJx1Vktv2zAMvutXGLqX'),
    /Path of Building \(PoB\) codes are not used here/,
  );
  assert.throws(
    () => parseBuildPlannerJson('<PathOfBuilding><Build /></PathOfBuilding>'),
    /Path of Building \(PoB\) codes are not used here/,
  );

  const validJson = JSON.stringify({
    name: 'Kaelen_Storm',
    class: 'Monk',
    ascendancy: 'Invoker',
    level: 90,
    league: 'Dawn of the Hunt',
    skills: [{ name: 'Tempest Flurry', level: 20, supports: ['Martial Tempo', 'Lightning Infusion'] }],
  });
  const imported = parseBuildPlannerJson(validJson);
  assert.equal(imported.characterName, 'Kaelen_Storm');
  assert.equal(imported.className, 'Monk');
  assert.equal(imported.ascendancy, 'Invoker');
  assert.equal(imported.level, 90);
  assert.equal(imported.skills.length, 1);
});

test('generates grounded built-in chat advice referencing character stats', () => {
  const warrior = SEED_BUILDS[1];
  const metrics = computeBuildMetrics(warrior);
  const reply = generateBuiltInChatAdvice(warrior, metrics, 'How can I survive pinnacle bosses better?');

  assert.ok(reply.includes('Krag_Earthbreaker'));
  assert.ok(reply.includes('EHP'));
});
