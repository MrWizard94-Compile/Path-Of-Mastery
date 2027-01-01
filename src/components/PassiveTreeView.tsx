import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Compass,
  Minus,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AiProviderInfo,
  BuildMetrics,
  CalculationOptions,
  OfficialPassiveTreeBundle,
  PassiveNode,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  TreeSwapRecommendation,
} from '../types/poe2';
import { optimizeTreeInWorker, previewHydratedNodeInWorker } from '../engine/workerClient';
import { MAX_TREE_ZOOM, MIN_TREE_ZOOM, PassiveTreeCanvas } from './PassiveTreeCanvas';
import { FocusTrapModal } from './FocusTrapModal';
import { VaalFrame } from './VaalFrame';

interface PassiveTreeViewProps {
  build: Poe2Build;
  metrics: BuildMetrics;
  calcOptions: CalculationOptions;
  officialTree?: OfficialPassiveTreeBundle | null;
  fxEnabled?: boolean;
  providers: AiProviderInfo[];
  selectedProvider: AiProviderInfo['id'];
  onSelectProvider: (id: AiProviderInfo['id']) => void;
  onUpdatePassives: (nodes: PassiveNode[], anointName?: string) => Promise<void>;
}

function formatSigned(val: number, suffix = ''): string {
  if (val > 0) return `+${val.toLocaleString()}${suffix}`;
  if (val < 0) return `${val.toLocaleString()}${suffix}`;
  return `0${suffix}`;
}

function isWeaponSetRestricted(kind: PassiveNode['kind']): boolean {
  return kind === 'Keystone' || kind === 'Jewel' || kind === 'Start';
}

function pickInitialSelectedNodeId(nodes: PassiveNode[]): string {
  return (
    nodes.find((n) => n.allocated && (n.kind === 'Keystone' || n.kind === 'Notable'))?.id ||
    nodes.find((n) => n.allocated && n.kind === 'Start')?.id ||
    nodes[0]?.id ||
    ''
  );
}

