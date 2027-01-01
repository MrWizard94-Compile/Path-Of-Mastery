import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  buildPassiveTreeGraph,
  computeBuildMetrics,
  previewPassiveNodeToggle,
} from './buildEngine';
import {
  buildSpatialGrid,
  computeStaticLayerSpec,
  findHitNodeInSpatialGrid,
  getZoomLodTier,
} from './passiveSpatialIndex';
import { emptyStats } from './stats';
import { createBloodMageShowcaseBuild } from './showcaseBuilds';
import type { OfficialPassiveTreeBundle, PassiveNode, Poe2Build } from '../types/poe2';

function createLargeTreeBuild(nodeCount = 1600): Poe2Build {
  const nodes: PassiveNode[] = [];
  const rings = 20;
  const perRing = Math.ceil(nodeCount / rings);

  for (let i = 0; i < nodeCount; i++) {
    const ring = Math.floor(i / perRing);
    const idxInRing = i % perRing;
    const angle = (idxInRing / perRing) * Math.PI * 2;
    const radius = 80 + ring * 70;
    const x = Math.round(Math.cos(angle) * radius);
    const y = Math.round(Math.sin(angle) * radius);

    const kind: PassiveNode['kind'] =
      i === 0
        ? 'Start'
        : i % 160 === 0
          ? 'Keystone'
          : i % 40 === 0
            ? 'Jewel'
            : i % 12 === 0
              ? 'Notable'
              : 'Small';

    const connections: string[] = [];
    if (i > 0) {
      const parent = i < perRing ? 0 : i - perRing;
      connections.push(`n-${parent}`);
      nodes[parent].connections.push(`n-${i}`);
    }
    if (idxInRing > 0) {
      const prev = i - 1;
      connections.push(`n-${prev}`);
      nodes[prev].connections.push(`n-${i}`);
    }

    nodes.push({
      id: `n-${i}`,
      name: kind === 'Keystone' ? `Keystone ${i}` : kind === 'Notable' ? `Notable ${i}` : `Node ${i}`,
      kind,
      x,
      y,
      allocated: i < 120,
      weaponSet: 'Shared',
      category: i % 2 === 0 ? 'Defense' : 'Offense',
      stats:
        kind === 'Notable'
          ? ['+25 to maximum Life', '12% increased Maximum Energy Shield']
          : ['+10 to Strength'],
      connections,
      pointCost: 1,
    });
  }

  return {
    id: 'stress-1600',
    characterName: 'StressHero1600',
    accountName: '',
    league: 'Standard',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 95,
    source: 'BuildPlanner JSON',
    lastSyncedAt: '2027-01-01T00:00:00Z',
    emblemUrl: '',
    baseAttributes: { strength: 40, dexterity: 40, intelligence: 200 },
    baseSpirit: 100,
    anointName: 'Frazzled',
    playstyle: {
      archetype: 'One-Button Mapper',
      contentFocus: 'Waystone T15+ Mapping',
      budgetTier: 'Endgame (20+ Div)',
      bossingWeight: 50,
      defenseWeight: 50,
      comboTolerance: 50,
      notes: '',
    },
    items: [
      {
        id: 'chest',
        slot: 'BodyArmour',
        name: 'Stress Chest',
        baseType: 'Vile Robe',
        rarity: 'Rare',
        itemLevel: 82,
        implicits: [],
        explicits: [],
        stats: emptyStats({ energyShield: 850, life: 120, fireRes: 120, coldRes: 120, lightningRes: 120 }),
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
        manaCost: 55,
        estimatedDps: 180000,
        tags: ['Spell', 'Lightning'],
        supports: [],
      },
    ],
    passiveNodes: nodes,
  };
}

test('Guardrail #1: Canvas static layer spec is strictly capped at <= 4096x4096 and 3-tier LOD behaves accurately', () => {
  const hugeSpec = computeStaticLayerSpec(-4000, 4000, -4000, 4000, 2);
  assert.ok(hugeSpec.width <= 4096, `Static layer width ${hugeSpec.width} exceeded 4096`);
  assert.ok(hugeSpec.height <= 4096, `Static layer height ${hugeSpec.height} exceeded 4096`);
  assert.ok(hugeSpec.scale > 0 && hugeSpec.scale <= 2);

  assert.equal(getZoomLodTier(0.55), 1);
  assert.equal(getZoomLodTier(1.0), 2);
  assert.equal(getZoomLodTier(1.6), 3);
});

test('CI Perf Gate: 1,600-node spatial grid lookup averages strictly < 0.2ms', () => {
  const build = createLargeTreeBuild(1600);
  const grid = buildSpatialGrid(build.passiveNodes);

  // Warmup
  for (let i = 0; i < 100; i++) {
    const n = build.passiveNodes[i];
    findHitNodeInSpatialGrid(grid, n.x, n.y, 1);
  }

  const queries = 1000;
  const start = performance.now();
  let hits = 0;
  for (let i = 0; i < queries; i++) {
    const target = build.passiveNodes[(i * 7) % build.passiveNodes.length];
    const hit = findHitNodeInSpatialGrid(grid, target.x + 1, target.y - 1, 1);
    if (hit) hits++;
  }
  const avgMs = (performance.now() - start) / queries;
  assert.equal(hits, queries);
  assert.ok(avgMs < 0.2, `Spatial lookup averaged ${avgMs.toFixed(4)}ms (gate: < 0.2ms)`);
});

