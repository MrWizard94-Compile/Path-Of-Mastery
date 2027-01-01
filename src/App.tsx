import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Compass,
  ExternalLink,
  Menu,
  RefreshCw,
  Scale,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiProviderInfo,
  BuildMetrics,
  ItemSlot,
  PassiveNode,
  PlaystyleProfile,
  Poe2Build,
  PoeItem,
} from './types/poe2';
import { EMBLEM_URLS } from './lib/stats';
import { decodeBuildFromShareParam } from './lib/buildShare';
import { computeMetricsInWorker } from './engine/workerClient';
import { OverviewView } from './components/OverviewView';
import { ItemUpgradeView } from './components/ItemUpgradeView';
import { PassiveTreeView } from './components/PassiveTreeView';
import { AiAdvisorView } from './components/AiAdvisorView';
import { CompendiumView } from './components/CompendiumView';
import { ImportSyncModal } from './components/ImportSyncModal';

type WorkspaceTab = 'overview' | 'upgrades' | 'tree' | 'advisor' | 'compendium';

const NAV_ITEMS: { id: WorkspaceTab; label: string; icon: typeof Shield }[] = [
  { id: 'overview', label: 'Build Overview', icon: Shield },
  { id: 'upgrades', label: 'Item Upgrades', icon: Scale },
  { id: 'tree', label: 'Passive Tree', icon: Compass },
  { id: 'advisor', label: 'AI Advisor', icon: Bot },
  { id: 'compendium', label: 'Game Compendium', icon: BookOpen },
];

