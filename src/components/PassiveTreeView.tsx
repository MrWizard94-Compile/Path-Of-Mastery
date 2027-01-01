import { useCallback, useMemo, useRef, useState } from 'react';
import { Check, Compass, RefreshCw, RotateCcw, Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  AiProviderInfo,
  BuildMetrics,
  PassiveNode,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  TreeSwapRecommendation,
} from '../types/poe2';
import { optimizeTreeInWorker, previewPassiveNodeInWorker } from '../engine/workerClient';
import { PassiveTreeCanvas } from './PassiveTreeCanvas';

interface PassiveTreeViewProps {
  build: Poe2Build;
  metrics: BuildMetrics;
  providers: AiProviderInfo[];
  selectedProvider: AiProviderInfo['id'];
  onSelectProvider: (id: AiProviderInfo['id']) => void;
  onUpdatePassives: (nodes: PassiveNode[], anointName?: string) => Promise<void>;
}

export function PassiveTreeView({
  build,
  metrics,
  providers,
  selectedProvider,
  onSelectProvider,
  onUpdatePassives,
}: PassiveTreeViewProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(build.passiveNodes[0]?.id || '');
  const [weaponSetFilter, setWeaponSetFilter] = useState<'All' | 'Shared' | 'Set I' | 'Set II' | 'Set III'>('All');
  const [zoom, setZoom] = useState(1);
  const [resetSignal, setResetSignal] = useState(0);
  const [optimizing, setOptimizing] = useState(false);
  const [plan, setPlan] = useState<TreeOptimizationPlan | null>(null);
  const [appliedSwaps, setAppliedSwaps] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState<PassiveNodePreviewDelta | null>(null);
  const hoverSeqRef = useRef(0);

  const [trackedBuildId, setTrackedBuildId] = useState(build.id);
  if (trackedBuildId !== build.id) {
    setTrackedBuildId(build.id);
    setSelectedNodeId(build.passiveNodes[0]?.id || '');
    setPlan(null);
    setAppliedSwaps({});
    setHoverPreview(null);
    setError(null);
  }

  const selectedNode = build.passiveNodes.find((n) => n.id === selectedNodeId) || build.passiveNodes[0] || null;
  const refundIds = useMemo(() => new Set(plan?.swaps.map((s) => s.refundNodeId) || []), [plan]);
  const allocateIds = useMemo(() => new Set(plan?.swaps.map((s) => s.allocateNodeId) || []), [plan]);

  // Hover preview executes 100% off-thread in the Web Worker so Canvas never stutters
  const handleHoverNode = useCallback(
    (nodeId: string | null) => {
      const seq = ++hoverSeqRef.current;
      if (!nodeId) {
        setHoverPreview(null);
        return;
      }
      previewPassiveNodeInWorker(build, nodeId)
        .then((delta) => {
          if (hoverSeqRef.current === seq) {
            setHoverPreview(delta);
          }
        })
        .catch(() => {
          if (hoverSeqRef.current === seq) {
            setHoverPreview(null);
          }
        });
    },
    [build],
  );

  // Tree optimization computes 100% client-side in Web Worker; external AI subscription is only called for optional prose summary
  const handleRunOptimizer = async () => {
    setOptimizing(true);
    setError(null);
    try {
      const workerPlan = await optimizeTreeInWorker(build);
      let finalPlan = workerPlan;

      if (selectedProvider !== 'built-in') {
        try {
          const resp = await fetch('/api/ai/narrate-tree', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              build,
              metrics,
              swaps: workerPlan.swaps,
              providerId: selectedProvider,
            }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { summary?: string; providerUsed?: string };
            if (data.summary) {
              finalPlan = {
                ...workerPlan,
                summary: data.summary,
                providerUsed: data.providerUsed || workerPlan.providerUsed,
              };
            }
          }
        } catch {
          // Keep client-computed Web Worker summary
        }
      }

      setPlan(finalPlan);
      setAppliedSwaps({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Allocation audit failed.');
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
    if (!plan?.recommendedAnoint) return;
    await onUpdatePassives(build.passiveNodes, plan.recommendedAnoint.notable);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <h1 className="font-display text-2xl font-bold text-[#F3EFE6]">Passive Skill Tree</h1>
          <p className="mt-1 text-sm text-[#969187]">
            Pinned 1.0.1 tree for <span className="text-[#DFB46B]">{build.characterName}</span>.
            Hover a resolved node for life, Energy Shield, Spirit, and resistance changes. Skill DPS is not calculated.
            {metrics.unresolvedPassives > 0
              ? ` ${metrics.unresolvedPassives} hashes are not in this tree.`
              : ''}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5 lg:flex-nowrap">
          <select
            aria-label="Allocation audit narrator"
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
            disabled={optimizing || build.passiveNodes.length === 0}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {optimizing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {optimizing ? 'Auditing...' : 'Audit allocation'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-[#E05A64]">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Interactive Canvas Constellation */}
        <section className="rounded-lg border border-[#272B35] bg-[#14161B] xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272B35] px-4 py-3">
            <div className="flex items-center gap-1 rounded-md bg-[#0D0E11] p-1">
              {(['All', 'Shared', 'Set I', 'Set II', 'Set III'] as const).map((tab) => (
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
                onClick={() => setZoom((z) => Math.max(0.45, Math.round((z - 0.15) * 100) / 100))}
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
                onClick={() => setZoom((z) => Math.min(2.4, Math.round((z + 0.15) * 100) / 100))}
                className="rounded border border-[#2B2F3B] p-1.5 text-[#A8A297] hover:text-[#F3EFE6]"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Reset passive tree view"
                onClick={() => {
                  setZoom(1);
                  setResetSignal((s) => s + 1);
                }}
                className="rounded border border-[#2B2F3B] p-1.5 text-[#A8A297] hover:text-[#F3EFE6]"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>

          {build.passiveNodes.length === 0 ? (
            <div
              data-testid="passive-tree-empty"
              className="flex h-[440px] flex-col items-center justify-center bg-[#0C0D11] px-6 text-center"
            >
              <Compass className="h-9 w-9 text-[#525663]" aria-hidden="true" />
              <h2 className="mt-3 font-display text-lg font-semibold text-[#E6E2D8]">
                Tree data not loaded
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-[#969187]">
                This build has no resolved passive nodes
                {build.passiveAllocation && build.passiveAllocation.unresolvedHashes.length > 0
                  ? ` (${build.passiveAllocation.unresolvedHashes.length} hashes are not in the pinned 1.0.1 tree)`
                  : ''}
                . Sync a character or import JSON with <span className="font-mono text-[#CFCBC1]">passives.hashes</span>.
                An empty canvas is not an optimizable tree.
              </p>
            </div>
          ) : (
            <PassiveTreeCanvas
              characterName={build.characterName}
              nodes={build.passiveNodes}
              selectedNodeId={selectedNode?.id || ''}
              weaponSetFilter={weaponSetFilter}
              refundIds={refundIds}
              allocateIds={allocateIds}
              zoom={zoom}
              resetSignal={resetSignal}
              hoverPreview={hoverPreview}
              onZoomChange={setZoom}
              onSelectNode={setSelectedNodeId}
              onHoverNode={handleHoverNode}
            />
          )}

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
            <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">Allocation audit</h2>
            <Compass className="h-4 w-4 text-[#C89B54]" aria-hidden="true" />
          </div>

          {!plan ? (
            <div className="mt-8 space-y-4 text-sm text-[#969187]">
              <p>
                Run <strong className="text-[#E6E2D8]">Audit allocation</strong> to count resolved points on the pinned tree.
                This does not invent refunds, new nodes, or an anoint recipe.
              </p>
              <div className="border-t border-[#232730] pt-4 text-xs text-[#A8A297]">
                <p>Saved anoint: <strong className="text-[#DFB46B]">{build.anointName || 'None'}</strong>. A new anoint is not recommended.</p>
                <p className="mt-1">Legend: Brass = Allocated · Blue = Set II · Violet = Set III</p>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              <div>
                <p className="text-sm leading-relaxed text-[#D8D3C8]">{plan.summary}</p>
                <p className="mt-1 text-xs text-[#8E897F]">Generated by {plan.providerUsed}</p>
              </div>

              <div className="space-y-3 border-t border-[#232730] pt-4">
                <h3 className="text-xs font-semibold text-[#DFB46B]">Point swaps</h3>
                {plan.swaps.length === 0 && (
                  <p className="text-xs text-[#A8A297]">No swaps. This audit does not invent a respec.</p>
                )}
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

              {plan.recommendedAnoint && (
              <div className="border-t border-[#232730] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#DFB46B]">Saved anoint note</h3>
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
              )}

              <div className="border-t border-[#232730] pt-4">
                <h3 className="text-xs font-semibold text-[#A8A297]">Weapon-set points</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#CFCBC1]">{plan.weaponSetTip}</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