test('CI Perf Gate: 1,600-node hydrated BFS hover preview averages strictly < 10ms', () => {
  const build = createLargeTreeBuild(1600);
  const graph = buildPassiveTreeGraph(build.passiveNodes);
  const baseMetrics = computeBuildMetrics(build, { mode: 'strict' });

  // Warmup
  for (let i = 150; i < 165; i++) {
    previewPassiveNodeToggle(build, `n-${i}`, { mode: 'strict' }, graph, baseMetrics);
  }

  const samples = 50;
  const start = performance.now();
  for (let i = 0; i < samples; i++) {
    const id = `n-${200 + i * 20}`;
    const res = previewPassiveNodeToggle(build, id, { mode: 'strict' }, graph, baseMetrics);
    assert.ok(res && res.pathNodeIds.length >= 1);
  }
  const avgMs = (performance.now() - start) / samples;
  assert.ok(avgMs < 10, `Worker BFS hover preview averaged ${avgMs.toFixed(2)}ms (gate: < 10ms)`);
});

test('Guardrail #6: Heap soak test with warmup & bounded-slope check shows no unbounded memory leak', () => {
  const build = createLargeTreeBuild(1600);
  const graph = buildPassiveTreeGraph(build.passiveNodes);
  const baseMetrics = computeBuildMetrics(build, { mode: 'strict' });

  // Warmup phase to stabilize JIT & V8 nursery allocations
  for (let i = 0; i < 150; i++) {
    previewPassiveNodeToggle(build, `n-${180 + (i % 400)}`, { mode: 'strict' }, graph, baseMetrics);
  }

  const checkpoints: number[] = [];
  const rounds = 6;
  const perRound = 80;
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < perRound; i++) {
      previewPassiveNodeToggle(build, `n-${200 + ((r * perRound + i) % 800)}`, { mode: 'strict' }, graph, baseMetrics);
    }
    checkpoints.push(process.memoryUsage().heapUsed);
  }

  // Compare average of first half vs second half to avoid single-sample GC noise
  const firstHalfAvg = (checkpoints[0] + checkpoints[1] + checkpoints[2]) / 3;
  const secondHalfAvg = (checkpoints[3] + checkpoints[4] + checkpoints[5]) / 3;
  const growthMb = (secondHalfAvg - firstHalfAvg) / (1024 * 1024);

  assert.ok(
    growthMb < 35,
    `Bounded-slope heap soak failed: second-half mean grew by ${growthMb.toFixed(2)} MB (limit: < 35 MB)`,
  );
});

test('WPAI Constitution Gate: Zero Google dependencies or external Google font URLs in source, config, and dist', () => {
  const root = process.cwd();
  const forbiddenPatterns = [
    /fonts\.googleapis\.com/i,
    /fonts\.gstatic\.com/i,
    /@google\//i,
    /googleapis\.com/i,
    /firebase/i,
  ];

  const filesToScan = [
    path.join(root, 'index.html'),
    path.join(root, 'package.json'),
  ];

  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        walk(full);
      } else if (/\.(ts|tsx|js|css|html)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
        filesToScan.push(full);
      }
    }
  };

  walk(path.join(root, 'src'));
  walk(path.join(root, 'server'));
  walk(path.join(root, 'dist'));

  for (const file of filesToScan) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pat of forbiddenPatterns) {
      assert.equal(
        pat.test(content),
        false,
        `Forbidden Google reference matching ${pat} found in ${path.relative(root, file)}`,
      );
    }
  }
});

test('Official 5,629-node PoE 2 1.0.1 tree sustains < 0.2ms spatial hit-test, <= 4096px static layer, and < 10ms BFS hover preview', () => {
  const treePath = path.join(process.cwd(), 'public', 'game-data', 'poe2-passive-tree.json');
  const bundle = JSON.parse(fs.readFileSync(treePath, 'utf8')) as OfficialPassiveTreeBundle;
  const showcase = createBloodMageShowcaseBuild(bundle);

  const grid = buildSpatialGrid(showcase.passiveNodes);
  const spec = computeStaticLayerSpec(
    bundle.bounds.minX,
    bundle.bounds.maxX,
    bundle.bounds.minY,
    bundle.bounds.maxY,
    2,
  );
  assert.ok(spec.width <= 4096 && spec.height <= 4096, `Static layer exceeded 4096px: ${spec.width}x${spec.height}`);

  const sampleTargets = showcase.passiveNodes.filter((n) => n.kind === 'Notable').slice(0, 200);
  const t0 = performance.now();
  for (const target of sampleTargets) {
    const hit = findHitNodeInSpatialGrid(grid, target.x, target.y, 1.0);
    assert.ok(hit, `Expected hit for real 1.0.1 notable ${target.id}`);
  }
  const hitAvgMs = (performance.now() - t0) / sampleTargets.length;
  assert.ok(hitAvgMs < 0.2, `5,629-node hit-test too slow: ${hitAvgMs.toFixed(4)}ms`);

  const graph = buildPassiveTreeGraph(showcase.passiveNodes);
  const baseMetrics = computeBuildMetrics(showcase, { mode: 'strict', campaignStage: 'maps' });
  const unallocated = showcase.passiveNodes.filter((n) => !n.allocated && !n.ascendancyName).slice(0, 30);

  const t1 = performance.now();
  for (const node of unallocated) {
    const preview = previewPassiveNodeToggle(showcase, node.id, { mode: 'strict', campaignStage: 'maps' }, graph, baseMetrics);
    assert.ok(preview);
  }
  const previewAvgMs = (performance.now() - t1) / unallocated.length;
  assert.ok(previewAvgMs < 10, `5,629-node hydrated BFS preview too slow: ${previewAvgMs.toFixed(3)}ms`);
});

