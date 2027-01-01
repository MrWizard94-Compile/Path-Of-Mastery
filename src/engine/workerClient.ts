import type {
  BuildMetrics,
  CalculationOptions,
  ItemSlot,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  UpgradeEvaluation,
} from '../types/poe2';
import type { WorkerRequest, WorkerResponse } from './math.worker';
import {
  buildPassiveTreeGraph,
  computeBuildMetrics,
  generateBuiltInChatAdvice,
  generateTreeOptimizationPlan,
  previewPassiveNodeToggle,
  type PassiveTreeGraph,
} from '../lib/buildEngine';
import { evaluateItemUpgrade, parsePoe2ClipboardItem } from '../lib/itemParser';
import { normalizeCalculationOptions } from '../lib/stats';

type PendingResolver = {
  payload: WorkerPayload;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
};

type WorkerPayload = WorkerRequest extends infer R
  ? R extends WorkerRequest
    ? Omit<R, 'id'>
    : never
  : never;

const MAX_WORKER_RECOVERIES = 3;

let workerInstance: Worker | null = null;
let workerDisabled = false;
let recoveryCount = 0;
let nextRequestId = 1;
const pending = new Map<number, PendingResolver>();

// Last hydrated state for automatic re-hydration on worker.onerror recovery & pure fallback
let lastHydratedBuild: Poe2Build | null = null;
let lastHydratedOptions: CalculationOptions = normalizeCalculationOptions();
let fallbackGraph: PassiveTreeGraph | null = null;
let fallbackBaseMetrics: BuildMetrics | null = null;

function executePureFallback(payload: WorkerPayload): unknown {
  switch (payload.type) {
    case 'HYDRATE_BUILD': {
      lastHydratedBuild = payload.build;
      lastHydratedOptions = normalizeCalculationOptions(payload.options);
      fallbackGraph = buildPassiveTreeGraph(payload.build.passiveNodes);
      fallbackBaseMetrics = computeBuildMetrics(payload.build, lastHydratedOptions);
      return fallbackBaseMetrics;
    }
    case 'PREVIEW_HYDRATED_NODE': {
      if (!lastHydratedBuild) return null;
      if (!fallbackGraph) fallbackGraph = buildPassiveTreeGraph(lastHydratedBuild.passiveNodes);
      const opts = payload.options ? normalizeCalculationOptions(payload.options) : lastHydratedOptions;
      return previewPassiveNodeToggle(
        lastHydratedBuild,
        payload.nodeId,
        opts,
        fallbackGraph,
        fallbackBaseMetrics ?? undefined,
      );
    }
    case 'COMPUTE_METRICS':
      return computeBuildMetrics(payload.build, payload.options);
    case 'PREVIEW_NODE_TOGGLE':
      return previewPassiveNodeToggle(payload.build, payload.nodeId, payload.options);
    case 'EVALUATE_ITEM': {
      const parsed = parsePoe2ClipboardItem(payload.rawItemText, payload.targetSlot);
      const metrics = computeBuildMetrics(payload.build, payload.options);
      const evaluation = evaluateItemUpgrade(payload.build, metrics, parsed, payload.targetSlot, payload.options);
      const article = evaluation.verdict === 'Upgrade' ? 'an' : 'a';
      const aiNarrative =
        evaluation.calculationMode === 'strict'
          ? `Strict Verified comparison for **${evaluation.candidate.name}** against ${evaluation.current?.name || 'an empty slot'}: ${evaluation.highlights[0]} ${evaluation.warnings[0] ? `Watch out: ${evaluation.warnings[0]}` : ''} Recommended socket: ${evaluation.runeRecommendation}`
          : `Based on your **${payload.build.playstyle.archetype}** setup (${payload.build.playstyle.contentFocus}), **${evaluation.candidate.name}** is ${article} **${evaluation.verdict}** over ${evaluation.current?.name || 'an empty slot'}. ${evaluation.highlights[0]} ${evaluation.warnings[0] ? `Watch out: ${evaluation.warnings[0]}` : ''} Recommended socket: ${evaluation.runeRecommendation}`;
      return {
        ...evaluation,
        aiNarrative,
        providerUsed: 'Path Of Mastery Built-in Theorycraft Engine',
      };
    }
    case 'OPTIMIZE_TREE': {
      const metrics = computeBuildMetrics(payload.build, payload.options);
      return generateTreeOptimizationPlan(payload.build, metrics);
    }
    case 'BUILT_IN_CHAT': {
      const metrics = computeBuildMetrics(payload.build, payload.options);
      return generateBuiltInChatAdvice(payload.build, metrics, payload.message);
    }
  }
}

function spawnWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') return null;
  try {
    const instance = new Worker(new URL('./math.worker.ts', import.meta.url), { type: 'module' });
    instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      recoveryCount = 0; // Reset consecutive crash counter on healthy response
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error));
      }
    };
    instance.onerror = () => {
      instance.terminate();
      workerInstance = null;
      recoveryCount += 1;

      const orphaned = Array.from(pending.entries());
      pending.clear();

      if (recoveryCount <= MAX_WORKER_RECOVERIES) {
        // Automatic worker.onerror recovery: respawn fresh Worker & re-hydrate cached build
        const recovered = spawnWorker();
        if (recovered && lastHydratedBuild) {
          const rehydrateId = nextRequestId++;
          recovered.postMessage({
            id: rehydrateId,
            type: 'HYDRATE_BUILD',
            build: lastHydratedBuild,
            options: lastHydratedOptions,
          } satisfies WorkerRequest);
        }
        for (const [, entry] of orphaned) {
          if (recovered) {
            const retryId = nextRequestId++;
            pending.set(retryId, entry);
            recovered.postMessage({ ...entry.payload, id: retryId } as WorkerRequest);
          } else {
            try {
              entry.resolve(executePureFallback(entry.payload));
            } catch (e) {
              entry.reject(e instanceof Error ? e : new Error('Calculation failed.'));
            }
          }
        }
      } else {
        workerDisabled = true;
        for (const [, entry] of orphaned) {
          try {
            entry.resolve(executePureFallback(entry.payload));
          } catch (e) {
            entry.reject(e instanceof Error ? e : new Error('Calculation failed.'));
          }
        }
      }
    };
    workerInstance = instance;
    return instance;
  } catch {
    workerDisabled = true;
    workerInstance = null;
    return null;
  }
}

function getWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') return null;
  return workerInstance ?? spawnWorker();
}

function dispatchWorker<T>(payload: WorkerPayload): Promise<T> {
  if (payload.type === 'HYDRATE_BUILD') {
    lastHydratedBuild = payload.build;
    lastHydratedOptions = normalizeCalculationOptions(payload.options);
    fallbackGraph = null;
    fallbackBaseMetrics = null;
  }

  const worker = getWorker();
  if (!worker) {
    try {
      return Promise.resolve(executePureFallback(payload) as T);
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error('Calculation failed.'));
    }
  }
  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { payload, resolve: resolve as (v: unknown) => void, reject });
    try {
      worker.postMessage({ ...payload, id } as WorkerRequest);
    } catch {
      pending.delete(id);
      workerDisabled = true;
      try {
        resolve(executePureFallback(payload) as T);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Calculation failed.'));
      }
    }
  });
}

/**
 * Hydrates the active build + passive tree graph into the Web Worker once and returns computed metrics.
 */
export function hydrateBuildInWorker(
  build: Poe2Build,
  options?: Partial<CalculationOptions>,
): Promise<BuildMetrics> {
  return dispatchWorker<BuildMetrics>({ type: 'HYDRATE_BUILD', build, options });
}

/**
 * Sends ONLY a tiny nodeId diff to the hydrated Web Worker for < 10ms multi-node shortest-path BFS hover preview.
 */
export function previewHydratedNodeInWorker(
  nodeId: string,
  options?: Partial<CalculationOptions>,
): Promise<PassiveNodePreviewDelta | null> {
  return dispatchWorker<PassiveNodePreviewDelta | null>({
    type: 'PREVIEW_HYDRATED_NODE',
    nodeId,
    options,
  });
}

export function computeMetricsInWorker(
  build: Poe2Build,
  options?: Partial<CalculationOptions>,
): Promise<BuildMetrics> {
  return dispatchWorker<BuildMetrics>({ type: 'COMPUTE_METRICS', build, options });
}

export function previewPassiveNodeInWorker(
  build: Poe2Build,
  nodeId: string,
  options?: Partial<CalculationOptions>,
): Promise<PassiveNodePreviewDelta | null> {
  return dispatchWorker<PassiveNodePreviewDelta | null>({
    type: 'PREVIEW_NODE_TOGGLE',
    build,
    nodeId,
    options,
  });
}

export function evaluateItemInWorker(
  build: Poe2Build,
  rawItemText: string,
  targetSlot?: ItemSlot,
  options?: Partial<CalculationOptions>,
): Promise<UpgradeEvaluation> {
  return dispatchWorker<UpgradeEvaluation>({
    type: 'EVALUATE_ITEM',
    build,
    rawItemText,
    targetSlot,
    options,
  });
}

export function optimizeTreeInWorker(
  build: Poe2Build,
  options?: Partial<CalculationOptions>,
): Promise<TreeOptimizationPlan> {
  return dispatchWorker<TreeOptimizationPlan>({ type: 'OPTIMIZE_TREE', build, options });
}

export function generateBuiltInChatInWorker(
  build: Poe2Build,
  message: string,
  options?: Partial<CalculationOptions>,
): Promise<string> {
  return dispatchWorker<string>({ type: 'BUILT_IN_CHAT', build, message, options });
}
