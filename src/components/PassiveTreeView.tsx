import { useState } from 'react';
import { Check, Compass, RefreshCw, Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  AiProviderInfo,
  PassiveNode,
  Poe2Build,
  TreeOptimizationPlan,
  TreeSwapRecommendation,
} from '../types/poe2';

interface PassiveTreeViewProps {
  build: Poe2Build;
  providers: AiProviderInfo[];
  selectedProvider: AiProviderInfo['id'];
  onSelectProvider: (id: AiProviderInfo['id']) => void;
  onUpdatePassives: (nodes: PassiveNode[], anointName?: string) => Promise<void>;
}

export function PassiveTreeView({
  build,
  providers,
  selectedProvider,
  onSelectProvider,
  onUpdatePassives,
}: PassiveTreeViewProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(build.passiveNodes[0]?.id || '');
  const [weaponSetFilter, setWeaponSetFilter] = useState<'All' | 'Shared' | 'Set I' | 'Set II'>('All');
  const [zoom, setZoom] = useState(1);
  const [optimizing, setOptimizing] = useState(false);
  const [plan, setPlan] = useState<TreeOptimizationPlan | null>(null);
  const [appliedSwaps, setAppliedSwaps] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const [trackedBuildId, setTrackedBuildId] = useState(build.id);
  if (trackedBuildId !== build.id) {
    setTrackedBuildId(build.id);
    setSelectedNodeId(build.passiveNodes[0]?.id || '');
    setPlan(null);
    setAppliedSwaps({});
    setError(null);
  }

  const selectedNode = build.passiveNodes.find((n) => n.id === selectedNodeId) || build.passiveNodes[0] || null;
  const refundIds = new Set(plan?.swaps.map((s) => s.refundNodeId) || []);
  const allocateIds = new Set(plan?.swaps.map((s) => s.allocateNodeId) || []);

  const handleRunOptimizer = async () => {
    setOptimizing(true);
    setError(null);
    try {
      const resp = await fetch('/api/ai/optimize-tree', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ buildId: build.id, providerId: selectedProvider }),
      });
      const data = (await resp.json()) as { plan?: TreeOptimizationPlan; error?: string };
      if (!resp.ok || !data.plan) throw new Error(data.error || 'Could not optimize passive tree.');
      setPlan(data.plan);
      setAppliedSwaps({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setOptimizing(false);
    }
  };

  const handleToggleNode = async (node: PassiveNode) => {
    if (node.kind === 'Start') return;
    const nextNodes = build.passiveNodes.map((n) =>
      n.id === node.id ? { ...n, allocated: !n.allocated } : n,
    );
    await onUpdatePassives(nextNodes);
  };

  const handleApplySwap = async (swap: TreeSwapRecommendation) => {
    const nextNodes = build.passiveNodes.map((n) => {
      if (n.id === swap.refundNodeId) return { ...n, allocated: false };
      if (n.id === swap.allocateNodeId) return { ...n, allocated: true };
      return n;
    });
    await onUpdatePassives(nextNodes);
    setAppliedSwaps((prev) => ({ ...prev, [`${swap.refundNodeId}->${swap.allocateNodeId}`]: true }));
  };

  const handleApplyAnoint = async () => {
    if (!plan) return;
    await onUpdatePassives(build.passiveNodes, plan.recommendedAnoint.notable);
  };

  // Deduplicate connection edges
  const edges: { from: PassiveNode; to: PassiveNode; bothAllocated: boolean }[] = [];
  const seenEdge = new Set<string>();
  const nodeMap = new Map(build.passiveNodes.map((n) => [n.id, n]));

  for (const node of build.passiveNodes) {
    for (const targetId of node.connections) {
      const target = nodeMap.get(targetId);
      if (!target) continue;
      const key = [node.id, target.id].sort().join('--');
      if (seenEdge.has(key)) continue;
      seenEdge.add(key);
      edges.push({ from: node, to: target, bothAllocated: node.allocated && target.allocated });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <h1 className="font-display text-2xl font-bold text-[#F3EFE6]">Passive Skill Tree & Optimizer</h1>
          <p className="mt-1 text-sm text-[#969187]">
            Interactive PoE 2 Dual Weapon Set constellation for <span className="text-[#DFB46B]">{build.characterName}</span> ·
            Tuned to {build.playstyle.archetype} ({build.playstyle.contentFocus}).
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5 lg:flex-nowrap">
          <select
            aria-label="Tree Optimization AI Provider"
            value={selectedProvider}
            onChange={(e) => onSelectProvider(e.target.value as AiProviderInfo['id'])}
            className="rounded-md border border-[#2D323E] bg-[#14161B] px-3 py-2 text-xs text-[#E6E2D8] focus:border-[#C89B54] focus:outline-none"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.configured}>
                {p.label} {p.configured ? '' : '(Unconfigured)'}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleRunOptimizer}
            disabled={optimizing}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {optimizing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {optimizing ? 'Optimizing...' : 'Optimize for Playstyle'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-[#E05A64]">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Interactive Constellation Canvas */}
        <section className="rounded-lg border border-[#272B35] bg-[#14161B] xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272B35] px-4 py-3">
            <div className="flex items-center gap-1 rounded-md bg-[#0D0E11] p-1">
              {(['All', 'Shared', 'Set I', 'Set II'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setWeaponSetFilter(tab)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    weaponSetFilter === tab
                      ? 'bg-[#222630] text-[#F3EFE6]'
                      : 'text-[#8E897F] hover:text-[#E6E2D8]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Zoom out passive tree"
                onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
                className="rounded border border-[#2B2F3B] p-1.5 text-[#A8A297] hover:text-[#F3EFE6]"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="w-11 text-center font-mono text-xs text-[#969187] tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in passive tree"
                onClick={() => setZoom((z) => Math.min(1.45, Math.round((z + 0.15) * 100) / 100))}
                className="rounded border border-[#2B2F3B] p-1.5 text-[#A8A297] hover:text-[#F3EFE6]"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            data-testid="passive-tree-canvas"
            className="relative h-[440px] overflow-auto bg-[#0C0D11]"
          >
            <svg
              viewBox="0 0 700 540"
              style={{ width: `${Math.round(100 * zoom)}%`, height: `${Math.round(100 * zoom)}%` }}
              className="min-h-full min-w-full select-none"
              role="img"
              aria-label={`Passive skill tree constellation for ${build.characterName}`}
            >
              {/* Subtle Astrolabe Background Rings */}
              <circle cx="340" cy="260" r="95" fill="none" stroke="#1A1D25" strokeWidth="1" />
              <circle cx="340" cy="260" r="185" fill="none" stroke="#171A21" strokeWidth="1" strokeDasharray="4 6" />
              <circle cx="340" cy="260" r="275" fill="none" stroke="#14171E" strokeWidth="1" />

              {/* Connections */}
              {edges.map((edge, idx) => (
                <line
                  key={idx}
                  x1={edge.from.x}
                  y1={edge.from.y}
                  x2={edge.to.x}
                  y2={edge.to.y}
                  stroke={edge.bothAllocated ? '#C89B54' : '#292D38'}
                  strokeWidth={edge.bothAllocated ? 2.2 : 1.2}
                  strokeOpacity={edge.bothAllocated ? 0.85 : 0.7}
                />
              ))}

              {/* Nodes */}
              {build.passiveNodes.map((node) => {
                const dimmed = weaponSetFilter !== 'All' && node.weaponSet !== weaponSetFilter;
                const isSelected = selectedNode?.id === node.id;
                const isRefund = refundIds.has(node.id);
                const isAllocTarget = allocateIds.has(node.id);
                const radius = node.kind === 'Keystone' || node.kind === 'Start' ? 16 : node.kind === 'Ascendancy' ? 15 : 12;

                let fill = node.allocated ? '#262015' : '#151820';
                let stroke = node.allocated ? '#C89B54' : '#3E4352';
                if (node.weaponSet === 'Set II' && node.allocated) stroke = '#4B8FD6';
                if (isRefund) {
                  fill = '#2D1518';
                  stroke = '#E05A64';
                } else if (isAllocTarget) {
                  fill = '#142B21';
                  stroke = '#5CC08C';
                }

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={dimmed ? 0.25 : 1}
                    className="cursor-pointer"
                    onClick={() => setSelectedNodeId(node.id)}
                  >
                    {isSelected && (
                      <circle r={radius + 6} fill="none" stroke="#F3EFE6" strokeWidth="1.5" strokeDasharray="3 3" />
                    )}
                    <circle r={radius} fill={fill} stroke={stroke} strokeWidth={isSelected ? 2.5 : 2} />
                    <text
                      y={radius + 14}
                      textAnchor="middle"
                      fill={isRefund ? '#F09199' : isAllocTarget ? '#7ED9AA' : node.allocated ? '#E6E2D8' : '#7D818E'}
                      fontSize="10.5"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                      fontWeight={node.kind === 'Keystone' || node.allocated ? 600 : 400}
                    >
                      {node.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Selected Node Inspector Bar */}
          {selectedNode && (
            <div className="flex flex-col gap-3 border-t border-[#272B35] bg-[#101217] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-semibold text-[#F3EFE6]">{selectedNode.name}</span>
                  <span className="text-xs text-[#969187]">
                    {selectedNode.kind} · {selectedNode.weaponSet} · {selectedNode.pointCost} pts ·{' '}
                    {selectedNode.allocated ? 'Allocated' : 'Unallocated'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#CFCBC1]">{selectedNode.stats.join(' · ')}</p>
              </div>
              {selectedNode.kind !== 'Start' && (
                <button
                  type="button"
                  onClick={() => handleToggleNode(selectedNode)}
                  className="rounded-md border border-[#343946] bg-[#1B1E25] px-3 py-1.5 text-xs font-medium text-[#E6E2D8] hover:border-[#C89B54] whitespace-nowrap shrink-0"
                >
                  {selectedNode.allocated ? 'Simulate Refund' : 'Simulate Allocate'}
                </button>
              )}
            </div>
          )}
        </section>

        {/* Optimization Recommendations Panel */}
        <section className="rounded-lg border border-[#272B35] bg-[#14161B] p-5 xl:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">Playstyle Tree Plan</h2>
            <Compass className="h-4 w-4 text-[#C89B54]" aria-hidden="true" />
          </div>

          {!plan ? (
            <div className="mt-8 space-y-4 text-sm text-[#969187]">
              <p>
                Run <strong className="text-[#E6E2D8]">Optimize for Playstyle</strong> to audit dead nodes (such as Critical Strike passives paired with Controlled Destruction), balance Dual Weapon Set I/II points, and pick an endgame Distilled Emotion Amulet Anoint.
              </p>
              <div className="border-t border-[#232730] pt-4 text-xs text-[#A8A297]">
                <p>Current Anoint: <strong className="text-[#DFB46B]">{build.anointName}</strong></p>
                <p className="mt-1">Legend: Brass = Allocated · Blue = Weapon Set II · Crimson = Suggested Refund · Emerald = Suggested Allocate</p>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              <div>
                <p className="text-sm leading-relaxed text-[#D8D3C8]">{plan.summary}</p>
                <p className="mt-1 text-xs text-[#8E897F]">Generated by {plan.providerUsed}</p>
              </div>

              <div className="space-y-3 border-t border-[#232730] pt-4">
                <h3 className="text-xs font-semibold text-[#DFB46B]">Recommended Point Swaps</h3>
                {plan.swaps.map((swap) => {
                  const key = `${swap.refundNodeId}->${swap.allocateNodeId}`;
                  const applied = Boolean(appliedSwaps[key]);
                  return (
                    <div key={key} className="rounded-md bg-[#101217] p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold">
                          <span className="text-[#E05A64]">Refund {swap.refundNodeName}</span>
                          <span className="mx-1.5 text-[#6D717E]">-&gt;</span>
                          <span className="text-[#5CC08C]">Allocate {swap.allocateNodeName}</span>
                        </div>
                        <span className="text-[11px] font-medium text-[#969187] shrink-0">
                          {swap.priority}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#BDB7AB]">{swap.reason}</p>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[#8E897F]">{swap.impactSummary}</span>
                        <button
                          type="button"
                          onClick={() => handleApplySwap(swap)}
                          disabled={applied}
                          className="inline-flex items-center gap-1 rounded border border-[#343946] bg-[#1B1E25] px-2.5 py-1 text-xs font-medium text-[#DFB46B] hover:border-[#C89B54] disabled:border-[#3B9E6D]/50 disabled:text-[#5CC08C] whitespace-nowrap shrink-0"
                        >
                          {applied ? (
                            <>
                              <Check className="h-3.5 w-3.5" /> Applied
                            </>
                          ) : (
                            'Apply Swap'
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Amulet Anoint Recommendation */}
              <div className="border-t border-[#232730] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#DFB46B]">Recommended Amulet Anoint</h3>
                  <button
                    type="button"
                    onClick={handleApplyAnoint}
                    className="text-xs font-medium text-[#E6E2D8] underline decoration-[#C89B54] underline-offset-4 hover:text-[#DFB46B]"
                  >
                    Set as Active Anoint
                  </button>
                </div>
                <p className="mt-1.5 text-sm font-semibold text-[#F3EFE6]">{plan.recommendedAnoint.notable}</p>
                <p className="mt-0.5 text-xs text-[#9CB7DF]">{plan.recommendedAnoint.distilledEmotions}</p>
                <p className="mt-1 text-xs text-[#A8A297]">{plan.recommendedAnoint.reason}</p>
              </div>

              <div className="border-t border-[#232730] pt-4">
                <h3 className="text-xs font-semibold text-[#A8A297]">Dual Weapon Set Strategy</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#CFCBC1]">{plan.weaponSetTip}</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
