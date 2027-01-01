import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Compass,
  ExternalLink,
  FileCode2,
  Flame,
  Menu,
  Plus,
  RefreshCw,
  Scale,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiProviderInfo,
  BuildMetrics,
  CalculationOptions,
  CampaignStage,
  ItemSlot,
  OfficialPassiveTreeBundle,
  PassiveNode,
  PlaystyleProfile,
  Poe2Build,
  PoeItem,
} from './types/poe2';
import {
  CAMPAIGN_STAGE_PENALTIES,
  DEFAULT_CALCULATION_OPTIONS,
  normalizeCalculationOptions,
} from './lib/stats';
import { decodeBuildFromShareParam } from './lib/buildShare';
import { createBloodMageShowcaseBuild } from './lib/showcaseBuilds';
import {
  compactBuildForTransport,
  extractCompactPassives,
  hydrateBuildWithOfficialTree,
  loadOfficialPassiveTree,
} from './lib/passiveTreeData';
import { safeStorage } from './lib/safeStorage';
import { hydrateBuildInWorker } from './engine/workerClient';
import { OverviewView } from './components/OverviewView';
import { ItemUpgradeView } from './components/ItemUpgradeView';
import { PassiveTreeView } from './components/PassiveTreeView';
import { AiAdvisorView } from './components/AiAdvisorView';
import { CompendiumView } from './components/CompendiumView';
import { ImportSyncModal } from './components/ImportSyncModal';
import { ProvenanceModal } from './components/ProvenanceModal';
import { CreateBuildModal } from './components/CreateBuildModal';
import { VaalFrame } from './components/VaalFrame';

type WorkspaceTab = 'overview' | 'upgrades' | 'tree' | 'advisor' | 'compendium';
type FxMode = 'full' | 'low';

const CALC_OPTIONS_STORAGE_KEY = 'pom_calc_options_v3';
const FX_MODE_STORAGE_KEY = 'pom_fx_mode_v1';

const NAV_ITEMS: { id: WorkspaceTab; label: string; icon: typeof Shield }[] = [
  { id: 'overview', label: 'Build Overview', icon: Shield },
  { id: 'upgrades', label: 'Item Upgrades', icon: Scale },
  { id: 'tree', label: 'Passive Tree', icon: Compass },
  { id: 'advisor', label: 'AI Advisor', icon: Bot },
  { id: 'compendium', label: 'Game Compendium', icon: BookOpen },
];

function loadSavedCalculationOptions(): CalculationOptions {
  if (typeof window === 'undefined') return DEFAULT_CALCULATION_OPTIONS;
  try {
    const raw = safeStorage.getItem(CALC_OPTIONS_STORAGE_KEY);
    if (!raw) return DEFAULT_CALCULATION_OPTIONS;
    return normalizeCalculationOptions(JSON.parse(raw) as Partial<CalculationOptions>);
  } catch {
    return DEFAULT_CALCULATION_OPTIONS;
  }
}

function loadSavedFxMode(): FxMode {
  if (typeof window === 'undefined') return 'full';
  const raw = safeStorage.getItem(FX_MODE_STORAGE_KEY);
  if (raw === 'low' || raw === 'full') return raw;
  return 'full';
}

