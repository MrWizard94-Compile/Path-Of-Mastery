import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileCode2,
  Link2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  BudgetTier,
  BuildMetrics,
  CalculationOptions,
  ContentFocus,
  ItemSlot,
  PlaystyleArchetype,
  PlaystyleProfile,
  Poe2Build,
  PoeItem,
} from '../types/poe2';
import { EMBLEM_URLS } from '../lib/stats';
import { encodeBuildToShareParam } from '../lib/buildShare';
import { downloadPoe2BuildFile } from '../lib/buildPlannerFormat';
import { VaalFrame } from './VaalFrame';
import { VitalsHud } from './VitalsHud';

interface OverviewViewProps {
  build: Poe2Build;
  metrics: BuildMetrics;
  calcOptions: CalculationOptions;
  fxEnabled?: boolean;
  onOpenProvenance: (section?: 'formulas' | 'unmodeled') => void;
  onSavePlaystyle: (playstyle: PlaystyleProfile) => Promise<void>;
  onJumpToUpgrade: (slot: ItemSlot) => void;
  onJumpToTree: () => void;
  onJumpToAdvisor: () => void;
}

const ARCHETYPES: PlaystyleArchetype[] = [
  'One-Button Mapper',
  'Weapon-Swap Combo',
  'Dodge-Roll Glass Cannon',
  'Facetank Bruiser',
  'Minion & Aura Commander',
];

const CONTENT_FOCUSES: ContentFocus[] = [
  'Waystone T15+ Mapping',
  'Pinnacle Bosses',
  'Trial of the Sekhemas',
  'Trial of Chaos / Simulacrum',
];

const BUDGET_TIERS: BudgetTier[] = [
  'League Start / SSF',
  'Mid-Game (1–10 Div)',
  'Endgame (20+ Div)',
];

const SLOT_LABELS: Record<ItemSlot, string> = {
  MainHand: 'Main Hand',
  OffHand: 'Off Hand',
  WeaponSet2Main: 'Set II Main',
  WeaponSet2Off: 'Set II Off',
  Helmet: 'Helmet',
  BodyArmour: 'Body Armour',
  Gloves: 'Gloves',
  Boots: 'Boots',
  Amulet: 'Amulet',
  Ring1: 'Ring 1',
  Ring2: 'Ring 2',
  Belt: 'Belt',
};

function rarityTextClass(rarity: PoeItem['rarity']): string {
  if (rarity === 'Unique') return 'text-[#D4874C]';
  if (rarity === 'Rare') return 'text-[#DFB46B]';
  if (rarity === 'Magic') return 'text-[#6FA8E8]';
  return 'text-[#C8C3B8]';
}