export default function App() {
  const [builds, setBuilds] = useState<Poe2Build[]>([]);
  const [loadingBuilds, setLoadingBuilds] = useState(true);
  const [activeBuildId, setActiveBuildId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [upgradeSlotFocus, setUpgradeSlotFocus] = useState<ItemSlot | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'api' | 'json'>('api');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<BuildMetrics | null>(null);
  const metricsSeqRef = useRef(0);
  const clientOnlyIdsRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    let active = true;

    async function bootstrap() {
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
            setShareNotice('Shared build link could not be decoded.');
          }
        }
      }

      try {
        const resp = await fetch('/api/builds');
        const data = (await resp.json()) as { builds?: Poe2Build[] };
        const serverList = Array.isArray(data.builds) ? data.builds : [];
        const merged = sharedBuild
          ? [sharedBuild, ...serverList.filter((b) => b.id !== sharedBuild!.id)]
          : serverList;
        if (active) {
          setBuilds(merged);
          setActiveBuildId(sharedBuild ? sharedBuild.id : merged[0]?.id || '');
        }
      } catch {
        if (active) {
          setBuilds(sharedBuild ? [sharedBuild] : []);
          setActiveBuildId(sharedBuild ? sharedBuild.id : '');
        }
      } finally {
        if (active) setLoadingBuilds(false);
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

  // Run all build stat calculations off the main thread inside the decoupled Web Worker
  useEffect(() => {
    const seq = ++metricsSeqRef.current;
    if (!activeBuild) {
      setMetrics(null);
      return;
    }
    computeMetricsInWorker(activeBuild)
      .then((computed) => {
        if (metricsSeqRef.current === seq) {
          setMetrics(computed);
        }
      })
      .catch(() => {
        if (metricsSeqRef.current === seq) {
          setMetrics(null);
        }
      });
  }, [activeBuild]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab, activeBuildId]);

  const openImportModal = (tab: 'api' | 'json' = 'api') => {
    setImportTab(tab);
    setImportOpen(true);
  };

  const persistBuildUpdate = async (buildId: string, patch: Partial<Poe2Build>) => {
    setBuilds((prev) => prev.map((b) => (b.id === buildId ? { ...b, ...patch } : b)));
    if (clientOnlyIdsRef.current.has(buildId)) return;
    try {
      const res = await fetch(`/api/builds/${encodeURIComponent(buildId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { build?: Poe2Build };
        if (data.build) {
          setBuilds((prev) => prev.map((b) => (b.id === buildId ? data.build! : b)));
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
    await persistBuildUpdate(activeBuild.id, {
      passiveNodes,
      ...(anointName ? { anointName } : {}),
    });
  };

  const handleBuildImported = (newBuild: Poe2Build) => {
    setShareNotice(null);
    setBuilds((prev) => {
      const exists = prev.some((b) => b.id === newBuild.id);
      return exists ? prev.map((b) => (b.id === newBuild.id ? newBuild : b)) : [newBuild, ...prev];
    });
    setActiveBuildId(newBuild.id);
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

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-[#232730] px-5">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('overview');
            setMobileMenuOpen(false);
          }}
          className="font-display text-lg font-bold tracking-wider text-[#F3EFE6] whitespace-nowrap shrink-0"
        >
          Path Of Mastery
        </a>
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded p-1 text-[#969187] hover:text-[#F3EFE6] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Workspace Navigation */}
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
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1D2028] text-[#DFB46B]'
                  : 'text-[#A8A297] hover:bg-[#181B22] hover:text-[#E6E2D8]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Character Roster */}
      <div className="mt-4 flex-1 overflow-y-auto border-t border-[#232730] p-3">
        <div className="flex items-center justify-between px-2 pb-2">
          <span className="text-xs font-semibold text-[#8E897F]">PoE 2 Characters ({builds.length})</span>
        </div>

        {builds.length === 0 ? (
          <p className="px-2 py-2 text-xs leading-relaxed text-[#7D7970]">
            {loadingBuilds
              ? 'Loading roster...'
              : 'No characters loaded yet. Connect your PoE 2 account or import a BuildPlanner JSON file.'}
          </p>
        ) : (
          <ul className="space-y-1.5" aria-label="Character roster">
            {builds.map((b) => {
              const selected = activeBuild?.id === b.id;
              return (
                <li key={b.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveBuildId(b.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-md border px-2.5 py-2 pr-8 text-left transition-colors ${
                      selected
                        ? 'border-[#C89B54]/60 bg-[#1B1D24]'
                        : 'border-transparent hover:bg-[#181B22]'
                    }`}
                  >
                    <img
                      src={b.emblemUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-8 w-8 shrink-0 rounded border border-[#2F3440] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#F3EFE6]">
                        {b.characterName}
                      </div>
                      <div className="truncate font-mono text-[11px] text-[#8E897F] tabular-nums">
                        {b.level > 0 ? `Lv.${b.level} · ` : ''}
                        {b.ascendancy || b.className}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${b.characterName}`}
                    onClick={() => handleDeleteBuild(b.id)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-[#6D717E] opacity-0 transition-opacity hover:text-[#E05A64] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer note */}
      <div className="border-t border-[#232730] px-5 py-3 text-[11px] text-[#7D7970]">
        Path of Exile 2 Workbench
      </div>
    </div>
  );

  const emptyBuildWorkspace = (
    <section className="relative overflow-hidden rounded-lg border border-[#272B35] bg-[#14161B]">
      <div className="absolute inset-0">
        <img
          src={EMBLEM_URLS.banner}
          alt="Path Of Mastery dark stone workbench backdrop"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover opacity-25"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0D0E11]/75 via-[#14161B]/90 to-[#14161B]" />
      </div>

      <div className="relative flex flex-col items-start gap-5 px-6 py-12 sm:px-10 sm:py-16">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl font-bold tracking-wide text-[#F3EFE6] sm:text-3xl">
            No Path of Exile 2 Build Loaded
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#A8A297]">
            Sync a live character directly from Grinding Gear Games’ official Path of Exile 2 API or import a native{' '}
            <span className="font-mono text-[#CFCBC1]">BuildPlanner</span> JSON file to inspect stats, compare{' '}
            <span className="font-mono text-[#CFCBC1]">Ctrl+C</span> item upgrades, explore your Canvas passive tree with off-thread Web Worker previews, and chat with your AI subscription.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => openImportModal('api')}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2.5 text-sm font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-4 w-4" />
            Connect Official PoE 2 API
          </button>
          <button
            type="button"
            onClick={() => openImportModal('json')}
            className="inline-flex items-center gap-2 rounded-md border border-[#343946] bg-[#1B1E25] px-4 py-2.5 text-sm font-medium text-[#E6E2D8] transition-colors hover:border-[#C89B54] hover:text-[#F5E6C8] whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4 text-[#C89B54]" />
            Import BuildPlanner JSON
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('compendium')}
            className="inline-flex items-center gap-2 rounded-md border border-transparent px-3 py-2.5 text-sm font-medium text-[#A8A297] transition-colors hover:text-[#F3EFE6] whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-4 w-4" />
            Browse Game Compendium
          </button>
        </div>
      </div>
    </section>
  );

  return (
    <div id="top" className="flex min-h-screen bg-[#0D0E11] text-[#E6E2D8]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#232730] bg-[#121419] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-64 border-r border-[#232730] bg-[#121419]">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close backdrop"
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb on Left, 1 Primary Action on Right */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#232730] bg-[#0D0E11]/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md border border-[#272B35] p-1.5 text-[#CFCBC1] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="font-display font-semibold text-[#F3EFE6] lg:hidden whitespace-nowrap shrink-0">
                Path Of Mastery
              </span>
              <span className="hidden text-[#525663] sm:inline lg:hidden" aria-hidden="true">/</span>
              <span className="hidden truncate font-medium text-[#E6E2D8] sm:inline">{activeNavLabel}</span>
              {activeBuild && (
                <>
                  <span className="hidden text-[#525663] md:inline" aria-hidden="true">/</span>
                  <span className="hidden truncate text-[#969187] md:inline">
                    {activeBuild.characterName} · {activeBuild.ascendancy || activeBuild.className}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => openImportModal('api')}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-3.5 py-2 text-xs font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Import / Sync
          </button>
        </header>

        {/* Active View Canvas */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {shareNotice && (
            <div
              role="status"
              className="mb-4 flex items-center justify-between gap-3 rounded-md border border-[#343946] bg-[#14161B] px-4 py-2.5 text-xs text-[#DFB46B]"
            >
              <span>{shareNotice}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setShareNotice(null)}
                className="text-[#8E897F] hover:text-[#F3EFE6]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'compendium' ? (
            <CompendiumView />
          ) : loadingBuilds ? (
            <div className="rounded-lg border border-[#272B35] bg-[#14161B] p-8 text-sm text-[#969187]">
              Loading your Path of Exile 2 builds...
            </div>
          ) : !activeBuild ? (
            emptyBuildWorkspace
          ) : !metrics ? (
            <div className="rounded-lg border border-[#272B35] bg-[#14161B] p-8 text-sm text-[#969187]">
              Calculating build metrics in Web Worker...
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  build={activeBuild}
                  metrics={metrics}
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
                  providers={providers}
                  selectedProvider={selectedProvider}
                  onSelectProvider={setSelectedProvider}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ImportSyncModal
        open={importOpen}
        initialTab={importTab}
        activeBuild={activeBuild}
        onClose={() => setImportOpen(false)}
        onBuildImported={handleBuildImported}
      />
    </div>
  );
}
