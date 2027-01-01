import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardPaste,
  Flame,
  Gem,
  Minus,
  Scale,
  Sparkles,
} from 'lucide-react';
import type {
  AiProviderInfo,
  BuildMetrics,
  CalculationOptions,
  ItemSlot,
  Poe2Build,
  PoeItem,
  UpgradeEvaluation,
} from '../types/poe2';
import { evaluateItemInWorker } from '../engine/workerClient';
import { RichText } from './RichText';
import { VaalFrame } from './VaalFrame';

interface ItemUpgradeViewProps {
  build: Poe2Build;
  metrics: BuildMetrics;
  calcOptions: CalculationOptions;
  fxEnabled?: boolean;
  initialSlot?: ItemSlot;
  providers: AiProviderInfo[];
  selectedProvider: AiProviderInfo['id'];
  onSelectProvider: (id: AiProviderInfo['id']) => void;
  onEquipCandidate: (item: PoeItem) => Promise<void>;
}

const ALL_SLOTS: { value: ItemSlot | ''; label: string }[] = [
  { value: '', label: 'Auto-detect from Item Class' },
  { value: 'MainHand', label: 'Main Hand' },
  { value: 'OffHand', label: 'Off Hand' },
  { value: 'WeaponSet2Main', label: 'Set II Main' },
  { value: 'WeaponSet2Off', label: 'Set II Off' },
  { value: 'Helmet', label: 'Helmet' },
  { value: 'BodyArmour', label: 'Body Armour' },
  { value: 'Gloves', label: 'Gloves' },
  { value: 'Boots', label: 'Boots' },
  { value: 'Amulet', label: 'Amulet' },
  { value: 'Ring1', label: 'Ring 1' },
  { value: 'Ring2', label: 'Ring 2' },
  { value: 'Belt', label: 'Belt' },
];

function formatDelta(val: number, suffix = ''): string {
  if (val > 0) return `+${val.toLocaleString()}${suffix}`;
  if (val < 0) return `${val.toLocaleString()}${suffix}`;
  return `0${suffix}`;
}

function deltaTone(val: number): string {
  if (val > 0) return 'text-[#34D399]';
  if (val < 0) return 'text-[#FB7185]';
  return 'text-[#9AA0B0]';
}

function isItemCorrupted(item: PoeItem | null): boolean {
  if (!item) return false;
  return item.explicits.some((line) => /^corrupted$/i.test(line.trim()));
}

function isItemRuneforged(item: PoeItem | null): boolean {
  return Boolean(item?.runes && item.runes.length > 0);
}

function DeltaIcon({ value, className = 'h-3.5 w-3.5 shrink-0' }: { value: number; className?: string }) {
  if (value > 0) return <ArrowUpRight className={`${className} text-[#34D399]`} aria-hidden="true" />;
  if (value < 0) return <ArrowDownRight className={`${className} text-[#FB7185]`} aria-hidden="true" />;
  return <Minus className={`${className} text-[#868E9E]`} aria-hidden="true" />;
}

interface DeltaBeamTileProps {
  label: string;
  displayValue: string;
  numericValue: number;
  scaleMax: number;
  forceEmerald?: boolean;
  sublabel?: string;
}