export function PassiveTreeView({
  build,
  metrics,
  calcOptions,
  officialTree = null,
  fxEnabled = true,
  providers,
  selectedProvider,
  onSelectProvider,
  onUpdatePassives,
}: PassiveTreeViewProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(() =>
    pickInitialSelectedNodeId(build.passiveNodes),
  );
  const [weaponSetFilter, setWeaponSetFilter] = useState<'All' | 'Shared' | 'Set I' | 'Set II'>('All');
  const [zoom, setZoom] = useState(() => (build.passiveNodes.length > 2000 ? 0.6 : 1));
  const [resetSignal, setResetSignal] = useState(0);
  const [optimizing, setOptimizing] = useState(false);
  const [plan, setPlan] = useState<TreeOptimizationPlan | null>(null);
  const [appliedSwaps, setAppliedSwaps] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState<PassiveNodePreviewDelta | null>(null);
  const [touchInspectNodeId, setTouchInspectNodeId] = useState<string | null>(null);
  const [touchPreview, setTouchPreview] = useState<PassiveNodePreviewDelta | null>(null);
  const [undoStack, setUndoStack] = useState<PassiveNode[][]>([]);
  const [redoStack, setRedoStack] = useState<PassiveNode[][]>([]);
  const hoverSeqRef = useRef(0);
  const touchSeqRef = useRef(0);
  const latestPassivesRef = useRef<PassiveNode[]>(build.passiveNodes);
  latestPassivesRef.current = build.passiveNodes;

  const [trackedBuildId, setTrackedBuildId] = useState(build.id);
  if (trackedBuildId !== build.id) {
    setTrackedBuildId(build.id);
    setSelectedNodeId(pickInitialSelectedNodeId(build.passiveNodes));
    setPlan(null);
    setAppliedSwaps({});
    setHoverPreview(null);
    setTouchInspectNodeId(null);
    setTouchPreview(null);
    setUndoStack([]);
    setRedoStack([]);
    setError(null);
  }

  const pickerNodes = useMemo(() => {
    const priority = (n: PassiveNode): number => {
      if (n.allocated && n.kind === 'Keystone') return 0;
      if (n.allocated && n.kind === 'Ascendancy') return 1;
      if (n.allocated && n.kind === 'Notable') return 2;
      if (n.allocated) return 3;
      if (n.kind === 'Keystone') return 4;
      if (n.kind === 'Ascendancy') return 5;
      if (n.kind === 'Notable') return 6;
      if (n.kind === 'Jewel') return 7;
      return 8;
    };
    return [...build.passiveNodes].sort((a, b) => priority(a) - priority(b)).slice(0, 320);
  }, [build.passiveNodes]);

  const selectedNode =
    build.passiveNodes.find((n) => n.id === selectedNodeId) || build.passiveNodes[0] || null;
  const touchInspectNode = touchInspectNodeId
    ? build.passiveNodes.find((n) => n.id === touchInspectNodeId) || null
    : null;
  const refundIds = useMemo(() => new Set(plan?.swaps.map((s) => s.refundNodeId) || []), [plan]);
  const allocateIds = useMemo(() => new Set(plan?.swaps.map((s) => s.allocateNodeId) || []), [plan]);

  // Fast <10ms hover preview using already-hydrated Web Worker graph (sends only nodeId + options)
  const handleHoverNode = useCallback(
    (nodeId: string | null) => {
      const seq = ++hoverSeqRef.current;
      if (!nodeId) {
        setHoverPreview(null);
        return;
      }
      previewHydratedNodeInWorker(nodeId, calcOptions)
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
    [calcOptions],
  );

  // Touch (pointer: coarse) tap-to-inspect opens bottom sheet with Worker BFS delta instead of auto-mutating
  const handleTouchInspectNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      setTouchInspectNodeId(nodeId);
      const seq = ++touchSeqRef.current;
      previewHydratedNodeInWorker(nodeId, calcOptions)
        .then((delta) => {
          if (touchSeqRef.current === seq) {
            setTouchPreview(delta);
            setHoverPreview(delta);
          }
        })
        .catch(() => {
          if (touchSeqRef.current === seq) {
            setTouchPreview(null);
          }
        });
    },
    [calcOptions],
  );

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeId(nodeId);
      handleHoverNode(nodeId);
    },
    [handleHoverNode],
  );

  const handleRunOptimizer = async () => {
    setOptimizing(true);
    setError(null);
    try {
      const workerPlan = await optimizeTreeInWorker(build, calcOptions);
      let finalPlan = workerPlan;

      if (selectedProvider !== 'built-in') {
        try {
          const resp = await fetch('/api/ai/narrate-tree', {
            method: 'POST',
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
      setError(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setOptimizing(false);
    }
  };

  const commitPassivesWithHistory = useCallback(
    async (nextNodes: PassiveNode[], anointName?: string) => {
      const snapshot = latestPassivesRef.current.map((n) => ({ ...n }));
      setUndoStack((prev) => [...prev.slice(-39), snapshot]);
      setRedoStack([]);
      await onUpdatePassives(nextNodes, anointName);
    },
    [onUpdatePassives],
  );

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const currentSnapshot = latestPassivesRef.current.map((n) => ({ ...n }));
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-39), currentSnapshot]);
    await onUpdatePassives(previous);
  }, [undoStack, onUpdatePassives]);

  const handleRedo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const nextSnapshot = redoStack[redoStack.length - 1];
    const currentSnapshot = latestPassivesRef.current.map((n) => ({ ...n }));
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-39), currentSnapshot]);
    await onUpdatePassives(nextSnapshot);
  }, [redoStack, onUpdatePassives]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (undoStack.length > 0) {
          e.preventDefault();
          void handleUndo();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (redoStack.length > 0) {
          e.preventDefault();
          void handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, undoStack.length, redoStack.length]);

  // Allocates full BFS shortest path when allocating, or refunds node when allocated
  const handleToggleNode = async (node: PassiveNode, preview?: PassiveNodePreviewDelta | null) => {
    if (node.kind === 'Start') return;
    const activePreview = preview && preview.nodeId === node.id ? preview : null;
    const targetIds = new Set(
      activePreview && activePreview.pathNodeIds.length > 0 ? activePreview.pathNodeIds : [node.id],
    );
    const shouldAllocate = !node.allocated;

    const nextNodes = build.passiveNodes.map((n) => {
      if (!targetIds.has(n.id)) return n;
      // Guardrail #5: Keystones and Jewel sockets can never be Weapon Set I/II specific
      const enforcedWeaponSet = isWeaponSetRestricted(n.kind) ? 'Shared' : n.weaponSet;
      return { ...n, allocated: shouldAllocate, weaponSet: enforcedWeaponSet };
    });
    await commitPassivesWithHistory(nextNodes);
    setTouchInspectNodeId(null);
    setTouchPreview(null);
  };

  const handleSetNodeWeaponSet = async (node: PassiveNode, nextSet: PassiveNode['weaponSet']) => {
    // Guardrail #5: Disallow Weapon Set I/II allocation on Keystones & Jewel sockets
    if (isWeaponSetRestricted(node.kind) && nextSet !== 'Shared') return;
    const nextNodes = build.passiveNodes.map((n) =>
      n.id === node.id ? { ...n, weaponSet: nextSet } : n,
    );
    await commitPassivesWithHistory(nextNodes);
  };

  const handleApplySwap = async (swap: TreeSwapRecommendation) => {
    const nextNodes = build.passiveNodes.map((n) => {
      if (n.id === swap.refundNodeId) return { ...n, allocated: false };
      if (n.id === swap.allocateNodeId) {
        return {
          ...n,
          allocated: true,
          weaponSet: isWeaponSetRestricted(n.kind) ? 'Shared' : n.weaponSet,
        };
      }
      return n;
    });
    await commitPassivesWithHistory(nextNodes);
    setAppliedSwaps((prev) => ({ ...prev, [`${swap.refundNodeId}->${swap.allocateNodeId}`]: true }));
  };

  const handleApplyAnoint = async () => {
    if (!plan) return;
    await onUpdatePassives(build.passiveNodes, plan.recommendedAnoint.notable);
  };

  const activeSelectedPreview =
    selectedNode && hoverPreview && hoverPreview.nodeId === selectedNode.id ? hoverPreview : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl">
          <h1 className="font-display text-2xl font-bold text-[#F3EFE6]">Passive Skill Tree &amp; Optimizer</h1>
          <p className="mt-1 text-sm text-[#969187]">
            3-tier LOD Canvas viewport for <span className="text-[#DFB46B]">{build.characterName}</span> ({build.passiveNodes.length.toLocaleString()} nodes
            {officialTree
              ? ` · PoE 2 ${officialTree.patchVersion} (${officialTree.shortSha})`
              : ''}
            ) · Hover or tap any node for off-thread Web Worker BFS shortest-path deltas.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5 lg:flex-nowrap">
          <select
            aria-label="Tree Optimization AI Provider"
            value={selectedProvider}
            onChange={(e) => onSelectProvider(e.target.value as AiProviderInfo['id'])}
            className="min-h-[44px] rounded-md border border-[#5C6275] bg-[#14161B] px-3 py-2 text-xs text-[#E6E2D8] focus:border-[#DFB46B] focus:outline-none"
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
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {optimizing ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            {optimizing ? 'Optimizing...' : 'Optimize for Playstyle'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-[#F09199]">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Interactive Canvas Constellation */}
        <VaalFrame as="section" tone="cyan" className="xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252A38] px-4 py-3">
            <div className="flex items-center gap-1 rounded-md border border-[#494E5A] bg-[#0D0E11] p-1">
              {(['All', 'Shared', 'Set I', 'Set II'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setWeaponSetFilter(tab)}
                  className={`min-h-[36px] rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    weaponSetFilter === tab
                      ? 'bg-[#222630] text-[#F3EFE6]'
                      : 'text-[#A8A297] hover:text-[#E6E2D8]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Accessible 44x44px Undo/Redo + Zoom Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="tree-undo-btn"
                title="Undo passive change (Ctrl+Z)"
                aria-label="Undo passive allocation"
                disabled={undoStack.length === 0}
                onClick={() => void handleUndo()}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] bg-[#1B1E25] text-[#E6E2D8] hover:border-[#DFB46B] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                data-testid="tree-redo-btn"
                title="Redo passive change (Ctrl+Y)"
                aria-label="Redo passive allocation"
                disabled={redoStack.length === 0}
                onClick={() => void handleRedo()}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] bg-[#1B1E25] text-[#E6E2D8] hover:border-[#DFB46B] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Zoom out passive tree"
                onClick={() =>
                  setZoom((z) =>
                    Math.max(MIN_TREE_ZOOM, Math.round((z - (z <= 0.45 ? 0.08 : 0.15)) * 100) / 100),
                  )
                }
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] bg-[#1B1E25] text-[#E6E2D8] hover:border-[#DFB46B]"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="w-12 text-center font-mono text-xs text-[#CFCBC1] tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in passive tree"
                onClick={() =>
                  setZoom((z) =>
                    Math.min(MAX_TREE_ZOOM, Math.round((z + (z < 0.45 ? 0.08 : 0.15)) * 100) / 100),
                  )
                }
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] bg-[#1B1E25] text-[#E6E2D8] hover:border-[#DFB46B]"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Reset passive tree view"
                onClick={() => {
                  setZoom(build.passiveNodes.length > 2000 ? 0.6 : 1);
                  setResetSignal((s) => s + 1);
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] bg-[#1B1E25] text-[#E6E2D8] hover:border-[#DFB46B]"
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
                No Passive Tree Nodes Imported
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-[#969187]">
                This build import did not include passive node coordinates or definitions. Include a{' '}
                <span className="font-mono text-[#CFCBC1]">passives</span> or{' '}
                <span className="font-mono text-[#CFCBC1]">passiveNodes</span> array in your BuildPlanner JSON to inspect, pan/zoom on Canvas, and preview node deltas in the Web Worker.
              </p>
            </div>
          ) : (
            <PassiveTreeCanvas
              characterName={build.characterName}
              nodes={build.passiveNodes}
              arcs={officialTree?.arcs}
              selectedNodeId={selectedNode?.id || ''}
              weaponSetFilter={weaponSetFilter}
              calculationMode={calcOptions.mode}
              fxEnabled={fxEnabled}
              refundIds={refundIds}
              allocateIds={allocateIds}
              zoom={zoom}
              resetSignal={resetSignal}
              hoverPreview={hoverPreview}
              onZoomChange={setZoom}
              onSelectNode={handleSelectNode}
              onTouchInspectNode={handleTouchInspectNode}
              onHoverNode={handleHoverNode}
            />
          )}

          {/* Accessible Keyboard Node Selector + Selected Node Inspector Bar */}
          {selectedNode && (
            <div className="space-y-3 border-t border-[#272B35] bg-[#101217] px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="keyboard-node-picker" className="text-xs font-medium text-[#A8A297]">
                  Jump / Inspect Node (Keyboard)
                </label>
                <select
                  id="keyboard-node-picker"
                  data-testid="keyboard-node-picker"
                  value={selectedNode.id}
                  onChange={(e) => handleSelectNode(e.target.value)}
                  className="min-h-[40px] max-w-full rounded-md border border-[#5C6275] bg-[#0D0E11] px-2.5 py-1.5 text-xs text-[#E6E2D8] focus:border-[#DFB46B] focus:outline-none sm:max-w-xs"
                >
                  {pickerNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.ascendancyName ? `${n.ascendancyName} ` : ''}{n.kind} · {n.allocated ? 'Allocated' : 'Unallocated'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-3 border-t border-[#232730] pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-semibold text-[#F3EFE6]">{selectedNode.name}</span>
                    <span className="text-xs text-[#969187]">
                      {selectedNode.ascendancyName ? `${selectedNode.ascendancyName} · ` : ''}
                      {selectedNode.kind} · #{selectedNode.id} · {selectedNode.weaponSet} · {selectedNode.pointCost} pts ·{' '}
                      {selectedNode.allocated ? 'Allocated' : 'Unallocated'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#CFCBC1]">
                    {selectedNode.stats.length > 0 ? selectedNode.stats.join(' · ') : 'Tree hub / Jewel socket'}
                  </p>
                  {selectedNode.recipe && selectedNode.recipe.length > 0 && (
                    <p className="mt-1 text-[11px] text-[#9CB7DF]">
                      <span className="font-semibold text-[#DFB46B]">Anoint Recipe:</span>{' '}
                      {selectedNode.recipe.join(' + ')}
                    </p>
                  )}
                  {isWeaponSetRestricted(selectedNode.kind) && selectedNode.kind !== 'Start' && (
                    <p className="mt-1 text-[11px] text-[#DFB46B]">
                      PoE 2 Rule: {selectedNode.kind} nodes cannot use Weapon Set I/II points (Shared only).
                    </p>
                  )}
                </div>

                {selectedNode.kind !== 'Start' && (
                  <div className="flex flex-wrap items-center gap-2">
                    {!isWeaponSetRestricted(selectedNode.kind) && (
                      <select
                        aria-label={`Weapon set assignment for ${selectedNode.name}`}
                        value={selectedNode.weaponSet}
                        onChange={(e) =>
                          handleSetNodeWeaponSet(
                            selectedNode,
                            e.target.value as PassiveNode['weaponSet'],
                          )
                        }
                        className="min-h-[40px] rounded-md border border-[#5C6275] bg-[#0D0E11] px-2.5 py-1.5 text-xs text-[#E6E2D8]"
                      >
                        <option value="Shared">Shared</option>
                        <option value="Set I">Set I</option>
                        <option value="Set II">Set II</option>
                      </select>
                    )}

                    <button
                      type="button"
                      data-testid="toggle-selected-node-btn"
                      onClick={() => handleToggleNode(selectedNode, activeSelectedPreview)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#5C6275] bg-[#1B1E25] px-3.5 py-2 text-xs font-medium text-[#E6E2D8] hover:border-[#DFB46B] whitespace-nowrap shrink-0"
                    >
                      {selectedNode.allocated ? (
                        <>
                          <Minus className="h-3.5 w-3.5 text-[#F09199]" aria-hidden="true" />
                          Simulate Refund
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5 text-[#5CC08C]" aria-hidden="true" />
                          {activeSelectedPreview && activeSelectedPreview.pathNodeIds.length > 1
                            ? `Allocate Path (${activeSelectedPreview.pathPointCost} pts)`
                            : 'Simulate Allocate'}
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </VaalFrame>

        {/* Optimization Recommendations Panel */}
        <VaalFrame as="section" tone="gold" className="xl:col-span-5" contentClassName="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">Playstyle Tree Plan</h2>
            <Compass className="h-4 w-4 text-[#F0C165]" aria-hidden="true" />
          </div>

          {!plan ? (
            <div className="mt-8 space-y-4 text-sm text-[#A5ACBE]">
              <p>
                Run <strong className="text-[#F3EFE6]">Optimize for Playstyle</strong> to audit dead nodes (such as Critical Strike passives paired with Controlled Destruction), balance Dual Weapon Set I/II points, and pick an endgame Distilled Emotion Amulet Anoint — computed client-side in a Web Worker.
              </p>
              <div className="border-t border-[#252A38] pt-4 text-xs text-[#A8B0C2]">
                <p>
                  Current Anoint: <strong className="text-[#F0C165]">{build.anointName || 'None'}</strong>
                </p>
                <p className="mt-1.5 leading-relaxed">
                  Legend: <span className="text-[#F0C165]">Vaal Gold</span> = Shared ·{' '}
                  <span className="text-[#FB923C]">Ember Amber</span> = Set I ·{' '}
                  <span className="text-[#22D3EE]">Verisium Cyan</span> = Set II ·{' '}
                  <span className="text-[#F43F5E]">Crimson</span> = Refund ·{' '}
                  <span className="text-[#34D399]">Emerald</span> = Allocate / BFS Pulse
                </p>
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
                    <div key={key} className="rounded-md border border-[#2D323E] bg-[#101217] p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold">
                          <span className="text-[#F09199]">− Refund {swap.refundNodeName}</span>
                          <span className="mx-1.5 text-[#6D717E]">-&gt;</span>
                          <span className="text-[#5CC08C]">+ Allocate {swap.allocateNodeName}</span>
                        </div>
                        <span className="text-[11px] font-medium text-[#969187] shrink-0">
                          {swap.priority}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#BDB7AB]">{swap.reason}</p>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[#969187]">{swap.impactSummary}</span>
                        <button
                          type="button"
                          onClick={() => handleApplySwap(swap)}
                          disabled={applied}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded border border-[#5C6275] bg-[#1B1E25] px-3 py-1.5 text-xs font-medium text-[#DFB46B] hover:border-[#DFB46B] disabled:border-[#3B9E6D]/60 disabled:text-[#5CC08C] whitespace-nowrap shrink-0"
                        >
                          {applied ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Applied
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
                    className="min-h-[36px] text-xs font-medium text-[#E6E2D8] underline decoration-[#C89B54] underline-offset-4 hover:text-[#DFB46B]"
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
        </VaalFrame>
      </div>

      {/* Coarse-Pointer Touch Inspect Bottom Sheet (Separates Tap-to-Inspect from Allocate/Refund) */}
      <FocusTrapModal
        open={Boolean(touchInspectNode)}
        labelledBy="touch-inspect-node-title"
        onClose={() => {
          setTouchInspectNodeId(null);
          setTouchPreview(null);
        }}
        variant="sheet"
        maxWidthClass="max-w-lg"
      >
        {touchInspectNode && (
          <div data-testid="touch-inspect-sheet" className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="touch-inspect-node-title" className="font-display text-lg font-bold text-[#F3EFE6]">
                  {touchInspectNode.name}
                </h2>
                <p className="mt-0.5 text-xs text-[#A8A297]">
                  {touchInspectNode.kind} · {touchInspectNode.weaponSet} ·{' '}
                  {touchInspectNode.allocated ? 'Allocated' : 'Unallocated'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close node inspector sheet"
                onClick={() => {
                  setTouchInspectNodeId(null);
                  setTouchPreview(null);
                }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] text-[#CFCBC1]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ul className="mt-3 space-y-1 text-xs text-[#DFDBD2]">
              {touchInspectNode.stats.map((s, idx) => (
                <li key={idx}>• {s}</li>
              ))}
            </ul>

            {touchInspectNode.recipe && touchInspectNode.recipe.length > 0 && (
              <p className="mt-2.5 text-[11px] text-[#9CB7DF]">
                <span className="font-semibold text-[#DFB46B]">Anoint Recipe:</span>{' '}
                {touchInspectNode.recipe.join(' + ')}
              </p>
            )}

            {touchPreview && (
              <div className="mt-4 rounded-md border border-[#2D323E] bg-[#101217] p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#969187]">
                  {touchPreview.action === 'allocate'
                    ? `Shortest Path: ${touchPreview.pathNodeIds.length} node(s) · ${touchPreview.pathPointCost} pts`
                    : `Refund Impact (${touchPreview.pathPointCost} pts)`}
                </div>
                <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs tabular-nums">
                  {calcOptions.mode === 'projected' && touchPreview.dpsDeltaPct !== null && (
                    <span className={touchPreview.dpsDeltaPct >= 0 ? 'text-[#5CC08C]' : 'text-[#F09199]'}>
                      {formatSigned(touchPreview.dpsDeltaPct, '%')} Proj. DPS
                    </span>
                  )}
                  {calcOptions.mode === 'projected' && touchPreview.ehpDelta !== null ? (
                    <span className={touchPreview.ehpDelta >= 0 ? 'text-[#5CC08C]' : 'text-[#F09199]'}>
                      {formatSigned(touchPreview.ehpDelta)} Proj. EHP
                    </span>
                  ) : (
                    <span className={touchPreview.physPoolDelta >= 0 ? 'text-[#5CC08C]' : 'text-[#F09199]'}>
                      {formatSigned(touchPreview.physPoolDelta)} Raw Pool
                    </span>
                  )}
                  {touchPreview.lifeDelta !== 0 && (
                    <span className={touchPreview.lifeDelta > 0 ? 'text-[#5CC08C]' : 'text-[#F09199]'}>
                      {formatSigned(touchPreview.lifeDelta)} Life
                    </span>
                  )}
                  {touchPreview.esDelta !== 0 && (
                    <span className={touchPreview.esDelta > 0 ? 'text-[#5CC08C]' : 'text-[#F09199]'}>
                      {formatSigned(touchPreview.esDelta)} ES
                    </span>
                  )}
                  {touchPreview.spiritDelta !== 0 && (
                    <span className="text-[#DFB46B]">{formatSigned(touchPreview.spiritDelta)} Spirit</span>
                  )}
                </div>
              </div>
            )}

            {touchInspectNode.kind !== 'Start' && (
              <div className="mt-4 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setTouchInspectNodeId(null);
                    setTouchPreview(null);
                  }}
                  className="min-h-[44px] rounded-md border border-[#5C6275] px-4 py-2 text-xs font-medium text-[#CFCBC1]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="touch-sheet-confirm-btn"
                  onClick={() => handleToggleNode(touchInspectNode, touchPreview)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] hover:bg-[#DFB46B]"
                >
                  {touchInspectNode.allocated ? 'Refund Node' : 'Allocate Path'}
                </button>
              </div>
            )}
          </div>
        )}
      </FocusTrapModal>
    </div>
  );
}
