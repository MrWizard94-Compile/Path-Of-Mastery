import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CalculationMode, PassiveNode, PassiveNodePreviewDelta } from '../types/poe2';
import {
  buildSpatialGrid,
  computeStaticLayerSpec,
  findHitNodeInSpatialGrid,
  getNodeRadius,
  getZoomLodTier,
  type StaticLayerSpec,
} from '../lib/passiveSpatialIndex';

export type ArcTuple = [number, number, number, number, number, 0 | 1];

interface PassiveTreeCanvasProps {
  characterName: string;
  nodes: PassiveNode[];
  arcs?: Record<string, ArcTuple>;
  selectedNodeId: string;
  weaponSetFilter: 'All' | 'Shared' | 'Set I' | 'Set II';
  calculationMode: CalculationMode;
  fxEnabled?: boolean;
  refundIds: Set<string>;
  allocateIds: Set<string>;
  zoom: number;
  resetSignal: number;
  hoverPreview: PassiveNodePreviewDelta | null;
  onZoomChange: (nextZoom: number) => void;
  onSelectNode: (nodeId: string) => void;
  onTouchInspectNode: (nodeId: string) => void;
  onHoverNode: (nodeId: string | null) => void;
}

type GlowSpriteKey = 'gold' | 'amber' | 'cyan' | 'emerald' | 'crimson' | 'violet';

interface ResolvedEdge {
  from: PassiveNode;
  to: PassiveNode;
  bothAllocated: boolean;
  channel: 'shared' | 'set1' | 'set2';
  /** Precomputed curved orbital arc `[cx, cy, r, startAngle, endAngle, ccw, startX, startY]` */
  arc?: {
    cx: number;
    cy: number;
    r: number;
    startAngle: number;
    endAngle: number;
    ccw: boolean;
    startX: number;
    startY: number;
  };
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export const MIN_TREE_ZOOM = 0.14;
export const MAX_TREE_ZOOM = 2.4;

function createPrebakedGlowSprites(): Record<GlowSpriteKey, HTMLCanvasElement> | null {
  if (typeof document === 'undefined') return null;
  const specs: Record<GlowSpriteKey, [string, string]> = {
    gold: ['rgba(240, 193, 101, 0.72)', 'rgba(240, 193, 101, 0.16)'],
    amber: ['rgba(251, 146, 60, 0.74)', 'rgba(249, 115, 22, 0.18)'],
    cyan: ['rgba(34, 211, 238, 0.76)', 'rgba(34, 211, 238, 0.18)'],
    emerald: ['rgba(52, 211, 153, 0.78)', 'rgba(52, 211, 153, 0.18)'],
    crimson: ['rgba(244, 63, 94, 0.76)', 'rgba(244, 63, 94, 0.18)'],
    violet: ['rgba(168, 85, 247, 0.78)', 'rgba(168, 85, 247, 0.2)'],
  };
  const out = {} as Record<GlowSpriteKey, HTMLCanvasElement>;
  for (const key of Object.keys(specs) as GlowSpriteKey[]) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const gctx = c.getContext('2d');
    if (gctx) {
      const grad = gctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, specs[key][0]);
      grad.addColorStop(0.45, specs[key][1]);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 64, 64);
    }
    out[key] = c;
  }
  return out;
}

function drawPrecursorAstrolabeRings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  span: number,
  lineScale = 1,
) {
  const baseRadii = span > 3500 ? [280, 680, 1280, 1980, 2750, 3550] : [84, 180, 310, 460, 640];
  const outerMax = baseRadii[baseRadii.length - 1];
  const innerTick = baseRadii[0] * 0.85;
  const midTickIn = baseRadii[1] * 0.94;
  const midTickOut = baseRadii[1] * 1.06;

  ctx.beginPath();
  for (const r of baseRadii) {
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  }
  ctx.strokeStyle = 'rgba(240, 193, 101, 0.08)';
  ctx.lineWidth = Math.max(0.8, 1.2 / lineScale);
  ctx.stroke();

  // Cardinal & 30-degree astrolabe calibration ticks
  ctx.beginPath();
  for (let deg = 0; deg < 360; deg += 30) {
    const rad = (deg * Math.PI) / 180;
    const isCardinal = deg % 90 === 0;
    const inner = isCardinal ? innerTick : midTickIn;
    const outer = isCardinal ? outerMax + 24 : midTickOut;
    ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
    ctx.lineTo(cx + Math.cos(rad) * outer, cy + Math.sin(rad) * outer);
  }
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.065)';
  ctx.lineWidth = Math.max(0.7, 0.9 / lineScale);
  ctx.stroke();
}

function getEdgeConduitChannel(a: PassiveNode, b: PassiveNode): 'shared' | 'set1' | 'set2' {
  if (a.weaponSet === 'Set II' || b.weaponSet === 'Set II') return 'set2';
  if (a.weaponSet === 'Set I' || b.weaponSet === 'Set I') return 'set1';
  return 'shared';
}

