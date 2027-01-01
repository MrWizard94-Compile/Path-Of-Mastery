import type {
  BuildMetrics,
  ItemSlot,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  UpgradeEvaluation,
} from '../types/poe2';
import type { WorkerRequest, WorkerResponse } from './math.worker';
import {
  computeBuildMetrics,
  generateBuiltInChatAdvice,
  generateTreeOptimizationPlan,
  previewPassiveNodeToggle,
} from '../lib/buildEngine';
import { evaluateItemUpgrade, parsePoe2ClipboardItem } from '../lib/itemParser';

type PendingResolver = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
};

type WorkerPayload = WorkerRequest extends infer R
  ? R extends WorkerRequest
    ? Omit<R, 'id'>
    : never
  : never;

let workerInstance: Worker | null = null;
let workerDisabled = false;
let nextRequestId = 1;
const pending = new Map<number, PendingResolver>();

function executePureFallback(payload: WorkerPayload): unknown {
  switch (payload.type) {
    case 'COMPUTE_METRICS':
      return computeBuildMetrics(payload.build);
    case 'PREVIEW_NODE_TOGGLE':
      return previewPassiveNodeToggle(payload.build, payload.nodeId);
    case 'EVALUATE_ITEM': {
      const parsed = parsePoe2ClipboardItem(payload.rawItemText, payload.targetSlot);
      const metrics = computeBuildMetrics(payload.build);
      const evaluation = evaluateItemUpgrade(payload.build, metrics, parsed, payload.targetSlot);
      const article = evaluation.verdict === 'Upgrade' ? 'an' : 'a';
      const aiNarrative = `Based on your **${payload.build.playstyle.archetype}** setup (${payload.build.playstyle.contentFocus}), **${evaluation.candidate.name}** is ${article} **${evaluation.verdict}** over ${evaluation.current?.name || 'an empty slot'}. ${evaluation.highlights[0]} ${evaluation.warnings[0] ? `Watch out: ${evaluation.warnings[0]}` : ''} Recommended socket: ${evaluation.runeRecommendation}`;
      return {
        ...evaluation,
        aiNarrative,
        providerUsed: 'Path Of Mastery Built-in Theorycraft Engine',
      };
    }
    case 'OPTIMIZE_TREE': {
      const metrics = computeBuildMetrics(payload.build);
      return generateTreeOptimizationPlan(payload.build, metrics);
    }
    case 'BUILT_IN_CHAT': {
      const metrics = computeBuildMetrics(payload.build);
      return generateBuiltInChatAdvice(payload.build, metrics, payload.message);
    }
  }
}

function getWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./math.worker.ts', import.meta.url), { type: 'module' });
      workerInstance.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data;
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error));
        }
      };
      workerInstance.onerror = (err) => {
        workerDisabled = true;
        for (const [id, entry] of pending.entries()) {
          pending.delete(id);
          entry.reject(new Error(err.message || 'Math Web Worker error'));
        }
        workerInstance?.terminate();
        workerInstance = null;
      };
    } catch {
      workerDisabled = true;
      workerInstance = null;
      return null;
    }
  }
  return workerInstance;
}

function dispatchWorker<T>(payload: WorkerPayload): Promise<T> {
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
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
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
  }).catch((err) => {
    // If the worker crashed at runtime (e.g., restricted sandbox), seamlessly fall back once
    if (workerDisabled) {
      return executePureFallback(payload) as T;
    }
    throw err;
  });
}

export function computeMetricsInWorker(build: Poe2Build): Promise<BuildMetrics> {
  return dispatchWorker<BuildMetrics>({ type: 'COMPUTE_METRICS', build });
}

export function previewPassiveNodeInWorker(
  build: Poe2Build,
  nodeId: string,
): Promise<PassiveNodePreviewDelta | null> {
  return dispatchWorker<PassiveNodePreviewDelta | null>({
    type: 'PREVIEW_NODE_TOGGLE',
    build,
    nodeId,
  });
}

export function evaluateItemInWorker(
  build: Poe2Build,
  rawItemText: string,
  targetSlot?: ItemSlot,
): Promise<UpgradeEvaluation> {
  return dispatchWorker<UpgradeEvaluation>({
    type: 'EVALUATE_ITEM',
    build,
    rawItemText,
    targetSlot,
  });
}

export function optimizeTreeInWorker(build: Poe2Build): Promise<TreeOptimizationPlan> {
  return dispatchWorker<TreeOptimizationPlan>({ type: 'OPTIMIZE_TREE', build });
}

export function generateBuiltInChatInWorker(build: Poe2Build, message: string): Promise<string> {
  return dispatchWorker<string>({ type: 'BUILT_IN_CHAT', build, message });
}
