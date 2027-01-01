import type { PassiveNode } from '../types/poe2.ts';

export const DEFAULT_CELL_SIZE = 96;
export const MAX_STATIC_LAYER_DIM = 4096;

export type ZoomLodTier = 1 | 2 | 3;

export function getNodeRadius(kind: PassiveNode['kind']): number {
  if (kind === 'Keystone' || kind === 'Start') return 16;
  if (kind === 'Ascendancy' || kind === 'Jewel') return 15;
  if (kind === 'Notable') return 12;
  return 8;
}

/**
 * 3-tier Zoom Level-of-Detail:
 * - Tier 1 (zoom < 0.65): Constellation silhouette (cached static layer <= 4096x4096, Keystone/Start labels only)
 * - Tier 2 (0.65 <= zoom < 1.25): Mid-zoom (cached static layer <= 4096x4096, Notable/Keystone/Allocated labels)
 * - Tier 3 (zoom >= 1.25): High-zoom direct viewport-culled draw on main Canvas (never exceeds GPU texture cap)
 */
export function getZoomLodTier(zoom: number): ZoomLodTier {
  if (zoom < 0.65) return 1;
  if (zoom < 1.25) return 2;
  return 3;
}

export interface SpatialGridIndex {
  cellSize: number;
  buckets: Map<string, PassiveNode[]>;
}

function cellKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function buildSpatialGrid(
  nodes: PassiveNode[],
  cellSize = DEFAULT_CELL_SIZE,
): SpatialGridIndex {
  const buckets = new Map<string, PassiveNode[]>();
  for (const node of nodes) {
    const cx = Math.floor(node.x / cellSize);
    const cy = Math.floor(node.y / cellSize);
    const key = cellKey(cx, cy);
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(node);
  }
  return { cellSize, buckets };
}

/**
 * O(1) expected-time spatial lookup over 1,500+ passive nodes (< 0.2ms target).
 */
export function findHitNodeInSpatialGrid(
  grid: SpatialGridIndex,
  wx: number,
  wy: number,
  zoom: number,
): PassiveNode | null {
  const extraPad = 6 / Math.max(0.5, zoom);
  const maxHitR = 16 + extraPad;
  const minCx = Math.floor((wx - maxHitR) / grid.cellSize);
  const maxCx = Math.floor((wx + maxHitR) / grid.cellSize);
  const minCy = Math.floor((wy - maxHitR) / grid.cellSize);
  const maxCy = Math.floor((wy + maxHitR) / grid.cellSize);

  let best: PassiveNode | null = null;
  let bestDistSq = Infinity;

  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cy = minCy; cy <= maxCy; cy++) {
      const bucket = grid.buckets.get(cellKey(cx, cy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const node = bucket[i];
        const hitR = getNodeRadius(node.kind) + extraPad;
        const dx = wx - node.x;
        const dy = wy - node.y;
        const distSq = dx * dx + dy * dy;
        if (distSq <= hitR * hitR && distSq < bestDistSq) {
          best = node;
          bestDistSq = distSq;
        }
      }
    }
  }

  return best;
}

export interface StaticLayerSpec {
  width: number;
  height: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Computes offscreen static layer dimensions strictly capped at <= 4096x4096 (Guardrail #1).
 */
export function computeStaticLayerSpec(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  dpr: number,
  padding = 96,
): StaticLayerSpec {
  const safeMinX = Number.isFinite(minX) ? minX : 0;
  const safeMaxX = Number.isFinite(maxX) ? maxX : 680;
  const safeMinY = Number.isFinite(minY) ? minY : 0;
  const safeMaxY = Number.isFinite(maxY) ? maxY : 520;

  const worldW = Math.max(128, safeMaxX - safeMinX + padding * 2);
  const worldH = Math.max(128, safeMaxY - safeMinY + padding * 2);
  const clampedDpr = Math.min(2, Math.max(1, dpr));

  const maxWorldSpan = Math.max(worldW, worldH);
  const scale = Math.min(clampedDpr, MAX_STATIC_LAYER_DIM / maxWorldSpan);

  const width = Math.min(MAX_STATIC_LAYER_DIM, Math.max(64, Math.ceil(worldW * scale)));
  const height = Math.min(MAX_STATIC_LAYER_DIM, Math.max(64, Math.ceil(worldH * scale)));

  return {
    width,
    height,
    scale,
    offsetX: safeMinX - padding,
    offsetY: safeMinY - padding,
  };
}
