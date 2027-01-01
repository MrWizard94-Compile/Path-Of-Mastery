import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extractStatsFromModLines } from '../src/lib/itemParser.ts';
import type {
  CompactPassiveTreeNode,
  CompendiumClass,
  CompendiumGem,
  CompendiumMechanic,
  OfficialPassiveTreeBundle,
  PassiveNode,
} from '../src/types/poe2.ts';

interface RawGameDataSource {
  schemaVersion: string;
  bundleVersion: string;
  patchVersion: string;
  leagueName: string;
  sourceNote: string;
  modCoverageChecks: string[];
  gems: CompendiumGem[];
  mechanics: CompendiumMechanic[];
  classes: CompendiumClass[];
}

interface RawGggTreeConnection {
  to: string | number;
  orbit?: number;
  orbitX?: number;
  orbitY?: number;
}

interface RawGggTreeNode {
  id?: string;
  skill?: number;
  name?: string;
  icon?: string;
  stats?: string[];
  recipe?: string[];
  isKeystone?: boolean;
  isNotable?: boolean;
  isJewelSocket?: boolean;
  isAscendancyStart?: boolean;
  isOnlyImage?: boolean;
  ascendancyId?: string;
  classStartIndex?: number[] | number;
  group?: number;
  orbit?: number;
  orbitIndex?: number;
  x?: number;
  y?: number;
  out?: string[];
  in?: string[];
  connections?: RawGggTreeConnection[];
}

interface RawGggTreeGroup {
  x: number;
  y: number;
  orbits?: number[];
  nodes?: string[];
}

interface RawGggTreeClass {
  name: string;
  ascendancies?: (string | { name?: string; id?: string } | null)[];
}

interface RawGggSkillTreeExport {
  tree?: string;
  classes: RawGggTreeClass[];
  groups: Record<string, RawGggTreeGroup>;
  nodes: Record<string, RawGggTreeNode>;
  min_x: number;
  max_x: number;
  min_y: number;
  max_y: number;
}

export interface VersionedGameDataBundle {
  schemaVersion: string;
  bundleVersion: string;
  patchVersion: string;
  leagueName: string;
  sourceNote: string;
  checksum: string;
  generatedAt: string;
  modParserCheck: {
    checked: number;
    unrecognized: string[];
  };
  passiveTreeMeta: {
    sourceRepo: string;
    patchVersion: string;
    commitSha: string;
    shortSha: string;
    bundlePath: string;
    checksum: string;
    nodeCount: number;
    keystoneCount: number;
    notableCount: number;
    jewelCount: number;
    ascendancyCount: number;
    recipeCount: number;
    curvedArcCount: number;
  };
  gems: CompendiumGem[];
  mechanics: CompendiumMechanic[];
  classes: CompendiumClass[];
}

export const GGG_TREE_SOURCE_REPO = 'grindinggear/poe2-skilltree-export';
export const GGG_TREE_PATCH_VERSION = '1.0.1';
export const GGG_TREE_COMMIT_SHA = '1a72b08b75823aae3110523a81f164a99511e7e7';
export const GGG_TREE_SHORT_SHA = GGG_TREE_COMMIT_SHA.slice(0, 10);
export const GGG_TREE_RAW_URL = `https://raw.githubusercontent.com/${GGG_TREE_SOURCE_REPO}/${GGG_TREE_COMMIT_SHA}/data.json`;
export const TREE_COORD_SCALE = 5.5;

const ROOT = process.cwd();
const SOURCE_PATH = path.resolve(ROOT, 'game-data/sources/poe2-source.json');
const RAW_TREE_CACHE_PATH = path.resolve(ROOT, 'game-data/sources/poe2-skilltree-1.0.1.json');
const OUTPUT_BUNDLE_PATH = path.resolve(ROOT, 'public/game-data/poe2-bundle.json');
const OUTPUT_TREE_PATH = path.resolve(ROOT, 'public/game-data/poe2-passive-tree.json');

