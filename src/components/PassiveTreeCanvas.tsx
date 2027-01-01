import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PassiveNode, PassiveNodePreviewDelta } from '../types/poe2';

interface PassiveTreeCanvasProps {
  characterName: string;
  nodes: PassiveNode[];
  selectedNodeId: string;
  weaponSetFilter: 'All' | 'Shared' | 'Set I' | 'Set II' | 'Set III';
  refundIds: Set<string>;
  allocateIds: Set<string>;
  zoom: number;
  resetSignal: number;
  hoverPreview: PassiveNodePreviewDelta | null;
  onZoomChange: (nextZoom: number) => void;
  onSelectNode: (nodeId: string) => void;
  onHoverNode: (nodeId: string | null) => void;
}

function getNodeRadius(kind: PassiveNode['kind']): number {
  if (kind === 'Keystone' || kind === 'Start') return 16;
  if (kind === 'Ascendancy' || kind === 'Jewel') return 15;
  if (kind === 'Notable') return 12;
  return 8;
}

function formatSigned(val: number, suffix = ''): string {
  if (val > 0) return `+${val.toLocaleString()}${suffix}`;
  if (val < 0) return `${val.toLocaleString()}${suffix}`;
  return `0${suffix}`;
}

export function PassiveTreeCanvas({
  characterName,
  nodes,
  selectedNodeId,
  weaponSetFilter,
  refundIds,
  allocateIds,
  zoom,
  resetSignal,
  hoverPreview,
  onZoomChange,
  onSelectNode,
  onHoverNode,
}: PassiveTreeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 700, height: 440 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    originPanX: number;
    originPanY: number;
  }>({
    active: false,
    moved: false,
    startClientX: 0,
    startClientY: 0,
    originPanX: 0,
    originPanY: 0,
  });

  // Compute node map & deduplicated edges once per node array change
  const { nodeMap, edges, bounds } = useMemo(() => {
    const map = new Map<string, PassiveNode>();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const n of nodes) {
      map.set(n.id, n);
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }

    const dedupEdges: { from: PassiveNode; to: PassiveNode; bothAllocated: boolean }[] = [];
    const seen = new Set<string>();
    for (const node of nodes) {
      for (const targetId of node.connections) {
        const target = map.get(targetId);
        if (!target) continue;
        const key = node.id < target.id ? `${node.id}--${target.id}` : `${target.id}--${node.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        dedupEdges.push({
          from: node,
          to: target,
          bothAllocated: node.allocated && target.allocated,
        });
      }
    }

    const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 340;
    const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 260;

    return {
      nodeMap: map,
      edges: dedupEdges,
      bounds: { cx, cy, minX, maxX, minY, maxY },
    };
  }, [nodes]);

  // Measure container dynamically
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Center graph on build load or reset
  useEffect(() => {
    setPan({
      x: size.width / 2 - bounds.cx * zoom,
      y: size.height / 2 - bounds.cy * zoom,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds.cx, bounds.cy, resetSignal, size.width, size.height]);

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

  const findHitNode = useCallback(
    (wx: number, wy: number): PassiveNode | null => {
      let best: PassiveNode | null = null;
      let bestDistSq = Infinity;
      for (const node of nodes) {
        const hitR = getNodeRadius(node.kind) + 6 / Math.max(0.6, zoom);
        const dx = wx - node.x;
        const dy = wy - node.y;
        const distSq = dx * dx + dy * dy;
        if (distSq <= hitR * hitR && distSq < bestDistSq) {
          best = node;
          bestDistSq = distSq;
        }
      }
      return best;
    },
    [nodes, zoom],
  );

  // Render on Canvas with DPR scaling & viewport culling (scales cleanly to 1,500+ PoE 2 nodes)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background fill
    ctx.fillStyle = '#0C0D11';
    ctx.fillRect(0, 0, size.width, size.height);

    // World transform
    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    // Visible world bounds for culling
    const pad = 80;
    const visMinX = -pan.x / zoom - pad;
    const visMaxX = (size.width - pan.x) / zoom + pad;
    const visMinY = -pan.y / zoom - pad;
    const visMaxY = (size.height - pan.y) / zoom + pad;

    // Astrolabe reference rings around constellation center
    ctx.strokeStyle = '#191C24';
    ctx.lineWidth = 1 / zoom;
    for (const r of [95, 185, 275]) {
      ctx.beginPath();
      if (r === 185) ctx.setLineDash([4 / zoom, 6 / zoom]);
      else ctx.setLineDash([]);
      ctx.arc(bounds.cx, bounds.cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Draw edges (culled)
    for (const edge of edges) {
      if (
        Math.max(edge.from.x, edge.to.x) < visMinX ||
        Math.min(edge.from.x, edge.to.x) > visMaxX ||
        Math.max(edge.from.y, edge.to.y) < visMinY ||
        Math.min(edge.from.y, edge.to.y) > visMaxY
      ) {
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(edge.from.x, edge.from.y);
      ctx.lineTo(edge.to.x, edge.to.y);
      ctx.strokeStyle = edge.bothAllocated ? 'rgba(200, 155, 84, 0.85)' : 'rgba(41, 45, 56, 0.75)';
      ctx.lineWidth = edge.bothAllocated ? 2.2 : 1.2;
      ctx.stroke();
    }

    // Draw nodes (culled)
    for (const node of nodes) {
      if (node.x < visMinX || node.x > visMaxX || node.y < visMinY || node.y > visMaxY) {
        continue;
      }
      const dimmed = weaponSetFilter !== 'All' && node.weaponSet !== weaponSetFilter;
      const isSelected = selectedNodeId === node.id;
      const isHovered = hoveredNodeId === node.id;
      const isRefund = refundIds.has(node.id);
      const isAllocTarget = allocateIds.has(node.id);
      const r = getNodeRadius(node.kind);

      let fill = node.allocated ? '#262015' : '#151820';
      let stroke = node.allocated ? '#C89B54' : '#3E4352';
      if (node.weaponSet === 'Set III' && node.allocated) stroke = '#C084FC';
      else if (node.weaponSet === 'Set II' && node.allocated) stroke = '#4B8FD6';
      if (isRefund) {
        fill = '#2D1518';
        stroke = '#E05A64';
      } else if (isAllocTarget) {
        fill = '#142B21';
        stroke = '#5CC08C';
      }

      ctx.save();
      ctx.globalAlpha = dimmed ? 0.25 : 1;

      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.setLineDash(isSelected ? [3, 3] : []);
        ctx.arc(node.x, node.y, r + 6, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? '#F3EFE6' : '#DFB46B';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = isSelected || isHovered ? 2.6 : 2;
      ctx.stroke();

      // Only draw labels when zoomed in enough or for keystones/notables/hovered
      if (zoom >= 0.7 || isHovered || isSelected || node.kind === 'Keystone' || node.kind === 'Start') {
        ctx.font = `${node.kind === 'Keystone' || node.allocated ? 600 : 400} 10.5px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = isRefund
          ? '#F09199'
          : isAllocTarget
            ? '#7ED9AA'
            : node.allocated || isHovered
              ? '#E6E2D8'
              : '#7D818E';
        ctx.fillText(node.name, node.x, node.y + r + 5);
      }

      ctx.restore();
    }

    ctx.restore();
  }, [
    size,
    pan,
    zoom,
    nodes,
    edges,
    bounds.cx,
    bounds.cy,
    weaponSetFilter,
    selectedNodeId,
    hoveredNodeId,
    refundIds,
    allocateIds,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originPanX: pan.x,
      originPanY: pan.y,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startClientX;
      const dy = e.clientY - dragRef.current.startClientY;
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
      }
      setPan({
        x: dragRef.current.originPanX + dx,
        y: dragRef.current.originPanY + dy,
      });
      return;
    }

    const { sx, sy, wx, wy } = screenToWorld(e.clientX, e.clientY);
    const hit = findHitNode(wx, wy);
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

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasClick = dragRef.current.active && !dragRef.current.moved;
    dragRef.current.active = false;
    setIsDragging(false);

    if (wasClick) {
      const { wx, wy } = screenToWorld(e.clientX, e.clientY);
      const hit = findHitNode(wx, wy);
      if (hit) {
        onSelectNode(hit.id);
      }
    }
  };

  const handleMouseLeave = () => {
    dragRef.current.active = false;
    setIsDragging(false);
    if (hoveredNodeId !== null) {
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
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.min(2.4, Math.max(0.45, Math.round(zoom * factor * 100) / 100));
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
    <div ref={containerRef} className="relative h-[440px] w-full overflow-hidden bg-[#0C0D11]">
      <canvas
        ref={canvasRef}
        data-testid="passive-tree-canvas"
        data-node-count={nodes.length}
        data-selected-node={selectedNodeId}
        data-hovered-node={hoveredNodeId || ''}
        aria-label={`Passive skill tree for ${characterName}. Drag to pan, scroll to zoom, hover nodes to preview life and Energy Shield. Skill DPS is not calculated.`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        className={`block h-full w-full select-none ${
          isDragging ? 'cursor-grabbing' : hoveredNode ? 'cursor-pointer' : 'cursor-grab'
        }`}
      />

      {/* Off-Thread Web Worker Hover Preview Tooltip */}
      {hoveredNode && tooltipPos && (
        <div
          role="tooltip"
          data-testid="passive-node-tooltip"
          style={{
            left: Math.min(Math.max(12, tooltipPos.x + 14), Math.max(12, size.width - 270)),
            top: Math.min(Math.max(12, tooltipPos.y - 12), Math.max(12, size.height - 150)),
          }}
          className="pointer-events-none absolute z-10 w-64 rounded-md border border-[#3A3327] bg-[#12141A]/95 p-3 shadow-xl backdrop-blur"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-[#F3EFE6]">{hoveredNode.name}</span>
            <span className="font-mono text-[10px] text-[#969187]">
              {hoveredNode.kind} · {hoveredNode.pointCost}pt
            </span>
          </div>

          <ul className="mt-1.5 space-y-0.5 text-[11px] text-[#CFCBC1]">
            {hoveredNode.stats.map((s, idx) => (
              <li key={idx}>{s}</li>
            ))}
          </ul>

          {activePreview && (
            <div className="mt-2 border-t border-[#272B35] pt-2">
              <div className="text-[10px] font-medium uppercase tracking-wider text-[#8E897F]">
                Worker Preview ({activePreview.action === 'allocate' ? 'If Allocated' : 'If Refunded'})
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-xs tabular-nums">
                <span
                  className={
                    activePreview.lifeDelta > 0
                      ? 'text-[#5CC08C]'
                      : activePreview.lifeDelta < 0
                        ? 'text-[#E05A64]'
                        : 'text-[#969187]'
                  }
                >
                  {formatSigned(activePreview.lifeDelta)} Life
                </span>
                <span
                  className={
                    activePreview.esDelta > 0
                      ? 'text-[#5CC08C]'
                      : activePreview.esDelta < 0
                        ? 'text-[#E05A64]'
                        : 'text-[#969187]'
                  }
                >
                  {formatSigned(activePreview.esDelta)} ES
                </span>
                {activePreview.spiritDelta !== 0 && (
                  <span className="text-[#DFB46B]">
                    {formatSigned(activePreview.spiritDelta)} Spirit
                  </span>
                )}
                {activePreview.fireResDelta !== 0 && (
                  <span className="text-[#E6E2D8]">{formatSigned(activePreview.fireResDelta, '%')} Fire</span>
                )}
              </div>
              <p className="mt-1 text-[10px] text-[#8E897F]">Skill DPS and effective HP are not calculated.</p>
            </div>
          )}
        </div>
      )}

      {/* Subtle Pan/Zoom Hint */}
      <div className="pointer-events-none absolute bottom-2.5 right-3 rounded bg-[#0C0D11]/80 px-2 py-0.5 font-mono text-[10px] text-[#7D7970]">
        Canvas · Drag to pan · Scroll to zoom · Hover to preview
      </div>
    </div>
  );
}