function DeltaBeamTile({
  label,
  displayValue,
  numericValue,
  scaleMax,
  forceEmerald = false,
  sublabel,
}: DeltaBeamTileProps) {
  const ratio = forceEmerald
    ? 1
    : Math.min(1, Math.max(numericValue === 0 ? 0.04 : 0.12, Math.abs(numericValue) / Math.max(1, scaleMax)));
  const positive = forceEmerald || numericValue > 0;
  const negative = !forceEmerald && numericValue < 0;

  return (
    <div className="relative overflow-hidden rounded-md border border-[#31384A] bg-[#0B0D13] p-3.5">
      <div className="flex items-center justify-between gap-1 text-[11px] text-[#9AA0B0]">
        <span>{label}</span>
        {forceEmerald ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
        ) : (
          <DeltaIcon value={numericValue} />
        )}
      </div>
      <div
        className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
          forceEmerald ? 'text-[#34D399]' : deltaTone(numericValue)
        }`}
      >
        {displayValue}
      </div>
      {sublabel && <div className="mt-0.5 text-[10px] text-[#8A92A6]">{sublabel}</div>}

      {/* GPU-composited scaleX horizontal delta beam */}
      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#191E2B]">
        <div
          className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
            positive
              ? 'bg-gradient-to-r from-[#059669] to-[#34D399]'
              : negative
                ? 'bg-gradient-to-r from-[#BE123C] to-[#FB7185]'
                : 'bg-[#4B5368]'
          }`}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>
    </div>
  );
}

interface StatBeamRowProps {
  label: string;
  value: number;
  maxAbs: number;
  suffix?: string;
}