export default function App() {
  const [builds, setBuilds] = useState<Poe2Build[]>([]);
  const [loadingBuilds, setLoadingBuilds] = useState(true);
  const [activeBuildId, setActiveBuildId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [upgradeSlotFocus, setUpgradeSlotFocus] = useState<ItemSlot | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'api' | 'json'>('api');
  const [createOpen, setCreateOpen] = useState(false);
  const [loadingShowcase, setLoadingShowcase] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<BuildMetrics | null>(null);
  const [calcOptions, setCalcOptions] = useState<CalculationOptions>(loadSavedCalculationOptions);
  const [fxMode, setFxMode] = useState<FxMode>(loadSavedFxMode);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [questRewardsOpen, setQuestRewardsOpen] = useState(false);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [provenanceSection, setProvenanceSection] = useState<'formulas' | 'unmodeled'>('formulas');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [officialTree, setOfficialTree] = useState<OfficialPassiveTreeBundle | null>(null);

  const metricsSeqRef = useRef(0);
  const clientOnlyIdsRef = useRef<Set<string>>(new Set());
  const officialTreeRef = useRef<OfficialPassiveTreeBundle | null>(null);

  const [providers, setProviders] = useState<AiProviderInfo[]>([
    {
      id: 'built-in',
      label: 'Built-in PoE 2 Engine',
      model: 'Deterministic Theorycraft',
      configured: true,
      envVarHint: 'Always ready (client Web Worker)',
    },
  ]);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderInfo['id']>('built-in');

  // Track OS prefers-reduced-motion cleanly
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mql.matches);
    sync();
    mql.addEventListener('change', sync);
    return () => mql.removeEventListener('change', sync);
  }, []);

  const effectiveFx: FxMode = prefersReducedMotion ? 'low' : fxMode;

  // Persist user calculation preferences & FX preference locally via safeStorage
  useEffect(() => {
    safeStorage.setItem(CALC_OPTIONS_STORAGE_KEY, JSON.stringify(calcOptions));
  }, [calcOptions]);

  useEffect(() => {
    safeStorage.setItem(FX_MODE_STORAGE_KEY, fxMode);
  }, [fxMode]);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      const treePromise = loadOfficialPassiveTree()
        .then((bundle) => {
          officialTreeRef.current = bundle;
          if (active) setOfficialTree(bundle);
          return bundle;
        })
        .catch(() => null);

      let sharedBuild: Poe2Build | null = null;
      const params = new URLSearchParams(window.location.search);
      const shareToken = params.get('b');
      if (shareToken) {
        try {
          sharedBuild = await decodeBuildFromShareParam(shareToken);
          clientOnlyIdsRef.current.add(sharedBuild.id);
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
          if (active) {
            setShareNotice(`Loaded shared build "${sharedBuild.characterName}" client-side.`);
          }
        } catch {
          if (active) {
            setShareNotice('Shared build link could not be decoded or exceeded safety limits.');
          }
        }
      }

      const [treeBundle, serverList] = await Promise.all([
        treePromise,
        fetch('/api/builds')
          .then((resp) => resp.json() as Promise<{ builds?: Poe2Build[] }>)
          .then((data) => (Array.isArray(data.builds) ? data.builds : []))
          .catch(() => [] as Poe2Build[]),
      ]);

      const mergedRaw = sharedBuild
        ? [sharedBuild, ...serverList.filter((b) => b.id !== sharedBuild!.id)]
        : serverList;
      const merged = mergedRaw.map((b) => hydrateBuildWithOfficialTree(b, treeBundle));

      if (active) {
        setBuilds(merged);
        setActiveBuildId(sharedBuild ? sharedBuild.id : merged[0]?.id || '');
        setLoadingBuilds(false);
      }
    }

    bootstrap();

    fetch('/api/ai/providers')
      .then((r) => r.json())
      .then((data: { providers?: AiProviderInfo[] }) => {
        if (active && data.providers && data.providers.length > 0) {
          setProviders(data.providers);
          const firstExternal = data.providers.find((p) => p.id !== 'built-in' && p.configured);
          if (firstExternal) setSelectedProvider(firstExternal.id);
        }
      })
      .catch(() => {
        // Keep built-in client worker provider
      });

    return () => {
      active = false;
    };
  }, []);

  const activeBuild = useMemo(
    () => builds.find((b) => b.id === activeBuildId) || builds[0] || null,
    [builds, activeBuildId],
  );

  // Hydrate the active build & passive tree graph into the Web Worker once per build/options change
  useEffect(() => {
    const seq = ++metricsSeqRef.current;
    if (!activeBuild) {
      setMetrics(null);
      return;
    }
    hydrateBuildInWorker(activeBuild, calcOptions)
      .then((computed) => {
        if (metricsSeqRef.current === seq) {
          setMetrics(computed);
          const modeLabel =
            computed.calculationMode === 'strict' ? 'Strict Verified' : 'Projected Estimates';
          const chaosLabel =
            computed.pools.chaos === 'Immune'
              ? 'Chaos Immune'
              : `Chaos pool ${computed.pools.chaos}`;
          setLiveAnnouncement(
            `${activeBuild.characterName} updated in ${modeLabel} mode: Life ${computed.life}, Energy Shield ${computed.energyShield}, Phys/Ele pool ${computed.pools.physical}, ${chaosLabel}, Resistances ${computed.resistances.fire}% Fire, ${computed.resistances.cold}% Cold, ${computed.resistances.lightning}% Lightning, ${computed.resistances.chaos}% Chaos.`,
          );
        }
      })
      .catch(() => {
        if (metricsSeqRef.current === seq) {
          setMetrics(null);
        }
      });
  }, [activeBuild, calcOptions]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab, activeBuildId]);

  const openImportModal = (tab: 'api' | 'json' = 'api') => {
    setImportTab(tab);
    setImportOpen(true);
  };

  const openProvenance = (section: 'formulas' | 'unmodeled' = 'formulas') => {
    setProvenanceSection(section);
    setProvenanceOpen(true);
  };

  const persistNewBuildToServer = async (candidate: Poe2Build): Promise<Poe2Build> => {
    const compactPayload = compactBuildForTransport(candidate);
    try {
      const res = await fetch('/api/builds/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawJson: JSON.stringify(compactPayload) }),
      });
      if (res.ok) {
        const data = (await res.json()) as { build?: Poe2Build };
        if (data.build) {
          return hydrateBuildWithOfficialTree(data.build, officialTreeRef.current);
        }
      }
    } catch {
      // Fallback gracefully to client-side roster if server is unreachable
    }
    clientOnlyIdsRef.current.add(candidate.id);
    return hydrateBuildWithOfficialTree(candidate, officialTreeRef.current);
  };

  const handleCreateNewBuild = async (created: Poe2Build, campaignStage: CampaignStage) => {
    const saved = await persistNewBuildToServer(created);
    setCalcOptions((prev) => ({ ...prev, campaignStage }));
    handleBuildImported(saved);
    setMobileMenuOpen(false);
  };

  const handleLoadShowcaseBuild = async () => {
    if (loadingShowcase) return;
    setLoadingShowcase(true);
    try {
      const existing = builds.find(
        (b) => b.characterName === 'SanguineVesper' && b.ascendancy === 'Blood Mage',
      );
      if (existing) {
        setActiveBuildId(existing.id);
        setActiveTab('overview');
        setMobileMenuOpen(false);
        return;
      }
      const tree = officialTreeRef.current || (await loadOfficialPassiveTree().catch(() => null));
      if (tree && !officialTreeRef.current) {
        officialTreeRef.current = tree;
        setOfficialTree(tree);
      }
      const showcase = createBloodMageShowcaseBuild(tree);
      const saved = await persistNewBuildToServer(showcase);
      handleBuildImported(saved);
      setMobileMenuOpen(false);
    } finally {
      setLoadingShowcase(false);
    }
  };

  const persistBuildUpdate = async (
    buildId: string,
    localPatch: Partial<Poe2Build>,
    transportPatch?: Partial<Poe2Build>,
  ) => {
    setBuilds((prev) => prev.map((b) => (b.id === buildId ? { ...b, ...localPatch } : b)));
    if (clientOnlyIdsRef.current.has(buildId)) return;
    try {
      const res = await fetch(`/api/builds/${encodeURIComponent(buildId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(transportPatch ?? localPatch),
      });
      if (res.ok) {
        const data = (await res.json()) as { build?: Poe2Build };
        if (data.build) {
          const hydrated = hydrateBuildWithOfficialTree(data.build, officialTreeRef.current);
          setBuilds((prev) => prev.map((b) => (b.id === buildId ? hydrated : b)));
        }
      }
    } catch {
      // Optimistic client update retained
    }
  };

  const handleSavePlaystyle = async (playstyle: PlaystyleProfile) => {
    if (!activeBuild) return;
    await persistBuildUpdate(activeBuild.id, { playstyle });
  };

  const handleEquipCandidate = async (candidate: PoeItem) => {
    if (!activeBuild) return;
    const existingIdx = activeBuild.items.findIndex((it) => it.slot === candidate.slot);
    const nextItems =
      existingIdx >= 0
        ? activeBuild.items.map((it, i) => (i === existingIdx ? candidate : it))
        : [...activeBuild.items, candidate];
    await persistBuildUpdate(activeBuild.id, { items: nextItems });
  };

  const handleUpdatePassives = async (passiveNodes: PassiveNode[], anointName?: string) => {
    if (!activeBuild) return;
    const isOfficial = Boolean(activeBuild.treePatchVersion) || passiveNodes.length > 2000;
    const compactPassives = extractCompactPassives(passiveNodes);
    const localPatch: Partial<Poe2Build> = {
      passiveNodes,
      passives: compactPassives,
      ...(anointName ? { anointName } : {}),
    };
    const transportPatch: Partial<Poe2Build> = isOfficial
      ? {
          passives: compactPassives,
          passiveNodes: [],
          treePatchVersion: activeBuild.treePatchVersion || officialTreeRef.current?.patchVersion || '1.0.1',
          ...(anointName ? { anointName } : {}),
        }
      : localPatch;
    await persistBuildUpdate(activeBuild.id, localPatch, transportPatch);
  };

  const handleBuildImported = (newBuild: Poe2Build) => {
    const hydrated = hydrateBuildWithOfficialTree(newBuild, officialTreeRef.current);
    setShareNotice(null);
    setBuilds((prev) => {
      const exists = prev.some((b) => b.id === hydrated.id);
      return exists ? prev.map((b) => (b.id === hydrated.id ? hydrated : b)) : [hydrated, ...prev];
    });
    setActiveBuildId(hydrated.id);
    setActiveTab('overview');
  };

  const handleDeleteBuild = async (buildId: string) => {
    const next = builds.filter((b) => b.id !== buildId);
    setBuilds(next);
    if (activeBuildId === buildId) {
      setActiveBuildId(next[0]?.id || '');
    }
    if (clientOnlyIdsRef.current.has(buildId)) {
      clientOnlyIdsRef.current.delete(buildId);
      return;
    }
    try {
      await fetch(`/api/builds/${encodeURIComponent(buildId)}`, { method: 'DELETE' });
    } catch {
      // ignore transient network errors
    }
  };

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Build Overview';

  const activeQuestCount =
    (calcOptions.questRewards.act1ColdRes ? 1 : 0) +
    (calcOptions.questRewards.act2LightningRes ? 1 : 0) +
    (calcOptions.questRewards.act3FireRes ? 1 : 0) +
    (calcOptions.questRewards.act4TattooEleRes ? 1 : 0);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0B0D14]">
      <div className="flex h-14 items-center justify-between border-b border-[#252B3B] px-4">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('overview');
            setMobileMenuOpen(false);
          }}
          className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-wider text-[#F5EFE2] whitespace-nowrap shrink-0"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 28 28"
            className="h-5 w-5 shrink-0 text-[#F0C165]"
            fill="none"
          >
            <circle cx="14" cy="14" r="11" stroke="currentColor" strokeWidth="1.5" />
            <circle
              cx="14"
              cy="14"
              r="6.5"
              stroke="#22D3EE"
              strokeWidth="1.2"
              strokeDasharray="3 2.5"
            />
            <polygon points="14,5 16.5,14 14,23 11.5,14" fill="currentColor" />
          </svg>
          <span>Path Of Mastery</span>
        </a>
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6478] text-[#CFCBC1] hover:border-[#F0C165] hover:text-[#F5EFE2] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Workspace Navigation with Glowing Plasma Active Indicator */}
      <nav aria-label="Workspace sections" className="space-y-1 p-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[44px] w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border border-[#D9A74E]/80 bg-gradient-to-r from-[#231D12]/90 via-[#151925] to-[#111521] text-[#F7D488] shadow-[inset_0_1px_0_rgba(240,193,101,0.3)]'
                  : 'border border-transparent text-[#9FA5B5] hover:border-[#343C50] hover:bg-[#141824] hover:text-[#ECE8DF]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-2 right-2 w-1 rounded-full bg-[#22D3EE] shadow-[0_0_8px_#22D3EE]"
                />
              )}
              <Icon
                className={`h-4 w-4 shrink-0 ${active ? 'text-[#F0C165]' : 'text-[#838A9E]'}`}
                aria-hidden="true"
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Zero-API-Key Quick Build Actions + Character Roster */}
      <div className="mt-2 flex-1 overflow-y-auto border-t border-[#252B3B] p-3">
        <div className="mb-3 grid grid-cols-1 gap-2">
          <button
            type="button"
            data-testid="sidebar-create-build-btn"
            onClick={() => {
              setCreateOpen(true);
              setMobileMenuOpen(false);
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md bg-[#F0C165] px-3 py-2 text-xs font-semibold text-[#090A0F] transition-colors hover:bg-[#F7D488] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Create New Build
          </button>
          <button
            type="button"
            data-testid="sidebar-load-showcase-btn"
            disabled={loadingShowcase}
            onClick={handleLoadShowcaseBuild}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md border border-[#22D3EE]/70 bg-[#0E1822] px-3 py-2 text-xs font-medium text-[#7AEAF8] transition-colors hover:border-[#22D3EE] hover:bg-[#132331] disabled:opacity-60 whitespace-nowrap"
          >
            <Flame className="h-3.5 w-3.5 shrink-0 text-[#F43F5E]" aria-hidden="true" />
            {loadingShowcase ? 'Loading Showcase...' : 'Showcase (Lv. 70 Blood Mage)'}
          </button>
        </div>

        <div className="flex items-center justify-between px-1 pb-2">
          <span className="text-xs font-semibold text-[#8E95A8]">PoE 2 Characters ({builds.length})</span>
        </div>

        {builds.length === 0 ? (
          <p className="px-1 py-2 text-xs leading-relaxed text-[#7E8598]">
            {loadingBuilds
              ? 'Loading roster...'
              : 'Create a build from scratch, load the Lv. 70 Blood Mage showcase, or import via PoE 2 API / JSON.'}
          </p>
        ) : (
          <ul className="space-y-1.5" aria-label="Character roster">
            {builds.map((b) => {
              const selected = activeBuild?.id === b.id;
              return (
                <li key={b.id} className="group relative flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveBuildId(b.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'border-[#F0C165] bg-[#171A24] shadow-[inset_0_1px_0_rgba(240,193,101,0.28)]'
                        : 'border-transparent hover:border-[#495168] hover:bg-[#141824]'
                    }`}
                  >
                    <img
                      src={b.emblemUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-8 w-8 shrink-0 rounded border border-[#5C6478] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#F5EFE2]">
                        {b.characterName}
                      </div>
                      <div className="truncate font-mono text-[11px] text-[#9AA0B0] tabular-nums">
                        {b.level > 0 ? `Lv.${b.level} · ` : ''}
                        {b.ascendancy || b.className}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${b.characterName}`}
                    onClick={() => handleDeleteBuild(b.id)}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-[#9AA0B0] opacity-90 transition-opacity hover:bg-[#2A151B] hover:text-[#F43F5E] focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* GGG Required Non-Affiliation Notice */}
      <div className="border-t border-[#252B3B] px-4 py-3 text-[11px] leading-snug text-[#888F9F]">
        Not affiliated with or endorsed by Grinding Gear Games.
      </div>
    </div>
  );

  const emptyBuildWorkspace = (
    <VaalFrame
      tone="gold"
      data-testid="astrolabe-command-console"
      className="my-2"
      contentClassName="relative overflow-hidden px-6 py-10 sm:px-10 sm:py-14"
    >
      {/* Subtle Animated Precursor Astrolabe Concentric Calibration Rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-[420px] w-[420px] opacity-35 sm:-right-12 sm:-top-16"
      >
        <svg viewBox="0 0 400 400" className="h-full w-full" fill="none">
          <g className="fx-astrolabe-cw">
            <circle cx="200" cy="200" r="182" stroke="#F0C165" strokeWidth="1" strokeDasharray="6 10" />
            <circle cx="200" cy="200" r="146" stroke="#5C6478" strokeWidth="0.9" />
            <line x1="200" y1="8" x2="200" y2="36" stroke="#F0C165" strokeWidth="1.5" />
            <line x1="200" y1="364" x2="200" y2="392" stroke="#F0C165" strokeWidth="1.5" />
            <line x1="8" y1="200" x2="36" y2="200" stroke="#F0C165" strokeWidth="1.5" />
            <line x1="364" y1="200" x2="392" y2="200" stroke="#F0C165" strokeWidth="1.5" />
          </g>
          <g className="fx-astrolabe-ccw">
            <circle cx="200" cy="200" r="108" stroke="#22D3EE" strokeWidth="1.1" strokeDasharray="16 8 3 8" />
            <circle cx="200" cy="200" r="64" stroke="#F0C165" strokeWidth="0.9" strokeOpacity="0.8" />
            <polygon points="200,130 214,200 200,270 186,200" stroke="#F0C165" strokeWidth="1" fill="rgba(240,193,101,0.06)" />
          </g>
        </svg>
      </div>

      <div className="relative max-w-2xl space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#22D3EE]">
          <span>Precursor Astrolabe Command Console</span>
          <span aria-hidden="true" className="text-[#5C6478]">·</span>
          <span className="text-[#F0C165]">Zero API Keys Required</span>
        </div>

        <h1 className="font-display text-2xl font-bold tracking-wide text-[#F7F3EA] sm:text-4xl">
          Forge or Inspect Your Path of Exile 2 Build
        </h1>

        <p className="text-sm leading-relaxed text-[#C2C7D4]">
          Launch straight into the tactical Vitals HUD, compare{' '}
          <span className="font-mono text-[#F7D488]">Ctrl+C</span> item upgrades with exact local-vs-global math, and route a{' '}
          <span className="font-mono text-[#7AEAF8]">5,629-node</span> official PoE 2 1.0.1 passive tree off-thread in your browser.
        </p>

        {/* Two Zero-API-Key Primary Entry Points */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            data-testid="empty-create-build-btn"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-md bg-[#F0C165] px-5 py-2.5 text-sm font-semibold text-[#090A0F] shadow-[0_0_24px_-6px_rgba(240,193,101,0.55)] transition-colors hover:bg-[#F7D488] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create New Build
          </button>

          <button
            type="button"
            data-testid="empty-load-showcase-btn"
            disabled={loadingShowcase}
            onClick={handleLoadShowcaseBuild}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-md border border-[#22D3EE] bg-[#0F1E2A] px-5 py-2.5 text-sm font-semibold text-[#9AF2FD] shadow-[0_0_24px_-8px_rgba(34,211,238,0.45)] transition-colors hover:bg-[#142A3A] hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Flame className="h-4 w-4 text-[#F43F5E]" aria-hidden="true" />
            {loadingShowcase ? 'Loading Showcase...' : 'Load Showcase Build (Lv. 70 Blood Mage)'}
          </button>
        </div>

        {/* Secondary Sync & Compendium Links */}
        <div className="flex flex-wrap items-center gap-3 border-t border-[#252C3D] pt-5">
          <button
            type="button"
            onClick={() => openImportModal('api')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#5C6478] bg-[#131722] px-3.5 py-2 text-xs font-medium text-[#ECE8DF] transition-colors hover:border-[#F0C165] hover:text-[#F7D488] whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#F0C165]" aria-hidden="true" />
            Connect Official PoE 2 API
          </button>
          <button
            type="button"
            onClick={() => openImportModal('json')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#5C6478] bg-[#131722] px-3.5 py-2 text-xs font-medium text-[#ECE8DF] transition-colors hover:border-[#F0C165] hover:text-[#F7D488] whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            Import .build / JSON
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('compendium')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#495168] px-3.5 py-2 text-xs font-medium text-[#C2C7D4] transition-colors hover:border-[#F0C165] hover:text-[#F5EFE2] whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Browse Game Compendium
          </button>
        </div>
      </div>
    </VaalFrame>
  );

  return (
    <div id="top" data-fx={effectiveFx} className="flex min-h-screen bg-[#090A0F] text-[#ECE8DF]">
      {/* Accessible Polite Live Region for Worker Metric Updates */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="metrics-live-announcer"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>

      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#252B3B] bg-[#0B0D14] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-72 border-r border-[#3E465C] bg-[#0B0D14]">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation drawer backdrop"
            className="flex-1 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Compact 56px sticky header (<= 7% viewport height on mobile) */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-[#2A3144] bg-[#090A0F]/95 px-3 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6478] text-[#ECE8DF] hover:border-[#F0C165] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="font-display font-semibold text-[#F5EFE2] lg:hidden whitespace-nowrap shrink-0">
                Path Of Mastery
              </span>
              <span className="hidden text-[#525A70] sm:inline lg:hidden" aria-hidden="true">
                /
              </span>
              <span className="hidden truncate font-medium text-[#ECE8DF] sm:inline">{activeNavLabel}</span>
              {activeBuild && (
                <>
                  <span className="hidden text-[#525A70] md:inline" aria-hidden="true">
                    /
                  </span>
                  <span className="hidden truncate text-[#A5ACBE] md:inline">
                    {activeBuild.characterName} · {activeBuild.ascendancy || activeBuild.className}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => openImportModal('api')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#F0C165] px-3.5 py-2 text-xs font-semibold text-[#090A0F] transition-colors hover:bg-[#F7D488] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Import / Sync
          </button>
        </header>

        {/* Active View Canvas */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
          {shareNotice && (
            <div
              role="status"
              className="mb-4 flex items-center justify-between gap-3 rounded-md border border-[#D9A74E]/80 bg-[#141720] px-4 py-2.5 text-xs text-[#F7D488]"
            >
              <span>{shareNotice}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setShareNotice(null)}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-[#A5ACBE] hover:text-[#F5EFE2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Non-Sticky Calculation Mode, Campaign Stage, Quest Rewards, FX Toggle & Provenance Controls */}
          {activeTab !== 'compendium' && activeBuild && metrics && (
            <VaalFrame
              as="section"
              aria-label="Calculation settings and provenance"
              filigree={false}
              className="mb-5"
              contentClassName="p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Strict Verified vs. Projected Estimates Toggle */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div
                    role="group"
                    aria-label="Calculation mode"
                    className="inline-flex rounded-md border border-[#5C6478] bg-[#090A0F] p-0.5"
                  >
                    <button
                      type="button"
                      data-testid="mode-strict-btn"
                      aria-pressed={calcOptions.mode === 'strict'}
                      onClick={() => setCalcOptions((prev) => ({ ...prev, mode: 'strict' }))}
                      className={`min-h-[38px] rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        calcOptions.mode === 'strict'
                          ? 'bg-[#F0C165] text-[#090A0F]'
                          : 'text-[#C2C7D4] hover:text-[#F5EFE2]'
                      }`}
                    >
                      Strict Verified
                    </button>
                    <button
                      type="button"
                      data-testid="mode-projected-btn"
                      aria-pressed={calcOptions.mode === 'projected'}
                      onClick={() => setCalcOptions((prev) => ({ ...prev, mode: 'projected' }))}
                      className={`min-h-[38px] rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        calcOptions.mode === 'projected'
                          ? 'bg-[#F0C165] text-[#090A0F]'
                          : 'text-[#C2C7D4] hover:text-[#F5EFE2]'
                      }`}
                    >
                      Projected Estimates
                    </button>
                  </div>

                  {/* Campaign Stage Selector */}
                  <div className="flex items-center gap-1.5">
                    <label htmlFor="campaign-stage-select" className="sr-only">
                      Campaign stage resistance penalty
                    </label>
                    <select
                      id="campaign-stage-select"
                      data-testid="campaign-stage-select"
                      value={calcOptions.campaignStage}
                      onChange={(e) =>
                        setCalcOptions((prev) => ({
                          ...prev,
                          campaignStage: e.target.value as CampaignStage,
                        }))
                      }
                      className="min-h-[40px] rounded-md border border-[#5C6478] bg-[#090A0F] px-2.5 py-1.5 text-xs text-[#ECE8DF] focus:border-[#F0C165] focus:outline-none"
                    >
                      {(Object.keys(CAMPAIGN_STAGE_PENALTIES) as CampaignStage[]).map((stage) => (
                        <option key={stage} value={stage}>
                          {CAMPAIGN_STAGE_PENALTIES[stage].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Permanent Campaign Quest Rewards Toggle */}
                  <button
                    type="button"
                    data-testid="quest-rewards-toggle"
                    aria-expanded={questRewardsOpen}
                    onClick={() => setQuestRewardsOpen((prev) => !prev)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#5C6478] bg-[#141824] px-3 py-1.5 text-xs font-medium text-[#ECE8DF] hover:border-[#F0C165] whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#F0C165]" aria-hidden="true" />
                    Quests ({activeQuestCount}/4 Res · +{calcOptions.questRewards.campaignSpiritBonus} Spirit)
                  </button>

                  {/* Projected Mode Reference Hit Size */}
                  {calcOptions.mode === 'projected' && (
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="ref-hit-damage" className="text-xs text-[#A5ACBE] whitespace-nowrap">
                        Ref. Hit
                      </label>
                      <input
                        id="ref-hit-damage"
                        data-testid="reference-hit-input"
                        type="number"
                        min={100}
                        max={100000}
                        step={100}
                        value={calcOptions.referenceHitDamage}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            setCalcOptions((prev) =>
                              normalizeCalculationOptions({
                                ...prev,
                                referenceHitDamage: parsed,
                              }),
                            );
                          }
                        }}
                        className="min-h-[40px] w-24 rounded-md border border-[#5C6478] bg-[#090A0F] px-2.5 py-1.5 font-mono text-xs text-[#ECE8DF] tabular-nums focus:border-[#F0C165] focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* FX Mode Toggle + Provenance & Unmodeled Mods Badge */}
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="Visual effects intensity"
                    className="inline-flex items-center rounded-md border border-[#5C6478] bg-[#090A0F] p-0.5"
                  >
                    <span className="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-[#9AA0B0]">
                      <Sparkles className="h-3 w-3 text-[#22D3EE]" aria-hidden="true" />
                      FX
                    </span>
                    <button
                      type="button"
                      data-testid="fx-mode-full-btn"
                      aria-pressed={fxMode === 'full'}
                      onClick={() => setFxMode('full')}
                      className={`min-h-[34px] rounded px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                        fxMode === 'full'
                          ? 'bg-[#22D3EE] text-[#090A0F]'
                          : 'text-[#B4BACB] hover:text-[#F5EFE2]'
                      }`}
                    >
                      Full
                    </button>
                    <button
                      type="button"
                      data-testid="fx-mode-low-btn"
                      aria-pressed={fxMode === 'low'}
                      onClick={() => setFxMode('low')}
                      className={`min-h-[34px] rounded px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                        fxMode === 'low'
                          ? 'bg-[#5C6478] text-[#F5EFE2]'
                          : 'text-[#B4BACB] hover:text-[#F5EFE2]'
                      }`}
                    >
                      Low
                    </button>
                  </div>

                  {metrics.unmodeledMods.length > 0 && (
                    <button
                      type="button"
                      data-testid="unmodeled-mods-badge"
                      onClick={() => openProvenance('unmodeled')}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#F0C165] bg-[#251D10] px-3 py-1.5 text-xs font-semibold text-[#F7D488] hover:bg-[#312614] whitespace-nowrap"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {metrics.unmodeledMods.length} Unmodeled Mod
                      {metrics.unmodeledMods.length === 1 ? '' : 's'}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="inspect-formulas-btn"
                    onClick={() => openProvenance('formulas')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#5C6478] bg-[#141824] px-3 py-1.5 text-xs font-medium text-[#ECE8DF] hover:border-[#F0C165] whitespace-nowrap"
                  >
                    <FileCode2 className="h-3.5 w-3.5 text-[#F0C165]" aria-hidden="true" />
                    Formulas
                  </button>
                </div>
              </div>

              {/* Expandable Real PoE 2 Permanent Quest Rewards Panel */}
              {questRewardsOpen && (
                <div
                  data-testid="quest-rewards-panel"
                  className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-[#252C3D] pt-3 text-xs text-[#D8DCE6]"
                >
                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={calcOptions.questRewards.act1ColdRes}
                      onChange={(e) =>
                        setCalcOptions((prev) => ({
                          ...prev,
                          questRewards: { ...prev.questRewards, act1ColdRes: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-[#F0C165]"
                    />
                    <span>Act 1: +10% Cold</span>
                  </label>

                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={calcOptions.questRewards.act2LightningRes}
                      onChange={(e) =>
                        setCalcOptions((prev) => ({
                          ...prev,
                          questRewards: { ...prev.questRewards, act2LightningRes: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-[#F0C165]"
                    />
                    <span>Act 2: +10% Lightning</span>
                  </label>

                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={calcOptions.questRewards.act3FireRes}
                      onChange={(e) =>
                        setCalcOptions((prev) => ({
                          ...prev,
                          questRewards: { ...prev.questRewards, act3FireRes: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-[#F0C165]"
                    />
                    <span>Act 3: +10% Fire</span>
                  </label>

                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={calcOptions.questRewards.act4TattooEleRes}
                      onChange={(e) =>
                        setCalcOptions((prev) => ({
                          ...prev,
                          questRewards: { ...prev.questRewards, act4TattooEleRes: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-[#F0C165]"
                    />
                    <span>Act 4 Tattoos: +5% All Ele</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <label htmlFor="quest-spirit-bonus" className="text-[#A5ACBE]">
                      Campaign Spirit:
                    </label>
                    <select
                      id="quest-spirit-bonus"
                      value={calcOptions.questRewards.campaignSpiritBonus}
                      onChange={(e) =>
                        setCalcOptions((prev) => ({
                          ...prev,
                          questRewards: {
                            ...prev.questRewards,
                            campaignSpiritBonus: Number(e.target.value) as 0 | 30 | 60 | 100,
                          },
                        }))
                      }
                      className="min-h-[36px] rounded border border-[#5C6478] bg-[#090A0F] px-2 py-1 font-mono text-xs text-[#ECE8DF]"
                    >
                      <option value={0}>0 (Pre-King in the Mists)</option>
                      <option value={30}>+30 (Act 1)</option>
                      <option value={60}>+60 (Acts 1 &amp; 3)</option>
                      <option value={100}>+100 (Full Campaign)</option>
                    </select>
                  </div>
                </div>
              )}
            </VaalFrame>
          )}

          {activeTab === 'compendium' ? (
            <CompendiumView />
          ) : loadingBuilds ? (
            <VaalFrame contentClassName="p-8 text-sm text-[#A5ACBE]">
              Loading your Path of Exile 2 builds...
            </VaalFrame>
          ) : !activeBuild ? (
            emptyBuildWorkspace
          ) : !metrics ? (
            <VaalFrame contentClassName="p-8 text-sm text-[#A5ACBE]">
              Calculating build metrics in Web Worker...
            </VaalFrame>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  build={activeBuild}
                  metrics={metrics}
                  calcOptions={calcOptions}
                  fxEnabled={effectiveFx === 'full'}
                  onOpenProvenance={openProvenance}
                  onSavePlaystyle={handleSavePlaystyle}
                  onJumpToUpgrade={(slot) => {
                    setUpgradeSlotFocus(slot);
                    setActiveTab('upgrades');
                  }}
                  onJumpToTree={() => setActiveTab('tree')}
                  onJumpToAdvisor={() => setActiveTab('advisor')}
                />
              )}

              {activeTab === 'upgrades' && (
                <ItemUpgradeView
                  build={activeBuild}
                  metrics={metrics}
                  calcOptions={calcOptions}
                  fxEnabled={effectiveFx === 'full'}
                  initialSlot={upgradeSlotFocus}
                  providers={providers}
                  selectedProvider={selectedProvider}
                  onSelectProvider={setSelectedProvider}
                  onEquipCandidate={handleEquipCandidate}
                />
              )}

              {activeTab === 'tree' && (
                <PassiveTreeView
                  build={activeBuild}
                  metrics={metrics}
                  calcOptions={calcOptions}
                  officialTree={officialTree}
                  fxEnabled={effectiveFx === 'full'}
                  providers={providers}
                  selectedProvider={selectedProvider}
                  onSelectProvider={setSelectedProvider}
                  onUpdatePassives={handleUpdatePassives}
                />
              )}

              {activeTab === 'advisor' && (
                <AiAdvisorView
                  build={activeBuild}
                  metrics={metrics}
                  calcOptions={calcOptions}
                  providers={providers}
                  selectedProvider={selectedProvider}
                  onSelectProvider={setSelectedProvider}
                />
              )}
            </>
          )}
        </main>
      </div>

      <CreateBuildModal
        open={createOpen}
        initialCampaignStage={calcOptions.campaignStage}
        officialTree={officialTree}
        onClose={() => setCreateOpen(false)}
        onCreateBuild={handleCreateNewBuild}
      />

      <ImportSyncModal
        open={importOpen}
        initialTab={importTab}
        activeBuild={activeBuild}
        onClose={() => setImportOpen(false)}
        onBuildImported={handleBuildImported}
      />

      {metrics && (
        <ProvenanceModal
          open={provenanceOpen}
          metrics={metrics}
          focusSection={provenanceSection}
          onClose={() => setProvenanceOpen(false)}
        />
      )}
    </div>
  );
}