export function OverviewView({
  build,
  metrics,
  calcOptions,
  fxEnabled = true,
  onOpenProvenance,
  onSavePlaystyle,
  onJumpToUpgrade,
  onJumpToTree,
  onJumpToAdvisor,
}: OverviewViewProps) {
  const [draftPlaystyle, setDraftPlaystyle] = useState<PlaystyleProfile>(build.playstyle);
  const [savingPlaystyle, setSavingPlaystyle] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [exportedBuildFile, setExportedBuildFile] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string>(build.items[0]?.id || '');

  // Keep local playstyle synced when active character changes
  const [trackedBuildId, setTrackedBuildId] = useState(build.id);
  if (trackedBuildId !== build.id) {
    setTrackedBuildId(build.id);
    setDraftPlaystyle(build.playstyle);
    setSelectedItemId(build.items[0]?.id || '');
    setSavedNotice(false);
  }

  const selectedItem = build.items.find((i) => i.id === selectedItemId) || build.items[0] || null;

  const activeKeystoneNotes: string[] = [];
  if (metrics.keystoneEffects.chaosInoculation) {
    activeKeystoneNotes.push('Chaos Inoculation: 1 Max Life, Chaos Immune');
  }
  if (metrics.keystoneEffects.eldritchBattery) {
    activeKeystoneNotes.push('Eldritch Battery: Base ES converted to Mana, 2× Skill Mana Cost');
  }
  if (metrics.keystoneEffects.mindOverMatter) {
    activeKeystoneNotes.push('Mind Over Matter: 50% less Mana Regen, Hit Order ES → Mana → Life');
  }
  if (metrics.keystoneEffects.bloodMagic) {
    activeKeystoneNotes.push('Blood Magic: 0 Mana, Skills cost Life');
  }
  if (metrics.keystoneEffects.giantsBlood) {
    activeKeystoneNotes.push("Giant's Blood: +1 Life/Str, 3× Weapon Attribute Reqs");
  }
  if (metrics.keystoneEffects.ironReflexes) {
    activeKeystoneNotes.push('Iron Reflexes: Base Evasion converted to Armour');
  }

  const handleSavePlaystyle = async () => {
    setSavingPlaystyle(true);
    try {
      await onSavePlaystyle(draftPlaystyle);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2400);
    } finally {
      setSavingPlaystyle(false);
    }
  };

  const handleCopyShareLink = async () => {
    try {
      const token = await encodeBuildToShareParam(build);
      const url = `${window.location.origin}/?b=${encodeURIComponent(token)}`;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedShareLink(true);
      window.setTimeout(() => setCopiedShareLink(false), 2400);
    } catch {
      // Share link encoding unavailable
    }
  };

  const handleExportBuildFile = () => {
    downloadPoe2BuildFile(build);
    setExportedBuildFile(true);
    window.setTimeout(() => setExportedBuildFile(false), 2400);
  };

  return (
    <div className="space-y-6">
      {/* Character Identity Hero Banner */}
      <VaalFrame tone="gold" contentClassName="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0">
          <img
            src={EMBLEM_URLS.banner}
            alt="Path Of Mastery obsidian astrolabe backdrop"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-20"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#090A0F]/95 via-[#0F121A]/85 to-[#0F121A]/65" />
        </div>

        <div className="relative flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border border-[#D9A74E]/80 bg-[#090A0F] shadow-[0_0_16px_-4px_rgba(240,193,101,0.45)] sm:h-16 sm:w-16">
              <img
                src={build.emblemUrl}
                alt={`${build.ascendancy} crest`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-xl font-bold tracking-wide text-[#F7F3EA] sm:text-3xl">
                {build.characterName}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#C2C7D4] sm:text-sm">
                {build.level > 0 && (
                  <>
                    <span>Level {build.level}</span>
                    <span className="text-[#525A70]" aria-hidden="true">·</span>
                  </>
                )}
                <span className="font-medium text-[#F0C165]">{build.ascendancy || build.className}</span>
                {build.ascendancy && build.ascendancy !== build.className && (
                  <>
                    <span className="text-[#525A70]" aria-hidden="true">·</span>
                    <span>{build.className}</span>
                  </>
                )}
                {build.league && (
                  <>
                    <span className="text-[#525A70]" aria-hidden="true">·</span>
                    <span>{build.league}</span>
                  </>
                )}
                <span className="hidden text-[#525A70] sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline">{build.source === 'BuildPlanner JSON' ? 'Path of Mastery JSON' : build.source}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              data-testid="export-poe2-build-btn"
              onClick={handleExportBuildFile}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#D9A74E]/80 bg-[#1B1710] px-3.5 py-2 text-sm font-medium text-[#F7D488] transition-colors hover:border-[#F0C165] hover:bg-[#262014] whitespace-nowrap shrink-0"
            >
              {exportedBuildFile ? (
                <Check className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 text-[#F0C165]" aria-hidden="true" />
              )}
              {exportedBuildFile ? 'JSON saved' : 'Download JSON'}
            </button>
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#5C6478] bg-[#141824] px-3.5 py-2 text-sm font-medium text-[#ECE8DF] transition-colors hover:border-[#F0C165] hover:text-[#F7D488] whitespace-nowrap shrink-0"
            >
              {copiedShareLink ? (
                <Check className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
              ) : (
                <Link2 className="h-4 w-4 text-[#F0C165]" aria-hidden="true" />
              )}
              {copiedShareLink ? 'Copied Share Link' : 'Share Build Link'}
            </button>
            <button
              type="button"
              onClick={onJumpToTree}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#22D3EE]/70 bg-[#0E1822] px-4 py-2 text-sm font-medium text-[#9AF2FD] transition-colors hover:border-[#22D3EE] hover:bg-[#132433] whitespace-nowrap shrink-0"
            >
              Optimize Tree
              <ArrowRight className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onJumpToAdvisor}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#F0C165] px-4 py-2 text-sm font-semibold text-[#090A0F] transition-colors hover:bg-[#F7D488] whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Ask AI Advisor
            </button>
          </div>
        </div>
      </VaalFrame>

      {/* Active Keystone Mechanics Banner */}
      {activeKeystoneNotes.length > 0 && (
        <VaalFrame
          as="section"
          tone="violet"
          filigree={false}
          aria-label="Active Keystone mechanics"
          data-testid="active-keystones-banner"
          contentClassName="px-4 py-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[#E5E7F0]">
              <span className="font-semibold text-[#F0C165]">Active Keystones:</span>
              {activeKeystoneNotes.map((note) => (
                <span key={note}>{note}</span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onOpenProvenance('formulas')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#22D3EE] hover:underline whitespace-nowrap"
            >
              <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
              Inspect Math
            </button>
          </div>
          {metrics.keystoneEffects.unmetWeaponReqs.length > 0 && (
            <div className="mt-2 flex items-start gap-1.5 text-[#FB7185]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Unmet Weapon Requirements: {metrics.keystoneEffects.unmetWeaponReqs.join(' · ')}</span>
            </div>
          )}
        </VaalFrame>
      )}

      {/* Full-Width 4-Module Illuminated PoE 2 Vitals HUD */}
      <VitalsHud
        build={build}
        metrics={metrics}
        calcOptions={calcOptions}
        fxEnabled={fxEnabled}
      />

      {/* Main Split: Gear & Skills (Left 7 cols) + Playstyle Profile & Diagnostics (Right 5 cols) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Equipped Gear + Skill Gems */}
        <div className="space-y-6 xl:col-span-7">
          <VaalFrame as="section" tone="default">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252A38] px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">Equipped Gear</h2>
                <p className="text-xs text-[#969187]">Select a slot to inspect mods or evaluate a replacement item</p>
              </div>
              {selectedItem && (
                <button
                  type="button"
                  onClick={() => onJumpToUpgrade(selectedItem.slot)}
                  className="min-h-[40px] rounded-md border border-[#5C6275] bg-[#1B1E25] px-3 py-1.5 text-xs font-medium text-[#DFB46B] transition-colors hover:border-[#DFB46B] whitespace-nowrap shrink-0"
                >
                  Compare {SLOT_LABELS[selectedItem.slot] || selectedItem.slot}
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#232730] text-xs text-[#969187]">
                    <th className="px-5 py-2.5 font-medium">Slot</th>
                    <th className="px-3 py-2.5 font-medium">Item</th>
                    <th className="px-3 py-2.5 font-medium">Base</th>
                    <th className="px-5 py-2.5 text-right font-medium">iLvl</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#20232C]">
                  {build.items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-6 text-center text-xs text-[#8E897F]">
                        No equipped items were included in this build import.
                      </td>
                    </tr>
                  ) : (
                    build.items.map((item) => {
                      const isSelected = selectedItem?.id === item.id;
                      return (
                        <tr
                          key={item.id}
                          className={`transition-colors ${
                            isSelected ? 'bg-[#1D2028]' : 'hover:bg-[#181B22]'
                          }`}
                        >
                          <td className="px-5 py-2.5 text-xs text-[#969187] whitespace-nowrap">
                            {SLOT_LABELS[item.slot] || item.slot}
                          </td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => setSelectedItemId(item.id)}
                              className={`min-h-[36px] text-left font-medium hover:underline focus-visible:underline ${rarityTextClass(item.rarity)}`}
                            >
                              {item.name}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-[#A8A297]">{item.baseType || '—'}</td>
                          <td className="px-5 py-2.5 text-right font-mono text-xs text-[#969187] tabular-nums">
                            {item.itemLevel > 0 ? item.itemLevel : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {selectedItem && (
              <div className="border-t border-[#272B35] bg-[#101217] px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className={`font-semibold ${rarityTextClass(selectedItem.rarity)}`}>
                      {selectedItem.name}
                    </span>
                    <span className="ml-2 text-xs text-[#969187]">
                      {selectedItem.rarity}
                      {selectedItem.baseType ? ` · ${selectedItem.baseType}` : ''}
                      {selectedItem.itemLevel > 0 ? ` · iLvl ${selectedItem.itemLevel}` : ''}
                      {selectedItem.runes?.length ? ` · Runes: ${selectedItem.runes.join(', ')}` : ''}
                    </span>
                  </div>
                </div>
                <ul className="mt-2.5 space-y-1 text-xs text-[#CFCBC1]">
                  {selectedItem.implicits.map((mod, idx) => (
                    <li key={`imp-${idx}`} className="text-[#9CB7DF]">
                      {mod} (implicit)
                    </li>
                  ))}
                  {selectedItem.explicits.map((mod, idx) => (
                    <li key={`exp-${idx}`}>{mod}</li>
                  ))}
                </ul>
                {selectedItem.consumedLocalMods && selectedItem.consumedLocalMods.length > 0 && (
                  <p className="mt-2.5 text-[11px] text-[#969187]">
                    Local item header already includes: {selectedItem.consumedLocalMods.join(' · ')} (not double-counted globally).
                  </p>
                )}
              </div>
            )}
          </VaalFrame>

          {/* Direct Skill Gems & Support Sockets */}
          <VaalFrame as="section" tone="default" filigree={false}>
            <div className="border-b border-[#252A38] px-5 py-4">
              <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">Skill &amp; Spirit Gems</h2>
              <p className="text-xs text-[#969187]">
                PoE 2 direct gem sockets · Weapon Set I ({metrics.weaponSet1Passives} pts) / Set II (
                {metrics.weaponSet2Passives} pts)
              </p>
            </div>
            <div className="divide-y divide-[#20232C]">
              {build.skills.length === 0 ? (
                <div className="px-5 py-6 text-center text-xs text-[#8E897F]">
                  No skill or spirit gems were included in this build import.
                </div>
              ) : (
                build.skills.map((skill) => {
                  const effectiveMana =
                    skill.manaCost > 0
                      ? Math.round(skill.manaCost * metrics.keystoneEffects.manaCostMultiplier)
                      : 0;
                  return (
                    <div key={skill.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2.5">
                          <span className="font-semibold text-[#F3EFE6]">{skill.gemName}</span>
                          <span className="font-mono text-xs text-[#969187] tabular-nums">
                            {skill.gemLevel > 0 ? `Lv.${skill.gemLevel} · ` : ''}
                            {skill.quality > 0 ? `${skill.quality}% Q · ` : ''}
                            {skill.weaponSet}
                          </span>
                        </div>
                        <div className="font-mono text-xs tabular-nums">
                          {skill.spiritCost > 0 ? (
                            <span className="text-[#DFB46B]">{skill.spiritCost} Spirit</span>
                          ) : skill.estimatedDps > 0 ? (
                            <span className="text-[#A8A297]">
                              {skill.estimatedDps.toLocaleString()} reported DPS
                            </span>
                          ) : effectiveMana > 0 ? (
                            <span className="text-[#A8A297]">
                              {effectiveMana} {metrics.keystoneEffects.bloodMagic ? 'Life' : 'Mana'}
                              {metrics.keystoneEffects.eldritchBattery ? ' (2× EB)' : ''}
                            </span>
                          ) : (
                            <span className="text-[#7E7A72]">{skill.category}</span>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 text-xs text-[#A8A297]">
                        Supports:{' '}
                        {skill.supports
                          .map((s) => s.name)
                          .filter(Boolean)
                          .join(' · ') || 'No support gems socketed'}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </VaalFrame>
        </div>

        {/* Right Column: Playstyle Profile Configurator + Automated Build Diagnostics */}
        <div className="space-y-6 xl:col-span-5">
          <VaalFrame as="section" tone="gold" contentClassName="p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">Playstyle Profile</h2>
                <p className="text-xs text-[#969187]">Guides every AI upgrade verdict and passive tree optimization</p>
              </div>
              <SlidersHorizontal className="h-4 w-4 text-[#DFB46B]" aria-hidden="true" />
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="playstyle-archetype" className="block text-xs font-medium text-[#B8B2A6]">
                  Combat Archetype
                </label>
                <select
                  id="playstyle-archetype"
                  value={draftPlaystyle.archetype}
                  onChange={(e) =>
                    setDraftPlaystyle({ ...draftPlaystyle, archetype: e.target.value as PlaystyleArchetype })
                  }
                  className="mt-1.5 min-h-[42px] w-full rounded-md border border-[#5C6275] bg-[#0D0E11] px-3 py-2 text-sm text-[#E6E2D8] focus:border-[#DFB46B] focus:outline-none"
                >
                  {ARCHETYPES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="playstyle-content" className="block text-xs font-medium text-[#B8B2A6]">
                    Target Content
                  </label>
                  <select
                    id="playstyle-content"
                    value={draftPlaystyle.contentFocus}
                    onChange={(e) =>
                      setDraftPlaystyle({ ...draftPlaystyle, contentFocus: e.target.value as ContentFocus })
                    }
                    className="mt-1.5 min-h-[42px] w-full rounded-md border border-[#5C6275] bg-[#0D0E11] px-2.5 py-2 text-xs text-[#E6E2D8] focus:border-[#DFB46B] focus:outline-none"
                  >
                    {CONTENT_FOCUSES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="playstyle-budget" className="block text-xs font-medium text-[#B8B2A6]">
                    Upgrade Budget
                  </label>
                  <select
                    id="playstyle-budget"
                    value={draftPlaystyle.budgetTier}
                    onChange={(e) =>
                      setDraftPlaystyle({ ...draftPlaystyle, budgetTier: e.target.value as BudgetTier })
                    }
                    className="mt-1.5 min-h-[42px] w-full rounded-md border border-[#5C6275] bg-[#0D0E11] px-2.5 py-2 text-xs text-[#E6E2D8] focus:border-[#DFB46B] focus:outline-none"
                  >
                    {BUDGET_TIERS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-3 border-t border-[#232730] pt-4">
                <div>
                  <div className="flex justify-between text-xs">
                    <label htmlFor="slider-bossing" className="text-[#B8B2A6]">
                      Clear Speed vs. Pinnacle Bossing
                    </label>
                    <span className="font-mono text-[#DFB46B] tabular-nums">
                      {draftPlaystyle.bossingWeight}% Bossing
                    </span>
                  </div>
                  <input
                    id="slider-bossing"
                    type="range"
                    min={0}
                    max={100}
                    value={draftPlaystyle.bossingWeight}
                    onChange={(e) =>
                      setDraftPlaystyle({ ...draftPlaystyle, bossingWeight: Number(e.target.value) })
                    }
                    className="mt-1.5 w-full accent-[#C89B54]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs">
                    <label htmlFor="slider-defense" className="text-[#B8B2A6]">
                      Glass Cannon vs. Survivability
                    </label>
                    <span className="font-mono text-[#DFB46B] tabular-nums">
                      {draftPlaystyle.defenseWeight}% Defense
                    </span>
                  </div>
                  <input
                    id="slider-defense"
                    type="range"
                    min={0}
                    max={100}
                    value={draftPlaystyle.defenseWeight}
                    onChange={(e) =>
                      setDraftPlaystyle({ ...draftPlaystyle, defenseWeight: Number(e.target.value) })
                    }
                    className="mt-1.5 w-full accent-[#C89B54]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs">
                    <label htmlFor="slider-combo" className="text-[#B8B2A6]">
                      Relaxed 1-Button vs. Combo Rotations
                    </label>
                    <span className="font-mono text-[#DFB46B] tabular-nums">
                      {draftPlaystyle.comboTolerance}% Combo
                    </span>
                  </div>
                  <input
                    id="slider-combo"
                    type="range"
                    min={0}
                    max={100}
                    value={draftPlaystyle.comboTolerance}
                    onChange={(e) =>
                      setDraftPlaystyle({ ...draftPlaystyle, comboTolerance: Number(e.target.value) })
                    }
                    className="mt-1.5 w-full accent-[#C89B54]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="playstyle-notes" className="block text-xs font-medium text-[#B8B2A6]">
                  Personal Playstyle Notes
                </label>
                <textarea
                  id="playstyle-notes"
                  rows={3}
                  value={draftPlaystyle.notes}
                  onChange={(e) => setDraftPlaystyle({ ...draftPlaystyle, notes: e.target.value })}
                  className="mt-1.5 w-full rounded-md border border-[#5C6275] bg-[#0D0E11] px-3 py-2 text-sm text-[#E6E2D8] placeholder-[#7B7F8D] focus:border-[#DFB46B] focus:outline-none"
                  placeholder="Describe what feels clunky, what kills you, or what mechanics you enjoy..."
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-[#5CC08C]" role="status">
                  {savedNotice ? (
                    <span className="inline-flex items-center gap-1">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" /> Playstyle saved to build
                    </span>
                  ) : null}
                </span>
                <button
                  type="button"
                  onClick={handleSavePlaystyle}
                  disabled={savingPlaystyle}
                  className="min-h-[44px] rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingPlaystyle ? 'Saving...' : 'Save Playstyle'}
                </button>
              </div>
            </div>
          </VaalFrame>

          {/* Automated Build Diagnostics */}
          <VaalFrame as="section" tone="default" filigree={false} contentClassName="p-5">
            <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">Build Diagnostics</h2>
            <p className="mt-0.5 text-xs text-[#969187]">Detected from PoE 2 mechanics rules and current gear</p>

            <div className="mt-4 space-y-4">
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#F09199]">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Priority Bottlenecks
                </h3>
                {metrics.weaknesses.length > 0 ? (
                  <ul className="mt-2 space-y-1.5 text-sm text-[#D8D3C8]">
                    {metrics.weaknesses.map((w, i) => (
                      <li key={i} className="leading-snug">
                        • {w}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-sm text-[#969187]">
                    No critical bottlenecks detected across resistances, Spirit, or attributes.
                  </p>
                )}
              </div>

              <div className="border-t border-[#232730] pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#5CC08C]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Build Strengths
                </h3>
                {metrics.strengths.length > 0 ? (
                  <ul className="mt-2 space-y-1.5 text-sm text-[#CFCBC1]">
                    {metrics.strengths.map((s, i) => (
                      <li key={i} className="leading-snug">
                        • {s}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-sm text-[#969187]">
                    Import equipped gear, resistances, and skills to highlight endgame benchmarks.
                  </p>
                )}
              </div>
            </div>
          </VaalFrame>
        </div>
      </div>
    </div>
  );
}