function StatBeamRow({ label, value, maxAbs, suffix = '' }: StatBeamRowProps) {
  const ratio = value === 0 ? 0.03 : Math.min(1, Math.max(0.14, Math.abs(value) / Math.max(1, maxAbs)));
  return (
    <div className="rounded border border-[#252B3A] bg-[#0B0D13]/90 px-2.5 py-2">
      <div className="flex items-center justify-between gap-1 font-mono text-xs tabular-nums">
        <span className="text-[#9AA0B0]">{label}</span>
        <span className={`inline-flex items-center gap-0.5 font-semibold ${deltaTone(value)}`}>
          <DeltaIcon value={value} className="h-3 w-3 shrink-0" />
          {formatDelta(value, suffix)}
        </span>
      </div>
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#171C28]">
        <div
          className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
            value > 0
              ? 'bg-gradient-to-r from-[#10B981] to-[#6EE7B7]'
              : value < 0
                ? 'bg-gradient-to-r from-[#E11D48] to-[#FDA4AF]'
                : 'bg-[#3D4559]'
          }`}
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>
    </div>
  );
}

interface ItemRarityPanelProps {
  roleLabel: string;
  item: PoeItem | null;
  highlightCandidate?: boolean;
  corruptedHint?: boolean;
  runeforgedHint?: boolean;
}

function ItemRarityPanel({
  roleLabel,
  item,
  highlightCandidate = false,
  corruptedHint = false,
  runeforgedHint = false,
}: ItemRarityPanelProps) {
  const corrupted = corruptedHint || isItemCorrupted(item);
  const runeforged = runeforgedHint || isItemRuneforged(item);
  const rarity = item?.rarity || 'Normal';

  let borderClass = 'border-[#333A4B]';
  let headerBg = 'bg-gradient-to-r from-[#181C27] via-[#141822] to-[#10131C]';
  let titleClass = 'text-[#ECE8DF]';
  let accentLine = 'from-transparent via-[#64708C]/60 to-transparent';

  if (rarity === 'Unique') {
    borderClass = 'border-[#C87D44]/85 shadow-[inset_0_0_24px_-12px_rgba(212,135,76,0.45)]';
    headerBg = 'bg-gradient-to-r from-[#2E1A0E] via-[#22140C] to-[#140F0D]';
    titleClass = 'text-[#E89B5B]';
    accentLine = 'from-transparent via-[#D4874C]/90 to-transparent';
  } else if (rarity === 'Rare') {
    borderClass = 'border-[#D9A74E]/80 shadow-[inset_0_0_24px_-12px_rgba(240,193,101,0.35)]';
    headerBg = 'bg-gradient-to-r from-[#292010] via-[#1E1910] to-[#12141D]';
    titleClass = 'text-[#F0C165]';
    accentLine = 'from-transparent via-[#F0C165]/90 to-transparent';
  } else if (rarity === 'Magic') {
    borderClass = 'border-[#5B95DF]/75';
    headerBg = 'bg-gradient-to-r from-[#111F36] via-[#10192B] to-[#10131D]';
    titleClass = 'text-[#7CB4F5]';
    accentLine = 'from-transparent via-[#6FA8E8]/80 to-transparent';
  }

  if (corrupted) {
    borderClass = 'border-[#F43F5E]/85 shadow-[inset_0_0_26px_-10px_rgba(244,63,94,0.45)]';
  }

  return (
    <div
      data-testid={highlightCandidate ? 'candidate-item-card' : 'current-item-card'}
      data-rarity={rarity}
      data-corrupted={corrupted ? 'true' : 'false'}
      data-runeforged={runeforged ? 'true' : 'false'}
      className={`relative overflow-hidden rounded-md border bg-[#0B0D13] ${borderClass}`}
    >
      {/* Top metallic rarity specular bar */}
      <div className={`pointer-events-none h-[2px] w-full bg-gradient-to-r ${accentLine}`} aria-hidden="true" />

      {/* Corrupted crimson fracture shimmer edge */}
      {corrupted && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#BE123C] via-[#FB7185] to-[#BE123C] opacity-90"
        />
      )}

      {/* Verisium Runeforged cyan edge etchings */}
      {runeforged && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 left-0 top-3 w-[3px] bg-gradient-to-b from-transparent via-[#22D3EE] to-transparent opacity-85"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 right-0 top-3 w-[3px] bg-gradient-to-b from-transparent via-[#22D3EE] to-transparent opacity-85"
          />
        </>
      )}

      {/* Ornate PoE 2 Item Header Plate */}
      <div className={`border-b border-[#2A3040] px-4 py-3 ${headerBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`text-[11px] font-semibold uppercase tracking-wider ${
              highlightCandidate ? 'text-[#F0C165]' : 'text-[#9AA0B0]'
            }`}
          >
            {roleLabel}
          </span>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
            {item && <span className={titleClass}>{rarity}</span>}
            {corrupted && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#FB7185]">
                <Flame className="h-3 w-3" aria-hidden="true" />
                Corrupted
              </span>
            )}
            {runeforged && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#22D3EE]">
                <Gem className="h-3 w-3" aria-hidden="true" />
                Runeforged
              </span>
            )}
          </div>
        </div>
        <div className={`mt-1 font-display text-base font-bold tracking-wide ${titleClass}`}>
          {item ? item.name : 'Empty Slot'}
        </div>
        <div className="text-xs text-[#A5ACBE]">
          {item
            ? `${item.baseType || 'Equipped'}${item.itemLevel > 0 ? ` · iLvl ${item.itemLevel}` : ''}`
            : 'No item currently equipped in this slot'}
        </div>
      </div>

      {/* Item Mod Body */}
      <div className="px-4 py-3.5">
        {item?.runes && item.runes.length > 0 && (
          <div className="mb-2.5 border-b border-[#1E2B36] pb-2 font-mono text-[11px] text-[#67E8F9]">
            Socketed Runes: {item.runes.join(' · ')}
          </div>
        )}
        <ul className="space-y-1 text-xs text-[#E3DFD6]">
          {item?.implicits.map((m, idx) => (
            <li key={`imp-${idx}`} className="text-[#8FC5FF]">
              • {m} <span className="text-[10px] text-[#7A8AA3]">(implicit)</span>
            </li>
          ))}
          {item?.explicits.map((m, idx) => {
            const isCorrLine = /^corrupted$/i.test(m.trim());
            return (
              <li
                key={`exp-${idx}`}
                className={isCorrLine ? 'pt-1 font-semibold tracking-wide text-[#FB7185]' : undefined}
              >
                {isCorrLine ? 'Corrupted' : `• ${m}`}
              </li>
            );
          })}
          {!item && <li className="text-[#868E9E]">Equipping this item will populate the slot.</li>}
        </ul>
      </div>
    </div>
  );
}

export function ItemUpgradeView({
  build,
  metrics,
  calcOptions,
  fxEnabled = true,
  initialSlot,
  providers,
  selectedProvider,
  onSelectProvider,
  onEquipCandidate,
}: ItemUpgradeViewProps) {
  const [rawText, setRawText] = useState('');
  const [targetSlot, setTargetSlot] = useState<ItemSlot | ''>(initialSlot || '');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<UpgradeEvaluation | null>(null);
  const [analyzedRawText, setAnalyzedRawText] = useState('');
  const [evalSeq, setEvalSeq] = useState(0);
  const [equippedNotice, setEquippedNotice] = useState(false);

  // Reset stale evaluation when switching characters or jumping to a new slot from Overview
  const [trackedBuildId, setTrackedBuildId] = useState(build.id);
  const [trackedInitialSlot, setTrackedInitialSlot] = useState(initialSlot);
  if (trackedBuildId !== build.id) {
    setTrackedBuildId(build.id);
    setEvaluation(null);
    setEquippedNotice(false);
    setError(null);
  }
  if (trackedInitialSlot !== initialSlot) {
    setTrackedInitialSlot(initialSlot);
    if (initialSlot) {
      setTargetSlot(initialSlot);
    }
  }

  const handleAnalyze = async () => {
    setError(null);
    setEquippedNotice(false);
    if (!rawText.trim()) {
      setError('Paste a Path of Exile 2 item (Ctrl+C in game) before analyzing.');
      return;
    }

    setAnalyzing(true);
    try {
      // 100% client-side item parsing and exact build-level recomputation inside Web Worker
      let result = await evaluateItemInWorker(build, rawText, targetSlot || undefined, calcOptions);

      // Only contact server when user selects an external AI subscription
      if (selectedProvider !== 'built-in') {
        try {
          const resp = await fetch('/api/ai/narrate-item', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              build,
              metrics,
              evaluation: result,
              providerId: selectedProvider,
            }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { aiNarrative?: string; providerUsed?: string };
            if (data.aiNarrative) {
              result = {
                ...result,
                aiNarrative: data.aiNarrative,
                providerUsed: data.providerUsed || result.providerUsed,
              };
            }
          }
        } catch {
          // Retain client-computed Web Worker narrative
        }
      }

      setEvaluation(result);
      setAnalyzedRawText(rawText);
      setEvalSeq((s) => s + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to evaluate item.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleEquip = async () => {
    if (!evaluation) return;
    await onEquipCandidate(evaluation.candidate);
    setEquippedNotice(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F7F3EA]">Item Upgrade Analyzer</h1>
          <p className="mt-1 text-sm text-[#A5ACBE]">
            Copy any item in Path of Exile 2 with <span className="font-mono text-[#ECE8DF]">Ctrl+C</span> and evaluate exact stat deltas for{' '}
            <span className="text-[#F0C165]">{build.characterName}</span> (
            {calcOptions.mode === 'strict' ? 'Strict Verified' : 'Projected Estimates'}).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="upgrade-ai-provider" className="text-xs text-[#9AA0B0] whitespace-nowrap">
            Advisor Engine
          </label>
          <select
            id="upgrade-ai-provider"
            value={selectedProvider}
            onChange={(e) => onSelectProvider(e.target.value as AiProviderInfo['id'])}
            className="min-h-[42px] rounded-md border border-[#5C6478] bg-[#10131C] px-3 py-1.5 text-xs text-[#ECE8DF] focus:border-[#F0C165] focus:outline-none"
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.configured}>
                {p.label} {p.configured ? '' : '(Set env var)'}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Input Panel */}
        <VaalFrame as="section" tone="default" className="xl:col-span-5" contentClassName="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#F7F3EA]">Candidate Item Text</h2>
            <ClipboardPaste className="h-4 w-4 text-[#F0C165]" aria-hidden="true" />
          </div>

          <div className="mt-3">
            <label htmlFor="target-slot-select" className="block text-xs font-medium text-[#C2C7D4]">
              Compare Against Slot
            </label>
            <select
              id="target-slot-select"
              value={targetSlot}
              onChange={(e) => setTargetSlot(e.target.value as ItemSlot | '')}
              className="mt-1.5 min-h-[42px] w-full rounded-md border border-[#5C6478] bg-[#0A0C12] px-3 py-2 text-sm text-[#ECE8DF] focus:border-[#F0C165] focus:outline-none"
            >
              {ALL_SLOTS.map((s) => (
                <option key={s.label} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4">
            <label htmlFor="item-clipboard-textarea" className="block text-xs font-medium text-[#C2C7D4]">
              PoE 2 Clipboard Payload
            </label>
            <textarea
              id="item-clipboard-textarea"
              rows={11}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Press Ctrl+C while hovering an item in Path of Exile 2, then paste here..."
              className="mt-1.5 w-full rounded-md border border-[#5C6478] bg-[#0A0C12] p-3 font-mono text-xs leading-relaxed text-[#ECE8DF] placeholder-[#7B8396] focus:border-[#F0C165] focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="mt-3 flex items-center gap-1.5 text-xs font-medium text-[#FB7185]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setRawText('');
                setEvaluation(null);
                setError(null);
              }}
              className="min-h-[44px] rounded-md border border-[#5C6478] bg-[#141824] px-3.5 py-2 text-xs font-medium text-[#D6DAE6] hover:border-[#F0C165] hover:text-[#F7F3EA] whitespace-nowrap shrink-0"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#F0C165] px-4 py-2 text-sm font-semibold text-[#090A0F] transition-colors hover:bg-[#F7D488] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {analyzing ? 'Analyzing...' : 'Analyze Upgrade'}
            </button>
          </div>

          <p className="mt-5 border-t border-[#252A38] pt-4 text-xs leading-relaxed text-[#9AA0B0]">
            Hover over any item inside Path of Exile 2 (or click Copy Item on the official PoE 2 trade site), press{' '}
            <span className="font-mono text-[#D6DAE6]">Ctrl+C</span>, and paste the full item block above. Supports Corrupted, Runeforged, Sceptres, and Alt-tier lines.
          </p>
        </VaalFrame>

        {/* Right Analysis Results Panel */}
        <VaalFrame
          as="section"
          tone={evaluation ? 'gold' : 'default'}
          className="xl:col-span-7"
          contentClassName="relative overflow-hidden p-5"
        >
          {/* One-shot GPU-composited scanline sweep on recalculation (FX: Full) */}
          {fxEnabled && evalSeq > 0 && (
            <div
              key={`scan-${evalSeq}`}
              aria-hidden="true"
              className="fx-scan-sweep pointer-events-none absolute inset-y-0 left-0 z-10 w-1/3 bg-gradient-to-r from-transparent via-[#22D3EE]/20 to-transparent"
            />
          )}

          {!evaluation ? (
            <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center">
              <ClipboardPaste className="h-9 w-9 text-[#5B6478]" aria-hidden="true" />
              <h2 className="mt-3 font-display text-lg font-semibold text-[#F7F3EA]">
                Ready to Compare Gear
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-[#9AA0B0]">
                Click <strong className="text-[#F7F3EA]">Analyze Upgrade</strong> to parse the item’s affixes without local-vs-global double-counting, check Resistance &amp; Spirit breakpoints, and compare full character totals.
              </p>
            </div>
          ) : (
            <div className="relative space-y-6">
              {/* Verdict Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#252A38] pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    {evaluation.verdict === 'Upgrade' ? (
                      <ArrowUpRight className="h-5 w-5 text-[#34D399]" aria-hidden="true" />
                    ) : evaluation.verdict === 'Downgrade' ? (
                      <ArrowDownRight className="h-5 w-5 text-[#FB7185]" aria-hidden="true" />
                    ) : evaluation.verdict === 'Strict Comparison' ? (
                      <Scale className="h-5 w-5 text-[#F0C165]" aria-hidden="true" />
                    ) : (
                      <Minus className="h-5 w-5 text-[#F0C165]" aria-hidden="true" />
                    )}
                    <h2 className="font-display text-xl font-bold text-[#F7F3EA]">
                      {evaluation.verdict === 'Strict Comparison'
                        ? 'Strict Verified Comparison'
                        : `Verdict: ${evaluation.verdict}`}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-[#9AA0B0]">
                    Slot: {evaluation.candidate.slot} · Mode:{' '}
                    {evaluation.calculationMode === 'strict' ? 'Strict Verified' : 'Projected Estimates'} · Engine:{' '}
                    {evaluation.providerUsed}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleEquip}
                  disabled={equippedNotice}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#F0C165] bg-[#F0C165]/15 px-3.5 py-2 text-xs font-semibold text-[#F7D488] transition-colors hover:bg-[#F0C165] hover:text-[#090A0F] disabled:border-[#34D399] disabled:bg-[#34D399]/15 disabled:text-[#34D399] whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {equippedNotice ? 'Equipped on Build' : 'Equip on Build'}
                </button>
              </div>

              {/* Core Delta Telemetry Beams: Strict Verified vs. Projected Estimates */}
              {evaluation.calculationMode === 'strict' ? (
                <div data-testid="delta-beam-grid" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <DeltaBeamTile
                    label="Phys / Ele Pool"
                    displayValue={formatDelta(evaluation.delta.physPoolDelta)}
                    numericValue={evaluation.delta.physPoolDelta}
                    scaleMax={Math.max(500, Math.round(metrics.pools.physical * 0.25))}
                  />
                  <DeltaBeamTile
                    label="Chaos Pool"
                    displayValue={
                      evaluation.delta.chaosPoolDelta === 'Immune'
                        ? 'Immune'
                        : formatDelta(evaluation.delta.chaosPoolDelta)
                    }
                    numericValue={
                      evaluation.delta.chaosPoolDelta === 'Immune' ? 0 : evaluation.delta.chaosPoolDelta
                    }
                    scaleMax={Math.max(400, Math.round(metrics.pools.physical * 0.2))}
                    forceEmerald={evaluation.delta.chaosPoolDelta === 'Immune'}
                  />
                  <DeltaBeamTile
                    label="Spirit Shift"
                    displayValue={formatDelta(evaluation.delta.spirit)}
                    numericValue={evaluation.delta.spirit}
                    scaleMax={60}
                  />
                  <DeltaBeamTile
                    label="Armour / Evasion"
                    displayValue={`${formatDelta(evaluation.delta.armour)} / ${formatDelta(evaluation.delta.evasion)}`}
                    numericValue={evaluation.delta.armour + evaluation.delta.evasion}
                    scaleMax={1200}
                    sublabel="AR / EV net shift"
                  />
                </div>
              ) : (
                <div data-testid="delta-beam-grid" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <DeltaBeamTile
                    label="Projected DPS"
                    displayValue={formatDelta(evaluation.delta.estimatedDpsPct ?? 0, '%')}
                    numericValue={evaluation.delta.estimatedDpsPct ?? 0}
                    scaleMax={25}
                  />
                  <DeltaBeamTile
                    label="Projected EHP"
                    displayValue={formatDelta(evaluation.delta.ehpDelta ?? 0)}
                    numericValue={evaluation.delta.ehpDelta ?? 0}
                    scaleMax={Math.max(1200, Math.round((metrics.projected?.effectiveHp || 4000) * 0.2))}
                  />
                  <DeltaBeamTile
                    label="Spirit Shift"
                    displayValue={formatDelta(evaluation.delta.spirit)}
                    numericValue={evaluation.delta.spirit}
                    scaleMax={60}
                  />
                  <DeltaBeamTile
                    label="Playstyle Fit"
                    displayValue={formatDelta(evaluation.delta.playstyleScoreDelta ?? 0)}
                    numericValue={evaluation.delta.playstyleScoreDelta ?? 0}
                    scaleMax={20}
                  />
                </div>
              )}

              {/* Secondary Stat Delta Beam Matrix */}
              <div className="grid grid-cols-2 gap-2 border-y border-[#252A38] py-3 sm:grid-cols-4 lg:grid-cols-7">
                <StatBeamRow label="Life" value={evaluation.delta.life} maxAbs={350} />
                <StatBeamRow label="ES" value={evaluation.delta.energyShield} maxAbs={500} />
                <StatBeamRow label="Mana" value={evaluation.delta.mana} maxAbs={250} />
                <StatBeamRow label="Fire" value={evaluation.delta.fireRes} maxAbs={45} suffix="%" />
                <StatBeamRow label="Cold" value={evaluation.delta.coldRes} maxAbs={45} suffix="%" />
                <StatBeamRow label="Light" value={evaluation.delta.lightningRes} maxAbs={45} suffix="%" />
                <StatBeamRow label="Chaos" value={evaluation.delta.chaosRes} maxAbs={35} suffix="%" />
              </div>

              {/* Provenance Callouts: Consumed Local Mods & Unmodeled Mods */}
              {(evaluation.unmodeledMods.length > 0 || evaluation.consumedLocalMods.length > 0) && (
                <div className="space-y-2 rounded-md border border-[#495166] bg-[#0B0D13] p-3.5 text-xs">
                  {evaluation.unmodeledMods.length > 0 && (
                    <div className="flex items-start gap-2 text-[#F7D488]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <div>
                        <span className="font-semibold">
                          {evaluation.unmodeledMods.length} unmodeled candidate mod
                          {evaluation.unmodeledMods.length === 1 ? '' : 's'} (not guessed):{' '}
                        </span>
                        <span className="text-[#D6DAE6]">{evaluation.unmodeledMods.join(' · ')}</span>
                      </div>
                    </div>
                  )}
                  {evaluation.consumedLocalMods.length > 0 && (
                    <div className="text-[#9AA0B0]">
                      <span className="font-medium text-[#D6DAE6]">Local mods baked into header totals: </span>
                      {evaluation.consumedLocalMods.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Side-by-Side Authentic PoE 2 Rarity Item Frames */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <ItemRarityPanel roleLabel="Currently Equipped" item={evaluation.current} />
                <ItemRarityPanel
                  roleLabel="Candidate Replacement"
                  item={evaluation.candidate}
                  highlightCandidate
                  corruptedHint={/(?:^|\n)\s*Corrupted\s*(?:\n|$)/i.test(analyzedRawText)}
                  runeforgedHint={/\(rune\)|^\s*Runeforged/im.test(analyzedRawText)}
                />
              </div>

              {/* Advisor Narrative & Rune Tip */}
              <div className="space-y-3 border-t border-[#252A38] pt-4">
                <div>
                  <h3 className="text-xs font-semibold text-[#F0C165]">Assessment Summary</h3>
                  <RichText text={evaluation.aiNarrative || ''} className="mt-1.5 text-sm text-[#D6DAE6]" />
                </div>

                {evaluation.warnings.length > 0 && (
                  <div>
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#FB7185]">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      Breakpoint Warnings
                    </h3>
                    <ul className="mt-1 space-y-1 text-xs text-[#FDA4AF]">
                      {evaluation.warnings.map((w, idx) => (
                        <li key={idx}>• {w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-md border border-[#22D3EE]/35 bg-[#0A131A] px-4 py-3 text-xs text-[#D6DAE6]">
                  <span className="font-semibold text-[#22D3EE]">Rune / Soul Core Recommendation: </span>
                  {evaluation.runeRecommendation}
                </div>
              </div>
            </div>
          )}
        </VaalFrame>
      </div>
    </div>
  );
}
