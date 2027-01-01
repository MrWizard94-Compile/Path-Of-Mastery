import type {
  BuildMetrics,
  ItemSlot,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  UpgradeEvaluation,
} from '../types/poe2';
import type { WorkerRequest, WorkerResponse } from './math.worker';

type PendingResolver = {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
};

let workerInstance: Worker | null = null;
let nextRequestId = 1;
const pending = new Map<number, PendingResolver>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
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
      for (const [id, entry] of pending.entries()) {
        pending.delete(id);
        entry.reject(new Error(err.message || 'Math Web Worker error'));
      }
      workerInstance?.terminate();
      workerInstance = null;
    };
  }
  return workerInstance;
}

type WorkerPayload = WorkerRequest extends infer R
  ? R extends WorkerRequest
    ? Omit<R, 'id'>
    : never
  : never;

function dispatchWorker<T>(payload: WorkerPayload): Promise<T> {
  const worker = getWorker();
  if (!worker) {
    return Promise.reject(new Error('Web Worker is unavailable in this environment.'));
  }
  const id = nextRequestId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    worker.postMessage({ ...payload, id } as WorkerRequest);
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