/**
 * Traces a single edge onto an active batched Canvas path.
 * Always issues an explicit `ctx.moveTo()` before every `ctx.arc()` so batched orbital curves
 * never draw stray diagonal chords across the tree.
 */
function traceEdgeOnPath(ctx: CanvasRenderingContext2D, edge: ResolvedEdge): void {
  if (edge.arc) {
    ctx.moveTo(edge.arc.startX, edge.arc.startY);
    ctx.arc(
      edge.arc.cx,
      edge.arc.cy,
      edge.arc.r,
      edge.arc.startAngle,
      edge.arc.endAngle,
      edge.arc.ccw,
    );
  } else {
    ctx.moveTo(edge.from.x, edge.from.y);
    ctx.lineTo(edge.to.x, edge.to.y);
  }
}

function formatSigned(val: number, suffix = ''): string {
  if (val > 0) return `+${val.toLocaleString()}${suffix}`;
  if (val < 0) return `${val.toLocaleString()}${suffix}`;
  return `0${suffix}`;
}

export function PassiveTreeCanvas({
  characterName,
  nodes,
  arcs,
  selectedNodeId,
  weaponSetFilter,
  calculationMode,
  fxEnabled = true,
  refundIds,
  allocateIds,
  zoom,
  resetSignal,
  hoverPreview,
  onZoomChange,
  onSelectNode,
  onTouchInspectNode,
  onHoverNode,
}: PassiveTreeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticSpecRef = useRef<StaticLayerSpec | null>(null);
  const glowSpritesRef = useRef<Record<GlowSpriteKey, HTMLCanvasElement> | null>(null);
  const rafRef = useRef<number | null>(null);
  const prevAllocatedKeystonesRef = useRef<Set<string> | null>(null);
  const shockwaveRef = useRef<{ x: number; y: number; startMs: number } | null>(null);
  const [shockwaveTick, setShockwaveTick] = useState(0);

  if (glowSpritesRef.current === null && typeof document !== 'undefined') {
    glowSpritesRef.current = createPrebakedGlowSprites();
  }

  const [size, setSize] = useState({ width: 700, height: 480 });
  const [dpr, setDpr] = useState(() =>
    typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
  );
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Track active pointers for smooth Pointer Event pan + two-finger pinch-zoom
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    originPanX: number;
    originPanY: number;
    pinchStartDist: number;
    pinchStartZoom: number;
    pinchCenterWorldX: number;
    pinchCenterWorldY: number;
  }>({
    active: false,
    moved: false,
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    originPanX: 0,
    originPanY: 0,
    pinchStartDist: 0,
    pinchStartZoom: 1,
    pinchCenterWorldX: 0,
    pinchCenterWorldY: 0,
  });

  // Precompute node map, spatial grid (<0.2ms hit lookups), deduplicated edges with curved arcs & focus centroid
  const { nodeMap, spatialGrid, edges, bounds, focusCenter } = useMemo(() => {
    const map = new Map<string, PassiveNode>();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    let allocSumX = 0;
    let allocSumY = 0;
    let allocCount = 0;
    let startNode: PassiveNode | null = null;

    for (const n of nodes) {
      map.set(n.id, n);
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
      if (n.allocated && !n.ascendancyName) {
        allocSumX += n.x;
        allocSumY += n.y;
        allocCount++;
      }
      if (!startNode && n.allocated && n.kind === 'Start' && !n.ascendancyName) {
        startNode = n;
      }
    }

    const dedupEdges: ResolvedEdge[] = [];
    const seen = new Set<string>();
    for (const node of nodes) {
      for (const targetId of node.connections) {
        const target = map.get(targetId);
        if (!target) continue;
        const key = node.id < target.id ? `${node.id}--${target.id}` : `${target.id}--${node.id}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const rawArc = arcs?.[key];
        let arc: ResolvedEdge['arc'];
        let eMinX = Math.min(node.x, target.x);
        let eMaxX = Math.max(node.x, target.x);
        let eMinY = Math.min(node.y, target.y);
        let eMaxY = Math.max(node.y, target.y);

        if (rawArc) {
          const [cx, cy, r, startAngle, endAngle, ccwFlag] = rawArc;
          arc = {
            cx,
            cy,
            r,
            startAngle,
            endAngle,
            ccw: ccwFlag === 1,
            startX: cx + Math.cos(startAngle) * r,
            startY: cy + Math.sin(startAngle) * r,
          };
          eMinX = Math.min(eMinX, cx - r);
          eMaxX = Math.max(eMaxX, cx + r);
          eMinY = Math.min(eMinY, cy - r);
          eMaxY = Math.max(eMaxY, cy + r);
        }

        dedupEdges.push({
          from: node,
          to: target,
          bothAllocated: node.allocated && target.allocated,
          channel: getEdgeConduitChannel(node, target),
          arc,
          minX: eMinX,
          maxX: eMaxX,
          minY: eMinY,
          maxY: eMaxY,
        });
      }
    }

    const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 340;
    const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 260;
    const worldSpan = Number.isFinite(minX) ? Math.max(maxX - minX, maxY - minY) : 680;

    const fx = allocCount > 0 ? allocSumX / allocCount : startNode ? startNode.x : cx;
    const fy = allocCount > 0 ? allocSumY / allocCount : startNode ? startNode.y : cy;

    return {
      nodeMap: map,
      spatialGrid: buildSpatialGrid(nodes),
      edges: dedupEdges,
      bounds: { cx, cy, minX, maxX, minY, maxY, worldSpan },
      focusCenter: { x: fx, y: fy },
    };
  }, [nodes, arcs]);

  // Detect newly allocated Keystone nodes to trigger crisp radial shockwave ring (FX: Full)
  useEffect(() => {
    const currentKeystones = new Set(
      nodes.filter((n) => n.kind === 'Keystone' && n.allocated).map((n) => n.id),
    );
    if (prevAllocatedKeystonesRef.current !== null && fxEnabled) {
      for (const id of currentKeystones) {
        if (!prevAllocatedKeystonesRef.current.has(id)) {
          const ks = nodeMap.get(id);
          if (ks) {
            shockwaveRef.current = { x: ks.x, y: ks.y, startMs: performance.now() };
            setShockwaveTick((t) => t + 1);
            break;
          }
        }
      }
    }
    prevAllocatedKeystonesRef.current = currentKeystones;
  }, [nodes, nodeMap, fxEnabled]);

  const lodTier = getZoomLodTier(zoom);

  // Measure container dynamically
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize((prev) => {
          const w = Math.round(rect.width);
          const h = Math.round(rect.height);
          return prev.width === w && prev.height === h ? prev : { width: w, height: h };
        });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Watch dynamic DPR changes cleanly (clamped <= 2)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    let mql: MediaQueryList | null = null;
    const updateDpr = () => {
      const next = Math.min(window.devicePixelRatio || 1, 2);
      setDpr((prev) => (prev === next ? prev : next));
      bind();
    };
    const bind = () => {
      if (mql) mql.removeEventListener('change', updateDpr);
      mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mql.addEventListener('change', updateDpr);
    };
    bind();
    return () => {
      if (mql) mql.removeEventListener('change', updateDpr);
    };
  }, []);

  // Resize main Canvas backing store ONLY when container size or clamped DPR changes (never on pan/hover!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const nextW = Math.round(size.width * dpr);
    const nextH = Math.round(size.height * dpr);
    if (canvas.width !== nextW) canvas.width = nextW;
    if (canvas.height !== nextH) canvas.height = nextH;
  }, [size.width, size.height, dpr]);

  // Center graph onto the character's allocated cluster / class start on build load or reset
  useEffect(() => {
    setPan({
      x: size.width / 2 - focusCenter.x * zoom,
      y: size.height / 2 - focusCenter.y * zoom,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCenter.x, focusCenter.y, resetSignal, size.width, size.height]);

  // Rebuild offscreen static layer (strictly capped <= 4096x4096, Guardrail #1) for LOD 1–2
  useEffect(() => {
    if (nodes.length === 0 || lodTier === 3) {
      staticSpecRef.current = null;
      return;
    }
    const spec = computeStaticLayerSpec(bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, dpr);
    if (!staticCanvasRef.current) {
      staticCanvasRef.current = document.createElement('canvas');
    }
    const offscreen = staticCanvasRef.current;
    if (offscreen.width !== spec.width) offscreen.width = spec.width;
    if (offscreen.height !== spec.height) offscreen.height = spec.height;
    const octx = offscreen.getContext('2d');
    if (!octx) return;

    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, spec.width, spec.height);
    octx.scale(spec.scale, spec.scale);
    octx.translate(-spec.offsetX, -spec.offsetY);

    // Precursor concentric astrolabe calibration rings (explicit moveTo before every arc)
    drawPrecursorAstrolabeRings(octx, bounds.cx, bounds.cy, bounds.worldSpan, 1);

    // Batched unallocated edges (straight + curved orbital arcs with explicit moveTo per arc)
    octx.beginPath();
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (e.bothAllocated) continue;
      traceEdgeOnPath(octx, e);
    }
    octx.strokeStyle = 'rgba(54, 62, 82, 0.72)';
    octx.lineWidth = 1.4;
    octx.stroke();

    // Dual-pass glowing conduits by Weapon Set (Gold = Shared, Ember Amber = Set I, Verisium Cyan = Set II)
    const conduitStyles: Record<
      'shared' | 'set1' | 'set2',
      { halo: string; core: string }
    > = {
      shared: { halo: 'rgba(240, 193, 101, 0.28)', core: 'rgba(247, 212, 136, 0.96)' },
      set1: { halo: 'rgba(249, 115, 22, 0.30)', core: 'rgba(251, 146, 60, 0.96)' },
      set2: { halo: 'rgba(34, 211, 238, 0.30)', core: 'rgba(34, 211, 238, 0.96)' },
    };
    for (const channel of ['shared', 'set1', 'set2'] as const) {
      octx.beginPath();
      let hasAny = false;
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if (!e.bothAllocated || e.channel !== channel) continue;
        hasAny = true;
        traceEdgeOnPath(octx, e);
      }
      if (!hasAny) continue;
      octx.strokeStyle = conduitStyles[channel].halo;
      octx.lineWidth = 6.5;
      octx.stroke();
      octx.strokeStyle = conduitStyles[channel].core;
      octx.lineWidth = 2.4;
      octx.stroke();
    }

    const sprites = glowSpritesRef.current;

    // Nodes on static layer using pre-baked 64x64 glow sprite stamps (ZERO shadowBlur)
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const dimmed = weaponSetFilter !== 'All' && node.weaponSet !== weaponSetFilter;
      const isRefund = refundIds.has(node.id);
      const isAllocTarget = allocateIds.has(node.id);
      const r = getNodeRadius(node.kind);

      let fill = node.allocated ? '#241C11' : '#121621';
      let stroke = node.allocated ? '#F0C165' : '#4E5770';
      let glowKey: GlowSpriteKey | null = node.allocated ? 'gold' : null;
      if ((node.kind === 'Keystone' || node.kind === 'Ascendancy') && node.allocated) {
        fill = '#251436';
        stroke = '#C084FC';
        glowKey = 'violet';
      } else if (node.weaponSet === 'Set I' && node.allocated) {
        fill = '#2A180D';
        stroke = '#FB923C';
        glowKey = 'amber';
      } else if (node.weaponSet === 'Set II' && node.allocated) {
        fill = '#0D212B';
        stroke = '#22D3EE';
        glowKey = 'cyan';
      }
      if (isRefund) {
        fill = '#2F1219';
        stroke = '#F43F5E';
        glowKey = 'crimson';
      } else if (isAllocTarget) {
        fill = '#0F2A21';
        stroke = '#34D399';
        glowKey = 'emerald';
      }

      octx.globalAlpha = dimmed ? 0.22 : 1;
      if (glowKey && sprites) {
        const glowR = r * 2.4;
        octx.drawImage(sprites[glowKey], node.x - glowR, node.y - glowR, glowR * 2, glowR * 2);
      }

      octx.beginPath();
      octx.moveTo(node.x + r, node.y);
      octx.arc(node.x, node.y, r, 0, Math.PI * 2);
      octx.fillStyle = fill;
      octx.fill();
      octx.strokeStyle = stroke;
      octx.lineWidth = node.kind === 'Keystone' || node.kind === 'Ascendancy' ? 2.4 : 1.8;
      octx.stroke();

      // LOD 1: only Keystones & Start labels; LOD 2: Keystones, Start, Allocated Notables/Ascendancy
      const showLabel =
        lodTier === 1
          ? node.kind === 'Keystone' || node.kind === 'Start' || isRefund || isAllocTarget
          : node.kind === 'Keystone' ||
            node.kind === 'Start' ||
            isRefund ||
            isAllocTarget ||
            (node.allocated && (node.kind === 'Notable' || node.kind === 'Ascendancy'));

      if (showLabel) {
        octx.font = `${node.kind === 'Keystone' || node.allocated ? 600 : 400} 11px "Plus Jakarta Sans", system-ui, sans-serif`;
        octx.textAlign = 'center';
        octx.textBaseline = 'top';
        octx.fillStyle = isRefund
          ? '#FDA4AF'
          : isAllocTarget
            ? '#6EE7B7'
            : node.allocated
              ? '#F3EFE6'
              : '#9BA3B8';
        octx.fillText(node.name, node.x, node.y + r + 5);
      }
    }
    octx.globalAlpha = 1;
    staticSpecRef.current = spec;
  }, [
    nodes,
    edges,
    bounds.minX,
    bounds.maxX,
    bounds.minY,
    bounds.maxY,
    bounds.cx,
    bounds.cy,
    bounds.worldSpan,
    dpr,
    lodTier,
    weaponSetFilter,
    refundIds,
    allocateIds,
  ]);

  const bfsPathNodes = useMemo(() => {
    const ids = hoverPreview?.pathNodeIds || [];
    return ids.map((id) => nodeMap.get(id)).filter((n): n is PassiveNode => Boolean(n));
  }, [hoverPreview, nodeMap]);

  // Coalesced requestAnimationFrame draw loop (< 8ms target even at 5,629 real PoE 2 nodes; zero idle burn)
  useEffect(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const renderFrame = (nowMs: number) => {
      rafRef.current = null;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const drawStart = performance.now();
      const sprites = glowSpritesRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#08090E';
      ctx.fillRect(0, 0, size.width, size.height);

      ctx.save();
      ctx.translate(pan.x, pan.y);
      ctx.scale(zoom, zoom);

      if (lodTier < 3 && staticCanvasRef.current && staticSpecRef.current) {
        // LOD 1–2: Fast blit from <= 4096x4096 offscreen static layer
        const spec = staticSpecRef.current;
        const worldW = spec.width / spec.scale;
        const worldH = spec.height / spec.scale;
        ctx.drawImage(staticCanvasRef.current, spec.offsetX, spec.offsetY, worldW, worldH);
      } else {
        // LOD 3 (High zoom): Direct viewport-culled draw on main Canvas (never exceeds GPU max texture size)
        const pad = 110;
        const visMinX = -pan.x / zoom - pad;
        const visMaxX = (size.width - pan.x) / zoom + pad;
        const visMinY = -pan.y / zoom - pad;
        const visMaxY = (size.height - pan.y) / zoom + pad;

        drawPrecursorAstrolabeRings(ctx, bounds.cx, bounds.cy, bounds.worldSpan, zoom);

        // Batched culled unallocated edges (straight + curved orbital arcs with explicit moveTo per arc)
        ctx.beginPath();
        for (let i = 0; i < edges.length; i++) {
          const edge = edges[i];
          if (edge.bothAllocated) continue;
          if (
            edge.maxX < visMinX ||
            edge.minX > visMaxX ||
            edge.maxY < visMinY ||
            edge.minY > visMaxY
          ) {
            continue;
          }
          traceEdgeOnPath(ctx, edge);
        }
        ctx.strokeStyle = 'rgba(54, 62, 82, 0.72)';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Dual-pass culled allocated conduits by Weapon Set
        const conduitStyles: Record<
          'shared' | 'set1' | 'set2',
          { halo: string; core: string }
        > = {
          shared: { halo: 'rgba(240, 193, 101, 0.28)', core: 'rgba(247, 212, 136, 0.96)' },
          set1: { halo: 'rgba(249, 115, 22, 0.30)', core: 'rgba(251, 146, 60, 0.96)' },
          set2: { halo: 'rgba(34, 211, 238, 0.30)', core: 'rgba(34, 211, 238, 0.96)' },
        };
        for (const channel of ['shared', 'set1', 'set2'] as const) {
          ctx.beginPath();
          let hasAny = false;
          for (let i = 0; i < edges.length; i++) {
            const edge = edges[i];
            if (!edge.bothAllocated || edge.channel !== channel) continue;
            if (
              edge.maxX < visMinX ||
              edge.minX > visMaxX ||
              edge.maxY < visMinY ||
              edge.minY > visMaxY
            ) {
              continue;
            }
            hasAny = true;
            traceEdgeOnPath(ctx, edge);
          }
          if (!hasAny) continue;
          ctx.strokeStyle = conduitStyles[channel].halo;
          ctx.lineWidth = 6.2;
          ctx.stroke();
          ctx.strokeStyle = conduitStyles[channel].core;
          ctx.lineWidth = 2.3;
          ctx.stroke();
        }

        // Culled nodes with pre-baked glow sprites & smart LOD 3 label visibility
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i];
          if (node.x < visMinX || node.x > visMaxX || node.y < visMinY || node.y > visMaxY) {
            continue;
          }
          const dimmed = weaponSetFilter !== 'All' && node.weaponSet !== weaponSetFilter;
          const isRefund = refundIds.has(node.id);
          const isAllocTarget = allocateIds.has(node.id);
          const r = getNodeRadius(node.kind);

          let fill = node.allocated ? '#241C11' : '#121621';
          let stroke = node.allocated ? '#F0C165' : '#4E5770';
          let glowKey: GlowSpriteKey | null = node.allocated ? 'gold' : null;
          if ((node.kind === 'Keystone' || node.kind === 'Ascendancy') && node.allocated) {
            fill = '#251436';
            stroke = '#C084FC';
            glowKey = 'violet';
          } else if (node.weaponSet === 'Set I' && node.allocated) {
            fill = '#2A180D';
            stroke = '#FB923C';
            glowKey = 'amber';
          } else if (node.weaponSet === 'Set II' && node.allocated) {
            fill = '#0D212B';
            stroke = '#22D3EE';
            glowKey = 'cyan';
          }
          if (isRefund) {
            fill = '#2F1219';
            stroke = '#F43F5E';
            glowKey = 'crimson';
          } else if (isAllocTarget) {
            fill = '#0F2A21';
            stroke = '#34D399';
            glowKey = 'emerald';
          }

          ctx.globalAlpha = dimmed ? 0.22 : 1;
          if (glowKey && sprites) {
            const glowR = r * 2.4;
            ctx.drawImage(sprites[glowKey], node.x - glowR, node.y - glowR, glowR * 2, glowR * 2);
          }

          ctx.beginPath();
          ctx.moveTo(node.x + r, node.y);
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = stroke;
          ctx.lineWidth = node.kind === 'Keystone' || node.kind === 'Ascendancy' ? 2.4 : 1.9;
          ctx.stroke();

          const showLabel =
            node.kind !== 'Small' ||
            zoom >= 1.75 ||
            isRefund ||
            isAllocTarget ||
            node.id === hoveredNodeId ||
            node.id === selectedNodeId;
          if (showLabel) {
            ctx.font = `${node.kind === 'Keystone' || node.allocated ? 600 : 400} 10.5px "Plus Jakarta Sans", system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillStyle = isRefund
              ? '#FDA4AF'
              : isAllocTarget
                ? '#6EE7B7'
                : node.allocated
                  ? '#F3EFE6'
                  : '#9BA3B8';
            ctx.fillText(node.name, node.x, node.y + r + 5);
          }
        }
        ctx.globalAlpha = 1;
      }

      // Dynamic overlay: BFS shortest-path glowing conduit + animated energy pulse
      let needsNextFrame = false;
      if (bfsPathNodes.length > 0) {
        const isRefundPath = hoverPreview?.action === 'refund';
        const pathGlowKey: GlowSpriteKey = isRefundPath ? 'crimson' : 'emerald';

        if (bfsPathNodes.length > 1) {
          ctx.beginPath();
          ctx.moveTo(bfsPathNodes[0].x, bfsPathNodes[0].y);
          for (let i = 1; i < bfsPathNodes.length; i++) {
            ctx.lineTo(bfsPathNodes[i].x, bfsPathNodes[i].y);
          }
          ctx.strokeStyle = isRefundPath ? 'rgba(244, 63, 94, 0.28)' : 'rgba(52, 211, 153, 0.30)';
          ctx.lineWidth = 6.5;
          ctx.stroke();
          ctx.strokeStyle = isRefundPath ? '#F43F5E' : '#34D399';
          ctx.lineWidth = 2.4;
          ctx.stroke();

          // Traveling energy pulse orb along the hovered BFS shortest path (FX: Full)
          if (fxEnabled && sprites) {
            const segCount = bfsPathNodes.length - 1;
            const tTotal = ((nowMs % 1400) / 1400) * segCount;
            const segIdx = Math.min(segCount - 1, Math.floor(tTotal));
            const frac = tTotal - segIdx;
            const a = bfsPathNodes[segIdx];
            const b = bfsPathNodes[segIdx + 1];
            const px = a.x + (b.x - a.x) * frac;
            const py = a.y + (b.y - a.y) * frac;
            ctx.drawImage(sprites[pathGlowKey], px - 18, py - 18, 36, 36);
            ctx.beginPath();
            ctx.moveTo(px + 3.5, py);
            ctx.arc(px, py, 3.5, 0, Math.PI * 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            needsNextFrame = true;
          }
        }

        ctx.beginPath();
        for (const node of bfsPathNodes) {
          const r = getNodeRadius(node.kind) + 4;
          ctx.moveTo(node.x + r, node.y);
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        }
        ctx.strokeStyle = isRefundPath ? '#F43F5E' : '#34D399';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Crisp radial shockwave ring on Keystone allocation (FX: Full)
      if (fxEnabled && shockwaveRef.current) {
        const elapsed = nowMs - shockwaveRef.current.startMs;
        const duration = 680;
        if (elapsed >= 0 && elapsed < duration) {
          const progress = elapsed / duration;
          const eased = 1 - Math.pow(1 - progress, 3);
          const ringR = 16 + eased * 82;
          const alpha = Math.max(0, 1 - progress);
          const { x, y } = shockwaveRef.current;

          if (sprites) {
            ctx.globalAlpha = alpha * 0.85;
            ctx.drawImage(sprites.violet, x - 44, y - 44, 88, 88);
          }
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.moveTo(x + ringR, y);
          ctx.arc(x, y, ringR, 0, Math.PI * 2);
          ctx.strokeStyle = '#F0C165';
          ctx.lineWidth = 2.6 * (1 - progress * 0.5);
          ctx.stroke();

          ctx.beginPath();
          const innerR = ringR * 0.68;
          ctx.moveTo(x + innerR, y);
          ctx.arc(x, y, innerR, 0, Math.PI * 2);
          ctx.strokeStyle = '#22D3EE';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.globalAlpha = 1;

          needsNextFrame = true;
        } else {
          shockwaveRef.current = null;
        }
      }

      // Selected & Hovered node targeting reticle
      const highlightIds = [selectedNodeId, hoveredNodeId].filter((id): id is string => Boolean(id));
      for (const id of highlightIds) {
        const node = nodeMap.get(id);
        if (!node) continue;
        const r = getNodeRadius(node.kind);
        const isSel = id === selectedNodeId;
        if (sprites) {
          const glowR = r * 2.5;
          ctx.drawImage(sprites[isSel ? 'cyan' : 'gold'], node.x - glowR, node.y - glowR, glowR * 2, glowR * 2);
        }
        ctx.beginPath();
        ctx.setLineDash(isSel ? [3, 3] : []);
        ctx.moveTo(node.x + r + 6, node.y);
        ctx.arc(node.x, node.y, r + 6, 0, Math.PI * 2);
        ctx.strokeStyle = isSel ? '#22D3EE' : '#F0C165';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.setLineDash([]);

        if (lodTier < 3) {
          ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = isSel ? '#9AF2FD' : '#F7D488';
          ctx.fillText(node.name, node.x, node.y + r + 8);
        }
      }

      ctx.restore();

      const drawMs = performance.now() - drawStart;
      canvas.setAttribute('data-last-draw-ms', drawMs.toFixed(2));

      if (needsNextFrame) {
        rafRef.current = window.requestAnimationFrame(renderFrame);
      }
    };

    rafRef.current = window.requestAnimationFrame(renderFrame);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [
    size.width,
    size.height,
    dpr,
    pan.x,
    pan.y,
    zoom,
    lodTier,
    nodes,
    edges,
    nodeMap,
    bounds.cx,
    bounds.cy,
    bounds.worldSpan,
    selectedNodeId,
    hoveredNodeId,
    weaponSetFilter,
    refundIds,
    allocateIds,
    bfsPathNodes,
    hoverPreview,
    fxEnabled,
    shockwaveTick,
  ]);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return { wx: 0, wy: 0, sx: 0, sy: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        sx,
        sy,
        wx: (sx - pan.x) / zoom,
        wy: (sy - pan.y) / zoom,
      };
    },
    [pan.x, pan.y, zoom],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const { wx, wy } = screenToWorld(midX, midY);
      dragRef.current.active = true;
      dragRef.current.moved = true;
      dragRef.current.pinchStartDist = Math.max(1, dist);
      dragRef.current.pinchStartZoom = zoom;
      dragRef.current.pinchCenterWorldX = wx;
      dragRef.current.pinchCenterWorldY = wy;
      setIsDragging(true);
      return;
    }

    dragRef.current = {
      ...dragRef.current,
      active: true,
      moved: false,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originPanX: pan.x,
      originPanY: pan.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch zoom
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / Math.max(1, dragRef.current.pinchStartDist);
      const nextZoom = Math.min(
        MAX_TREE_ZOOM,
        Math.max(MIN_TREE_ZOOM, Math.round(dragRef.current.pinchStartZoom * ratio * 100) / 100),
      );
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect) {
        const sx = midX - rect.left;
        const sy = midY - rect.top;
        setPan({
          x: sx - dragRef.current.pinchCenterWorldX * nextZoom,
          y: sy - dragRef.current.pinchCenterWorldY * nextZoom,
        });
      }
      onZoomChange(nextZoom);
      return;
    }

    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - dragRef.current.startClientX;
      const dy = e.clientY - dragRef.current.startClientY;
      if (Math.hypot(dx, dy) > 5) {
        dragRef.current.moved = true;
      }
      setPan({
        x: dragRef.current.originPanX + dx,
        y: dragRef.current.originPanY + dy,
      });
      return;
    }

    // Hover hit test via O(1) spatial grid (mouse/pen only)
    if (e.pointerType === 'touch') return;
    const { sx, sy, wx, wy } = screenToWorld(e.clientX, e.clientY);
    const hit = findHitNodeInSpatialGrid(spatialGrid, wx, wy, zoom);
    if (hit) {
      setTooltipPos({ x: sx, y: sy });
      if (hoveredNodeId !== hit.id) {
        setHoveredNodeId(hit.id);
        onHoverNode(hit.id);
      }
    } else if (hoveredNodeId !== null) {
      setHoveredNodeId(null);
      setTooltipPos(null);
      onHoverNode(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    const wasTapOrClick =
      dragRef.current.active &&
      dragRef.current.pointerId === e.pointerId &&
      !dragRef.current.moved;

    if (pointersRef.current.size === 0) {
      dragRef.current.active = false;
      dragRef.current.pointerId = null;
      setIsDragging(false);
    }

    if (wasTapOrClick) {
      const { wx, wy } = screenToWorld(e.clientX, e.clientY);
      const hit = findHitNodeInSpatialGrid(spatialGrid, wx, wy, zoom);
      if (hit) {
        const isCoarse =
          e.pointerType === 'touch' ||
          (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
        if (isCoarse) {
          onTouchInspectNode(hit.id);
        } else {
          onSelectNode(hit.id);
        }
      }
    }
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType !== 'touch' && hoveredNodeId !== null) {
      setHoveredNodeId(null);
      setTooltipPos(null);
      onHoverNode(null);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      const nextZoom = Math.min(
        MAX_TREE_ZOOM,
        Math.max(MIN_TREE_ZOOM, Math.round(zoom * factor * 100) / 100),
      );
      if (nextZoom === zoom) return;

      const { sx, sy, wx, wy } = screenToWorld(e.clientX, e.clientY);
      setPan({
        x: sx - wx * nextZoom,
        y: sy - wy * nextZoom,
      });
      onZoomChange(nextZoom);
    };
    canvas.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onNativeWheel);
  }, [zoom, screenToWorld, onZoomChange]);

  const hoveredNode = hoveredNodeId ? nodeMap.get(hoveredNodeId) || null : null;
  const activePreview =
    hoveredNode && hoverPreview && hoverPreview.nodeId === hoveredNode.id ? hoverPreview : null;

  return (
    <div ref={containerRef} className="relative h-[480px] w-full overflow-hidden bg-[#08090E]">
      <canvas
        ref={canvasRef}
        data-testid="passive-tree-canvas"
        data-node-count={nodes.length}
        data-arc-count={arcs ? Object.keys(arcs).length : 0}
        data-lod-tier={lodTier}
        data-selected-node={selectedNodeId}
        data-hovered-node={hoveredNodeId || ''}
        aria-label={`Interactive Canvas passive skill tree for ${characterName}. Drag to pan, scroll or pinch to zoom, hover or tap nodes to preview shortest-path stat deltas.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        className={`block h-full w-full touch-none select-none ${
          isDragging ? 'cursor-grabbing' : hoveredNode ? 'cursor-pointer' : 'cursor-grab'
        }`}
      />

      {/* Off-Thread Hydrated Web Worker BFS Hover Preview Tooltip */}
      {hoveredNode && tooltipPos && (
        <div
          role="tooltip"
          data-testid="passive-node-tooltip"
          style={{
            left: Math.min(Math.max(12, tooltipPos.x + 14), Math.max(12, size.width - 296)),
            top: Math.min(Math.max(12, tooltipPos.y - 12), Math.max(12, size.height - 200)),
          }}
          className="pointer-events-none absolute z-10 w-72 rounded-md border border-[#606678] bg-[#12141A]/95 p-3 shadow-xl backdrop-blur"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-[#F3EFE6]">{hoveredNode.name}</span>
            <span className="font-mono text-[10px] text-[#A8A297]">
              {hoveredNode.ascendancyName ? `${hoveredNode.ascendancyName} · ` : ''}
              {hoveredNode.kind} · #{hoveredNode.id}
            </span>
          </div>

          <ul className="mt-1.5 space-y-0.5 text-[11px] text-[#CFCBC1]">
            {hoveredNode.stats.length > 0 ? (
              hoveredNode.stats.map((s, idx) => <li key={idx}>{s}</li>)
            ) : (
              <li className="text-[#8E94A6]">Tree hub / Jewel socket</li>
            )}
          </ul>

          {hoveredNode.recipe && hoveredNode.recipe.length > 0 && (
            <div className="mt-2 border-t border-[#262C3B] pt-1.5 text-[10px] text-[#9CB7DF]">
              <span className="font-semibold text-[#F0C165]">Anoint Recipe:</span>{' '}
              {hoveredNode.recipe.join(' + ')}
            </div>
          )}

          {activePreview && (
            <div className="mt-2 border-t border-[#2D323E] pt-2">
              <div className="text-[10px] font-medium uppercase tracking-wider text-[#969187]">
                {activePreview.action === 'allocate'
                  ? `Shortest Path (${activePreview.pathNodeIds.length} node${activePreview.pathNodeIds.length === 1 ? '' : 's'} · ${activePreview.pathPointCost}pt)`
                  : `If Refunded (${activePreview.pathPointCost}pt)`}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-xs tabular-nums">
                {calculationMode === 'projected' && activePreview.dpsDeltaPct !== null && (
                  <span
                    className={
                      activePreview.dpsDeltaPct > 0
                        ? 'text-[#5CC08C]'
                        : activePreview.dpsDeltaPct < 0
                          ? 'text-[#E05A64]'
                          : 'text-[#A8A297]'
                    }
                  >
                    {formatSigned(activePreview.dpsDeltaPct, '%')} Proj. DPS
                  </span>
                )}
                {calculationMode === 'projected' && activePreview.ehpDelta !== null ? (
                  <span
                    className={
                      activePreview.ehpDelta > 0
                        ? 'text-[#5CC08C]'
                        : activePreview.ehpDelta < 0
                          ? 'text-[#E05A64]'
                          : 'text-[#A8A297]'
                    }
                  >
                    {formatSigned(activePreview.ehpDelta)} Proj. EHP
                  </span>
                ) : (
                  <span
                    className={
                      activePreview.physPoolDelta > 0
                        ? 'text-[#5CC08C]'
                        : activePreview.physPoolDelta < 0
                          ? 'text-[#E05A64]'
                          : 'text-[#A8A297]'
                    }
                  >
                    {formatSigned(activePreview.physPoolDelta)} Raw Pool
                  </span>
                )}
                {activePreview.lifeDelta !== 0 && (
                  <span className={activePreview.lifeDelta > 0 ? 'text-[#5CC08C]' : 'text-[#E05A64]'}>
                    {formatSigned(activePreview.lifeDelta)} Life
                  </span>
                )}
                {activePreview.esDelta !== 0 && (
                  <span className={activePreview.esDelta > 0 ? 'text-[#5CC08C]' : 'text-[#E05A64]'}>
                    {formatSigned(activePreview.esDelta)} ES
                  </span>
                )}
                {activePreview.spiritDelta !== 0 && (
                  <span className="text-[#DFB46B]">
                    {formatSigned(activePreview.spiritDelta)} Spirit
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Subtle Viewport Hint */}
      <div className="pointer-events-none absolute bottom-2.5 right-3 rounded bg-[#0C0D11]/85 px-2 py-0.5 font-mono text-[10px] text-[#969187]">
        LOD {lodTier} · Drag to pan · Scroll / Pinch to zoom
      </div>
    </div>
  );
}
