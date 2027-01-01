/// <reference lib="webworker" />
/**
 * Path Of Mastery — Dedicated Web Worker for 100% Decoupled Client-Side Calculations.
 * Zero React or DOM code is imported here. Hovering passive nodes, computing build metrics,
 * parsing Ctrl+C items, and optimizing passive trees all execute off the main thread.
 */
import type {
  BuildMetrics,
  ItemSlot,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  UpgradeEvaluation,
} from '../types/poe2';
import {
  computeBuildMetrics,
  generateBuiltInChatAdvice,
  generateTreeOptimizationPlan,
  previewPassiveNodeToggle,
} from '../lib/buildEngine';
import { evaluateItemUpgrade, parsePoe2ClipboardItem } from '../lib/itemParser';

export type WorkerRequest =
  | { id: number; type: 'COMPUTE_METRICS'; build: Poe2Build }
  | { id: number; type: 'PREVIEW_NODE_TOGGLE'; build: Poe2Build; nodeId: string }
  | {
      id: number;
      type: 'EVALUATE_ITEM';
      build: Poe2Build;
      rawItemText: string;
      targetSlot?: ItemSlot;
    }
  | { id: number; type: 'OPTIMIZE_TREE'; build: Poe2Build }
  | { id: number; type: 'BUILT_IN_CHAT'; build: Poe2Build; message: string };

export type WorkerResponse =
  | { id: number; ok: true; type: 'COMPUTE_METRICS'; result: BuildMetrics }
  | { id: number; ok: true; type: 'PREVIEW_NODE_TOGGLE'; result: PassiveNodePreviewDelta | null }
  | { id: number; ok: true; type: 'EVALUATE_ITEM'; result: UpgradeEvaluation }
  | { id: number; ok: true; type: 'OPTIMIZE_TREE'; result: TreeOptimizationPlan }
  | { id: number; ok: true; type: 'BUILT_IN_CHAT'; result: string }
  | { id: number; ok: false; error: string };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'COMPUTE_METRICS': {
        const result = computeBuildMetrics(req.build);
        self.postMessage({ id: req.id, ok: true, type: req.type, result } satisfies WorkerResponse);
        return;
      }
      case 'PREVIEW_NODE_TOGGLE': {
        const result = previewPassiveNodeToggle(req.build, req.nodeId);
        self.postMessage({ id: req.id, ok: true, type: req.type, result } satisfies WorkerResponse);
        return;
      }
      case 'EVALUATE_ITEM': {
        const parsed = parsePoe2ClipboardItem(req.rawItemText, req.targetSlot);
        const metrics = computeBuildMetrics(req.build);
        const evaluation = evaluateItemUpgrade(req.build, metrics, parsed, req.targetSlot);
        const article = evaluation.verdict === 'Upgrade' ? 'an' : 'a';
        const aiNarrative = `Based on your **${req.build.playstyle.archetype}** setup (${req.build.playstyle.contentFocus}), **${evaluation.candidate.name}** is ${article} **${evaluation.verdict}** over ${evaluation.current?.name || 'an empty slot'}. ${evaluation.highlights[0]} ${evaluation.warnings[0] ? `Watch out: ${evaluation.warnings[0]}` : ''} Recommended socket: ${evaluation.runeRecommendation}`;
        self.postMessage({
          id: req.id,
          ok: true,
          type: req.type,
          result: {
            ...evaluation,
            aiNarrative,
            providerUsed: 'Path Of Mastery Built-in Theorycraft Engine (Client Worker)',
          },
        } satisfies WorkerResponse);
        return;
      }
      case 'OPTIMIZE_TREE': {
        const metrics = computeBuildMetrics(req.build);
        const plan = generateTreeOptimizationPlan(req.build, metrics);
        self.postMessage({
          id: req.id,
          ok: true,
          type: req.type,
          result: {
            ...plan,
            providerUsed: 'Path Of Mastery Built-in Theorycraft Engine (Client Worker)',
          },
        } satisfies WorkerResponse);
        return;
      }
      case 'BUILT_IN_CHAT': {
        const metrics = computeBuildMetrics(req.build);
        const reply = generateBuiltInChatAdvice(req.build, metrics, req.message);
        self.postMessage({ id: req.id, ok: true, type: req.type, result: reply } satisfies WorkerResponse);
        return;
      }
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker calculation failed.',
    } satisfies WorkerResponse);
  }
};