/** Normalizes PoE 2 stat markup (`[EnergyShield|Energy Shield]`, `[Chaos]`, `<underline>{Life Remnants}`) */
function cleanPoe2Markup(raw: string): string {
  return raw
    .replace(/\[[^\]|]+\|([^\]]+)\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/<[^>]+>\{([^}]+)\}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanStatLines(stats: string[] | undefined): string[] {
  if (!Array.isArray(stats)) return [];
  const out: string[] = [];
  for (const line of stats) {
    if (typeof line !== 'string') continue;
    for (const part of line.split(/\r?\n/)) {
      const cleaned = cleanPoe2Markup(part);
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

/** Converts `ConcentratedLiquidIsolation` -> `Concentrated Liquid Isolation` */
function formatLiquidEmotionToken(token: string): string {
  return token
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferNodeCategory(name: string, stats: string[]): PassiveNode['category'] {
  const combined = `${name} ${stats.join(' ')}`.toLowerCase();
  if (/\bspirit\b/.test(combined)) return 'Spirit';
  if (/\bcrit(ical)?\b/.test(combined)) return 'Crit';
  if (/\b(chaos|wither|poison|bleed|ignite|ailment|curse|decay|duration)\b/.test(combined)) {
    return 'Ailment';
  }
  if (/\b(life|energy shield|armour|evasion|resistance|block|ward|recoup|stun threshold|defences)\b/.test(combined)) {
    return 'Defense';
  }
  if (/\b(damage|spell|attack|cast speed|attack speed|projectile|melee|minion|area of effect|elemental|physical)\b/.test(combined)) {
    return 'Offense';
  }
  return 'Utility';
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function canonicalEdgeKey(a: string, b: string): string {
  return a < b ? `${a}--${b}` : `${b}--${a}`;
}

/**
 * Computes exact shorter-sweep circular arc parameters `[cx, cy, r, startAngle, endAngle, ccw]`
 * from two endpoints `(ax, ay)`, `(bx, by)` and circle center `(cx, cy)`.
 */
function buildArcTuple(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): [number, number, number, number, number, 0 | 1] | null {
  const r1 = Math.hypot(ax - cx, ay - cy);
  const r2 = Math.hypot(bx - cx, by - cy);
  if (!Number.isFinite(r1) || !Number.isFinite(r2) || r1 < 1) return null;
  if (Math.abs(r1 - r2) > 4) return null;

  const r = (r1 + r2) / 2;
  const startAngle = Math.atan2(ay - cy, ax - cx);
  const endAngle = Math.atan2(by - cy, bx - cx);

  let diff = endAngle - startAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff <= -Math.PI) diff += Math.PI * 2;

  // Skip degenerate tiny or full-circle arcs
  if (Math.abs(diff) < 0.002) return null;

  const ccw: 0 | 1 = diff < 0 ? 1 : 0;
  return [round1(cx), round1(cy), round1(r), round4(startAngle), round4(endAngle), ccw];
}

function resolveAscendancyDisplayName(
  ascendancyId: string,
  startNodeName: string | undefined,
  classes: RawGggTreeClass[],
): string {
  // Match `Witch2` -> class `Witch`, slot 2 (1-indexed)
  const m = ascendancyId.match(/^([A-Za-z]+)(\d+)$/);
  if (m) {
    const className = m[1];
    const slotIdx = Number(m[2]) - 1;
    const cls = classes.find((c) => c.name.toLowerCase() === className.toLowerCase());
    const rawEntry = cls?.ascendancies?.[slotIdx];
    const fromClass =
      typeof rawEntry === 'string'
        ? rawEntry
        : rawEntry && typeof rawEntry === 'object' && typeof rawEntry.name === 'string'
          ? rawEntry.name
          : '';
    if (fromClass.trim()) {
      return fromClass.trim();
    }
  }
  if (startNodeName && startNodeName.trim()) {
    return cleanPoe2Markup(startNodeName);
  }
  return ascendancyId;
}

export function normalizeOfficialSkillTree(raw: RawGggSkillTreeExport): OfficialPassiveTreeBundle {
  const classes = Array.isArray(raw.classes) ? raw.classes : [];
  const groups = raw.groups || {};
  const rawNodes = raw.nodes || {};

  // Build ascendancyId -> canonical display name map
  const ascendancyNameById = new Map<string, string>();
  const ascendancyStarts: Record<string, string> = {};
  for (const [nodeId, rn] of Object.entries(rawNodes)) {
    if (rn.isAscendancyStart && rn.ascendancyId) {
      const displayName = resolveAscendancyDisplayName(rn.ascendancyId, rn.name, classes);
      ascendancyNameById.set(rn.ascendancyId, displayName);
      ascendancyStarts[displayName] = nodeId;
    }
  }

  // Build class name -> starting node ID map
  const classStarts: Record<string, string> = {};
  for (const [nodeId, rn] of Object.entries(rawNodes)) {
    const indices = Array.isArray(rn.classStartIndex)
      ? rn.classStartIndex
      : typeof rn.classStartIndex === 'number'
        ? [rn.classStartIndex]
        : [];
    for (const idx of indices) {
      const cls = classes[idx];
      if (cls?.name) {
        classStarts[cls.name] = nodeId;
      }
    }
  }

  // Build symmetric undirected adjacency and precomputed orbital arcs
  // Exclude virtual 'root' node and cross-domain edges between main tree and outer-rim ascendancies
  const isSkippedNode = (id: string, node: RawGggTreeNode | undefined): boolean =>
    !node || id === 'root' || Boolean(node.isOnlyImage);

  const adjMap = new Map<string, Set<string>>();
  for (const [nodeId, rn] of Object.entries(rawNodes)) {
    if (isSkippedNode(nodeId, rn)) continue;
    adjMap.set(nodeId, new Set());
  }

  const arcs: Record<string, [number, number, number, number, number, 0 | 1]> = {};

  for (const [fromId, rn] of Object.entries(rawNodes)) {
    if (isSkippedNode(fromId, rn)) continue;
    const fromX = (rn.x ?? 0) / TREE_COORD_SCALE;
    const fromY = (rn.y ?? 0) / TREE_COORD_SCALE;

    // 1. Explicit GGG curved orbital connections (`connections[]`)
    if (Array.isArray(rn.connections)) {
      for (const conn of rn.connections) {
        const toId = String(conn.to);
        const target = rawNodes[toId];
        if (isSkippedNode(toId, target) || toId === fromId) continue;
        if (Boolean(rn.ascendancyId) !== Boolean(target.ascendancyId)) continue;
        adjMap.get(fromId)?.add(toId);
        adjMap.get(toId)?.add(fromId);

        if (
          conn.orbit &&
          conn.orbit !== 0 &&
          typeof conn.orbitX === 'number' &&
          typeof conn.orbitY === 'number'
        ) {
          const edgeKey = canonicalEdgeKey(fromId, toId);
          if (!arcs[edgeKey]) {
            const toX = (target.x ?? 0) / TREE_COORD_SCALE;
            const toY = (target.y ?? 0) / TREE_COORD_SCALE;
            const [ax, ay, bx, by] =
              fromId < toId ? [fromX, fromY, toX, toY] : [toX, toY, fromX, fromY];
            const tuple = buildArcTuple(
              ax,
              ay,
              bx,
              by,
              conn.orbitX / TREE_COORD_SCALE,
              conn.orbitY / TREE_COORD_SCALE,
            );
            if (tuple) arcs[edgeKey] = tuple;
          }
        }
      }
    }

    // 2. Standard `out[]` and `in[]` edges + same-group same-orbit curved arcs
    const neighbors = [...(rn.out || []), ...(rn.in || [])];
    for (const toId of neighbors) {
      const target = rawNodes[toId];
      if (isSkippedNode(toId, target) || toId === fromId) continue;
      if (Boolean(rn.ascendancyId) !== Boolean(target.ascendancyId)) continue;
      adjMap.get(fromId)?.add(toId);
      adjMap.get(toId)?.add(fromId);

      const edgeKey = canonicalEdgeKey(fromId, toId);
      if (
        !arcs[edgeKey] &&
        rn.group !== undefined &&
        rn.group === target.group &&
        rn.orbit !== undefined &&
        rn.orbit > 0 &&
        rn.orbit === target.orbit
      ) {
        const grp = groups[String(rn.group)];
        if (grp && typeof grp.x === 'number' && typeof grp.y === 'number') {
          const toX = (target.x ?? 0) / TREE_COORD_SCALE;
          const toY = (target.y ?? 0) / TREE_COORD_SCALE;
          const [ax, ay, bx, by] =
            fromId < toId ? [fromX, fromY, toX, toY] : [toX, toY, fromX, fromY];
          const tuple = buildArcTuple(
            ax,
            ay,
            bx,
            by,
            grp.x / TREE_COORD_SCALE,
            grp.y / TREE_COORD_SCALE,
          );
          if (tuple) arcs[edgeKey] = tuple;
        }
      }
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let keystoneCount = 0;
  let notableCount = 0;
  let jewelCount = 0;
  let ascendancyCount = 0;
  let recipeCount = 0;

  const nodes: CompactPassiveTreeNode[] = [];

  for (const [nodeId, rn] of Object.entries(rawNodes)) {
    if (isSkippedNode(nodeId, rn)) continue;

    const x = round1((rn.x ?? 0) / TREE_COORD_SCALE);
    const y = round1((rn.y ?? 0) / TREE_COORD_SCALE);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    const classIndices = Array.isArray(rn.classStartIndex)
      ? rn.classStartIndex
      : typeof rn.classStartIndex === 'number'
        ? [rn.classStartIndex]
        : [];
    const classStartNames = classIndices
      .map((idx) => classes[idx]?.name)
      .filter((name): name is string => Boolean(name));

    const ascendancyName = rn.ascendancyId
      ? ascendancyNameById.get(rn.ascendancyId) || resolveAscendancyDisplayName(rn.ascendancyId, rn.name, classes)
      : undefined;

    let kind: PassiveNode['kind'] = 'Small';
    if (classStartNames.length > 0 || rn.isAscendancyStart) {
      kind = 'Start';
    } else if (rn.isKeystone) {
      kind = 'Keystone';
      keystoneCount++;
    } else if (rn.isJewelSocket) {
      kind = 'Jewel';
      jewelCount++;
    } else if (rn.isNotable && ascendancyName) {
      kind = 'Ascendancy';
      ascendancyCount++;
    } else if (rn.isNotable) {
      kind = 'Notable';
      notableCount++;
    }

    const cleanedStats = cleanStatLines(rn.stats);
    const cleanedName =
      classStartNames.length > 0
        ? `${classStartNames.join(' / ')} Start`
        : rn.isAscendancyStart && ascendancyName
          ? `${ascendancyName} Ascendancy`
          : cleanPoe2Markup(rn.name || `Passive ${nodeId}`) || `Passive ${nodeId}`;

    const recipe =
      Array.isArray(rn.recipe) && rn.recipe.length > 0
        ? rn.recipe.map(formatLiquidEmotionToken)
        : undefined;
    if (recipe) recipeCount++;

    const compactNode: CompactPassiveTreeNode = {
      id: nodeId,
      name: cleanedName,
      kind,
      x,
      y,
      category: inferNodeCategory(cleanedName, cleanedStats),
      stats: cleanedStats,
      connections: Array.from(adjMap.get(nodeId) || []),
    };

    if (rn.group !== undefined) compactNode.group = rn.group;
    if (rn.orbit !== undefined) compactNode.orbit = rn.orbit;
    if (rn.orbitIndex !== undefined) compactNode.orbitIndex = rn.orbitIndex;
    if (ascendancyName) compactNode.ascendancyName = ascendancyName;
    if (recipe) compactNode.recipe = recipe;
    if (classStartNames.length > 0) compactNode.classStartNames = classStartNames;

    nodes.push(compactNode);
  }

  // Deterministic ordering by numeric ID
  nodes.sort((a, b) => Number(a.id) - Number(b.id));

  const curvedArcCount = Object.keys(arcs).length;
  const canonicalTreePayload = JSON.stringify({
    patchVersion: GGG_TREE_PATCH_VERSION,
    commitSha: GGG_TREE_COMMIT_SHA,
    nodeCount: nodes.length,
    curvedArcCount,
    classStarts,
  });
  const checksum = crypto.createHash('sha256').update(canonicalTreePayload, 'utf8').digest('hex').slice(0, 16);

  return {
    schemaVersion: '1.0.1',
    patchVersion: GGG_TREE_PATCH_VERSION,
    commitSha: GGG_TREE_COMMIT_SHA,
    shortSha: GGG_TREE_SHORT_SHA,
    sourceRepo: GGG_TREE_SOURCE_REPO,
    coordScale: TREE_COORD_SCALE,
    generatedAt: new Date().toISOString(),
    checksum,
    bounds: {
      minX: round1(minX),
      maxX: round1(maxX),
      minY: round1(minY),
      maxY: round1(maxY),
    },
    classStarts,
    ascendancyStarts,
    stats: {
      nodeCount: nodes.length,
      keystoneCount,
      notableCount,
      jewelCount,
      ascendancyCount,
      recipeCount,
      curvedArcCount,
    },
    nodes,
    arcs,
  };
}

async function loadRawGggSkillTree(forceFetch: boolean): Promise<RawGggSkillTreeExport> {
  if (!forceFetch && fs.existsSync(RAW_TREE_CACHE_PATH)) {
    return JSON.parse(fs.readFileSync(RAW_TREE_CACHE_PATH, 'utf8')) as RawGggSkillTreeExport;
  }

  console.log(`Fetching official PoE 2 ${GGG_TREE_PATCH_VERSION} tree from ${GGG_TREE_RAW_URL} ...`);
  const resp = await fetch(GGG_TREE_RAW_URL, {
    headers: { 'User-Agent': 'PathOfMastery-DataPipeline/1.0.1' },
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch official GGG skilltree export (${resp.status})`);
  }
  const text = await resp.text();
  fs.mkdirSync(path.dirname(RAW_TREE_CACHE_PATH), { recursive: true });
  fs.writeFileSync(RAW_TREE_CACHE_PATH, text, 'utf8');
  return JSON.parse(text) as RawGggSkillTreeExport;
}

async function main() {
  const forceFetch = process.argv.includes('--fetch');
  const raw = fs.readFileSync(SOURCE_PATH, 'utf8');
  const source = JSON.parse(raw) as RawGameDataSource;

  if (!source.schemaVersion || !source.bundleVersion || !Array.isArray(source.gems)) {
    throw new Error('Invalid game-data source schema.');
  }

  // Validate every mod text line against the decoupled pure item parser
  const unrecognized: string[] = [];
  for (const modLine of source.modCoverageChecks || []) {
    const parsed = extractStatsFromModLines([modLine]);
    const hasNonZero = Object.values(parsed).some((v) => typeof v === 'number' && v !== 0);
    if (!hasNonZero) {
      unrecognized.push(modLine);
    }
  }

  if (unrecognized.length > 0) {
    console.error('Unrecognized mod lines detected during ingestion:', unrecognized);
    process.exitCode = 1;
    return;
  }

  // Ingest and normalize official GGG 1.0.1 passive skill tree into static public bundle
  const rawTree = await loadRawGggSkillTree(forceFetch);
  const treeBundle = normalizeOfficialSkillTree(rawTree);

  fs.mkdirSync(path.dirname(OUTPUT_TREE_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_TREE_PATH, JSON.stringify(treeBundle), 'utf8');

  const canonicalPayload = JSON.stringify({
    schemaVersion: source.schemaVersion,
    bundleVersion: source.bundleVersion,
    patchVersion: source.patchVersion,
    leagueName: source.leagueName,
    treeChecksum: treeBundle.checksum,
    gems: source.gems,
    mechanics: source.mechanics,
    classes: source.classes,
  });
  const checksum = crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex').slice(0, 16);

  const bundle: VersionedGameDataBundle = {
    schemaVersion: source.schemaVersion,
    bundleVersion: source.bundleVersion,
    patchVersion: source.patchVersion,
    leagueName: source.leagueName,
    sourceNote: source.sourceNote,
    checksum,
    generatedAt: new Date().toISOString(),
    modParserCheck: {
      checked: (source.modCoverageChecks || []).length,
      unrecognized,
    },
    passiveTreeMeta: {
      sourceRepo: treeBundle.sourceRepo,
      patchVersion: treeBundle.patchVersion,
      commitSha: treeBundle.commitSha,
      shortSha: treeBundle.shortSha,
      bundlePath: '/game-data/poe2-passive-tree.json',
      checksum: treeBundle.checksum,
      ...treeBundle.stats,
    },
    gems: source.gems,
    mechanics: source.mechanics,
    classes: source.classes,
  };

  fs.mkdirSync(path.dirname(OUTPUT_BUNDLE_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_BUNDLE_PATH, JSON.stringify(bundle, null, 2), 'utf8');

  const treeKb = Math.round(fs.statSync(OUTPUT_TREE_PATH).size / 1024);
  console.log(
    `Generated PoE 2 ${treeBundle.patchVersion} (${treeBundle.shortSha}) static passive tree bundle (${treeBundle.stats.nodeCount} nodes, ${treeBundle.stats.keystoneCount} keystones, ${treeBundle.stats.notableCount} notables, ${treeBundle.stats.jewelCount} jewels, ${treeBundle.stats.ascendancyCount} ascendancy notables, ${treeBundle.stats.recipeCount} anoint recipes, ${treeBundle.stats.curvedArcCount} curved orbital arcs, ${treeKb} KB) -> public/game-data/poe2-passive-tree.json`,
  );
  console.log(
    `Generated versioned game data bundle v${bundle.bundleVersion} (${bundle.gems.length} gems, ${bundle.mechanics.length} mechanics, ${bundle.classes.length} classes, ${bundle.modParserCheck.checked}/${bundle.modParserCheck.checked} mod patterns verified, sha256:${bundle.checksum}) -> public/game-data/poe2-bundle.json`,
  );
}

main().catch((err) => {
  console.error('Game-data ingestion failed:', err);
  process.exitCode = 1;
});
