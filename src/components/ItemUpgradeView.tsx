import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, ClipboardPaste, Minus, Sparkles } from 'lucide-react';
import type {
  AiProviderInfo,
  BuildMetrics,
  ItemSlot,
  Poe2Build,
  PoeItem,
  UpgradeEvaluation,
} from '../types/poe2';
import { evaluateItemInWorker } from '../engine/workerClient';
import { RichText } from './RichText';

interface ItemUpgradeViewProps {
  build: Poe2Build;
  metrics: BuildMetrics;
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

function formatDelta(val: number | null, suffix = ''): string {
  if (val == null) return '—';
  if (val > 0) return `+${val}${suffix}`;
  if (val < 0) return `${val}${suffix}`;
  return `0${suffix}`;
}

function deltaTone(val: number | null): string {
  if (val == null || val === 0) return 'text-[#8E897F]';
  if (val > 0) return 'text-[#5CC08C]';
  return 'text-[#E05A64]';
}

export function ItemUpgradeView({
  build,
  metrics,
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
      // 100% client-side item parsing and upgrade math inside Web Worker
      let result = await evaluateItemInWorker(build, rawText, targetSlot || undefined);

      // Only contact server when user selects an external AI subscription
      if (selectedProvider !== 'built-in') {
        try {
          const resp = await fetch('/api/ai/narrate-item', {
            method: 'POST',
            credentials: 'include',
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
          <h1 className="font-display text-2xl font-bold text-[#F3EFE6]">Item Upgrade Analyzer</h1>
          <p className="mt-1 text-sm text-[#969187]">
            Copy any item in Path of Exile 2 with <span className="font-mono text-[#E6E2D8]">Ctrl+C</span> and evaluate exact stat deltas for{' '}
            <span className="text-[#DFB46B]">{build.characterName}</span> ({build.playstyle.archetype}).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="upgrade-ai-provider" className="text-xs text-[#969187] whitespace-nowrap">
            Advisor Engine
          </label>
          <select
            id="upgrade-ai-provider"
            value={selectedProvider}
            onChange={(e) => onSelectProvider(e.target.value as AiProviderInfo['id'])}
            className="rounded-md border border-[#2D323E] bg-[#14161B] px-3 py-1.5 text-xs text-[#E6E2D8] focus:border-[#C89B54] focus:outline-none"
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
        <section className="rounded-lg border border-[#272B35] bg-[#14161B] p-5 xl:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#F3EFE6]">Candidate Item Text</h2>
            <ClipboardPaste className="h-4 w-4 text-[#C89B54]" aria-hidden="true" />
          </div>

          <div className="mt-3">
            <label htmlFor="target-slot-select" className="block text-xs font-medium text-[#A8A297]">
              Compare Against Slot
            </label>
            <select
              id="target-slot-select"
              value={targetSlot}
              onChange={(e) => setTargetSlot(e.target.value as ItemSlot | '')}
              className="mt-1.5 w-full rounded-md border border-[#2D323E] bg-[#0D0E11] px-3 py-2 text-sm text-[#E6E2D8] focus:border-[#C89B54] focus:outline-none"
            >
              {ALL_SLOTS.map((s) => (
                <option key={s.label} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4">
            <label htmlFor="item-clipboard-textarea" className="block text-xs font-medium text-[#A8A297]">
              PoE 2 Clipboard Payload
            </label>
            <textarea
              id="item-clipboard-textarea"
              rows={11}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Press Ctrl+C while hovering an item in Path of Exile 2, then paste here..."
              className="mt-1.5 w-full rounded-md border border-[#2D323E] bg-[#0D0E11] p-3 font-mono text-xs leading-relaxed text-[#E6E2D8] placeholder-[#6B6E7A] focus:border-[#C89B54] focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="mt-3 text-xs font-medium text-[#E05A64]">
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
              className="rounded-md border border-[#2D323E] px-3 py-2 text-xs font-medium text-[#A8A297] hover:text-[#E6E2D8] whitespace-nowrap shrink-0"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing}
              className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-4 w-4" />
              {analyzing ? 'Analyzing...' : 'Analyze Upgrade'}
            </button>
          </div>

          <p className="mt-5 border-t border-[#232730] pt-4 text-xs leading-relaxed text-[#8E897F]">
            Hover over any item inside Path of Exile 2 (or click Copy Item on the official PoE 2 trade site), press{' '}
            <span className="font-mono text-[#CFCBC1]">Ctrl+C</span>, and paste the full item block above.
          </p>
        </section>

        {/* Right Analysis Results Panel */}
        <section className="rounded-lg border border-[#272B35] bg-[#14161B] p-5 xl:col-span-7">
          {!evaluation ? (
            <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center">
              <ClipboardPaste className="h-9 w-9 text-[#525663]" aria-hidden="true" />
              <h2 className="mt-3 font-display text-lg font-semibold text-[#E6E2D8]">
                Ready to Compare Gear
              </h2>
              <p className="mt-1.5 max-w-md text-sm text-[#969187]">
                Click <strong className="text-[#E6E2D8]">Analyze Upgrade</strong> to parse the item’s affixes, check Resistance and Spirit breakpoints, and score it against your{' '}
                {build.playstyle.archetype} playstyle.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Verdict Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#232730] pb-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    {evaluation.verdict === 'Upgrade' ? (
                      <ArrowUpRight className="h-5 w-5 text-[#5CC08C]" aria-hidden="true" />
                    ) : evaluation.verdict === 'Downgrade' ? (
                      <ArrowDownRight className="h-5 w-5 text-[#E05A64]" aria-hidden="true" />
                    ) : (
                      <Minus className="h-5 w-5 text-[#DFB46B]" aria-hidden="true" />
                    )}
                    <h2 className="font-display text-xl font-bold text-[#F3EFE6]">
                      Verdict: {evaluation.verdict}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-[#969187]">
                    Slot: {evaluation.candidate.slot} · Confidence: {evaluation.confidence} · Engine: {evaluation.providerUsed}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleEquip}
                  disabled={equippedNotice}
                  className="inline-flex items-center gap-2 rounded-md border border-[#C89B54] bg-[#C89B54]/15 px-3.5 py-2 text-xs font-semibold text-[#DFB46B] transition-colors hover:bg-[#C89B54] hover:text-[#0D0E11] disabled:border-[#3B9E6D] disabled:bg-[#3B9E6D]/15 disabled:text-[#5CC08C] whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {equippedNotice ? 'Equipped on Build' : 'Equip on Build'}
                </button>
              </div>

              {/* Core Delta Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-md bg-[#101217] p-3.5">
                  <div className="text-xs text-[#8E897F]">Weapon panel DPS</div>
                  <div className={`mt-1 font-mono text-lg font-semibold tabular-nums ${deltaTone(evaluation.delta.weaponPanelDpsDelta)}`}>
                    {formatDelta(evaluation.delta.weaponPanelDpsDelta)}
                  </div>
                </div>
                <div className="rounded-md bg-[#101217] p-3.5">
                  <div className="text-xs text-[#8E897F]">Effective HP</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#969187]">
                    Not calculated
                  </div>
                </div>
                <div className="rounded-md bg-[#101217] p-3.5">
                  <div className="text-xs text-[#8E897F]">Spirit Shift</div>
                  <div className={`mt-1 font-mono text-lg font-semibold tabular-nums ${deltaTone(evaluation.delta.spirit)}`}>
                    {formatDelta(evaluation.delta.spirit)}
                  </div>
                </div>
                <div className="rounded-md bg-[#101217] p-3.5">
                  <div className="text-xs text-[#8E897F]">Mana</div>
                  <div className={`mt-1 font-mono text-lg font-semibold tabular-nums ${deltaTone(evaluation.delta.mana)}`}>
                    {formatDelta(evaluation.delta.mana)}
                  </div>
                </div>
              </div>

              {/* Secondary Stat Deltas */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-y border-[#232730] py-3 font-mono text-xs tabular-nums sm:grid-cols-4 lg:grid-cols-7">
                <div>
                  <span className="text-[#8E897F]">Life </span>
                  <span className={deltaTone(evaluation.delta.life)}>{formatDelta(evaluation.delta.life)}</span>
                </div>
                <div>
                  <span className="text-[#8E897F]">ES </span>
                  <span className={deltaTone(evaluation.delta.energyShield)}>{formatDelta(evaluation.delta.energyShield)}</span>
                </div>
                <div>
                  <span className="text-[#8E897F]">Mana </span>
                  <span className={deltaTone(evaluation.delta.mana)}>{formatDelta(evaluation.delta.mana)}</span>
                </div>
                <div>
                  <span className="text-[#8E897F]">Fire </span>
                  <span className={deltaTone(evaluation.delta.fireRes)}>{formatDelta(evaluation.delta.fireRes, '%')}</span>
                </div>
                <div>
                  <span className="text-[#8E897F]">Cold </span>
                  <span className={deltaTone(evaluation.delta.coldRes)}>{formatDelta(evaluation.delta.coldRes, '%')}</span>
                </div>
                <div>
                  <span className="text-[#8E897F]">Light </span>
                  <span className={deltaTone(evaluation.delta.lightningRes)}>{formatDelta(evaluation.delta.lightningRes, '%')}</span>
                </div>
                <div>
                  <span className="text-[#8E897F]">Chaos </span>
                  <span className={deltaTone(evaluation.delta.chaosRes)}>{formatDelta(evaluation.delta.chaosRes, '%')}</span>
                </div>
              </div>

              {/* Side-by-Side Mod Comparison */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-md bg-[#101217] p-4">
                  <div className="text-xs font-medium text-[#8E897F]">Currently Equipped</div>
                  <div className="mt-1 font-semibold text-[#D8D3C8]">
                    {evaluation.current ? evaluation.current.name : 'Empty Slot'}
                  </div>
                  <div className="text-xs text-[#8E897F]">
                    {evaluation.current
                      ? `${evaluation.current.baseType || 'Equipped'}${evaluation.current.itemLevel > 0 ? ` · iLvl ${evaluation.current.itemLevel}` : ''}`
                      : 'No item equipped'}
                  </div>
                  <ul className="mt-2.5 space-y-1 text-xs text-[#A8A297]">
                    {evaluation.current?.explicits.map((m, idx) => (
                      <li key={idx}>• {m}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-md bg-[#101217] p-4">
                  <div className="text-xs font-medium text-[#DFB46B]">Candidate Replacement</div>
                  <div className="mt-1 font-semibold text-[#F3EFE6]">{evaluation.candidate.name}</div>
                  <div className="text-xs text-[#969187]">
                    {evaluation.candidate.baseType}
                    {evaluation.candidate.itemLevel > 0 ? ` · iLvl ${evaluation.candidate.itemLevel}` : ''}
                  </div>
                  <ul className="mt-2.5 space-y-1 text-xs text-[#E6E2D8]">
                    {evaluation.candidate.implicits.map((m, idx) => (
                      <li key={`ci-${idx}`} className="text-[#9CB7DF]">• {m} (implicit)</li>
                    ))}
                    {evaluation.candidate.explicits.map((m, idx) => (
                      <li key={`ce-${idx}`}>• {m}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Advisor Narrative & Rune Tip */}
              <div className="space-y-3 border-t border-[#232730] pt-4">
                <div>
                  <h3 className="text-xs font-semibold text-[#DFB46B]">Playstyle Assessment</h3>
                  <RichText text={evaluation.aiNarrative || ''} className="mt-1.5 text-sm text-[#D8D3C8]" />
                </div>

                {evaluation.warnings.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold text-[#E05A64]">Breakpoint Warnings</h3>
                    <ul className="mt-1 space-y-1 text-xs text-[#E0A0A5]">
                      {evaluation.warnings.map((w, idx) => (
                        <li key={idx}>• {w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-md bg-[#101217] px-4 py-3 text-xs text-[#CFCBC1]">
                  <span className="font-semibold text-[#DFB46B]">Rune / Soul Core Recommendation: </span>
                  {evaluation.runeRecommendation}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
