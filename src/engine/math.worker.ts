/// <reference lib="webworker" />
/**
 * Path Of Mastery — Dedicated Web Worker for 100% Decoupled Client-Side Calculations.
 * Zero React or DOM code is imported here. Hydrates the passive tree graph once per build
 * so hovering over 1,500+ passive nodes transmits only tiny node-ID diffs and runs multi-node
 * shortest-path BFS off the main thread.
 */
import type {
  BuildMetrics,
  CalculationOptions,
  ItemSlot,
  PassiveNodePreviewDelta,
  Poe2Build,
  TreeOptimizationPlan,
  UpgradeEvaluation,
} from '../types/poe2';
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

export type WorkerRequest =
  | { id: number; type: 'HYDRATE_BUILD'; build: Poe2Build; options?: Partial<CalculationOptions> }
  | { id: number; type: 'PREVIEW_HYDRATED_NODE'; nodeId: string; options?: Partial<CalculationOptions> }
  | { id: number; type: 'COMPUTE_METRICS'; build: Poe2Build; options?: Partial<CalculationOptions> }
  | {
      id: number;
      type: 'PREVIEW_NODE_TOGGLE';
      build: Poe2Build;
      nodeId: string;
      options?: Partial<CalculationOptions>;
    }
  | {
      id: number;
      type: 'EVALUATE_ITEM';
      build: Poe2Build;
      rawItemText: string;
      targetSlot?: ItemSlot;
      options?: Partial<CalculationOptions>;
    }
  | { id: number; type: 'OPTIMIZE_TREE'; build: Poe2Build; options?: Partial<CalculationOptions> }
  | {
      id: number;
      type: 'BUILT_IN_CHAT';
      build: Poe2Build;
      message: string;
      options?: Partial<CalculationOptions>;
    };

export type WorkerResponse =
  | { id: number; ok: true; type: 'HYDRATE_BUILD'; result: BuildMetrics }
  | { id: number; ok: true; type: 'PREVIEW_HYDRATED_NODE'; result: PassiveNodePreviewDelta | null }
  | { id: number; ok: true; type: 'COMPUTE_METRICS'; result: BuildMetrics }
  | { id: number; ok: true; type: 'PREVIEW_NODE_TOGGLE'; result: PassiveNodePreviewDelta | null }
  | { id: number; ok: true; type: 'EVALUATE_ITEM'; result: UpgradeEvaluation }
  | { id: number; ok: true; type: 'OPTIMIZE_TREE'; result: TreeOptimizationPlan }
  | { id: number; ok: true; type: 'BUILT_IN_CHAT'; result: string }
  | { id: number; ok: false; error: string };

let hydratedBuild: Poe2Build | null = null;
let hydratedGraph: PassiveTreeGraph | null = null;
let hydratedOptions: CalculationOptions = normalizeCalculationOptions();
let hydratedBaseMetrics: BuildMetrics | null = null;

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'HYDRATE_BUILD': {
        hydratedBuild = req.build;
        hydratedOptions = normalizeCalculationOptions(req.options);
        hydratedGraph = buildPassiveTreeGraph(req.build.passiveNodes);
        hydratedBaseMetrics = computeBuildMetrics(req.build, hydratedOptions);
        self.postMessage({
          id: req.id,
          ok: true,
          type: req.type,
          result: hydratedBaseMetrics,
        } satisfies WorkerResponse);
        return;
      }
      case 'PREVIEW_HYDRATED_NODE': {
        if (!hydratedBuild || !hydratedGraph) {
          self.postMessage({
            id: req.id,
            ok: true,
            type: req.type,
            result: null,
          } satisfies WorkerResponse);
          return;
        }
        const opts = req.options ? normalizeCalculationOptions(req.options) : hydratedOptions;
        const base =
          hydratedBaseMetrics &&
          opts.mode === hydratedOptions.mode &&
          opts.campaignStage === hydratedOptions.campaignStage &&
          opts.referenceHitDamage === hydratedOptions.referenceHitDamage
            ? hydratedBaseMetrics
            : computeBuildMetrics(hydratedBuild, opts);
        const result = previewPassiveNodeToggle(hydratedBuild, req.nodeId, opts, hydratedGraph, base);
        self.postMessage({
          id: req.id,
          ok: true,
          type: req.type,
          result,
        } satisfies WorkerResponse);
        return;
      }
      case 'COMPUTE_METRICS': {
        const result = computeBuildMetrics(req.build, req.options);
        self.postMessage({ id: req.id, ok: true, type: req.type, result } satisfies WorkerResponse);
        return;
      }
      case 'PREVIEW_NODE_TOGGLE': {
        const graph =
          hydratedBuild && hydratedBuild.id === req.build.id && hydratedGraph
            ? hydratedGraph
            : buildPassiveTreeGraph(req.build.passiveNodes);
        const result = previewPassiveNodeToggle(req.build, req.nodeId, req.options, graph);
        self.postMessage({ id: req.id, ok: true, type: req.type, result } satisfies WorkerResponse);
        return;
      }
      case 'EVALUATE_ITEM': {
        const parsed = parsePoe2ClipboardItem(req.rawItemText, req.targetSlot);
        const metrics = computeBuildMetrics(req.build, req.options);
        const evaluation = evaluateItemUpgrade(req.build, metrics, parsed, req.targetSlot, req.options);
        const article = evaluation.verdict === 'Upgrade' ? 'an' : 'a';
        const aiNarrative =
          evaluation.calculationMode === 'strict'
            ? `Strict Verified comparison for **${evaluation.candidate.name}** against ${evaluation.current?.name || 'an empty slot'}: ${evaluation.highlights[0]} ${evaluation.warnings[0] ? `Watch out: ${evaluation.warnings[0]}` : ''} Recommended socket: ${evaluation.runeRecommendation}`
            : `Based on your **${req.build.playstyle.archetype}** setup (${req.build.playstyle.contentFocus}), **${evaluation.candidate.name}** is ${article} **${evaluation.verdict}** over ${evaluation.current?.name || 'an empty slot'}. ${evaluation.highlights[0]} ${evaluation.warnings[0] ? `Watch out: ${evaluation.warnings[0]}` : ''} Recommended socket: ${evaluation.runeRecommendation}`;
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
        const metrics = computeBuildMetrics(req.build, req.options);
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
        const metrics = computeBuildMetrics(req.build, req.options);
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
