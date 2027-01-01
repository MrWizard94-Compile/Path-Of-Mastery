import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  Compass,
  Menu,
  RefreshCw,
  Scale,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiProviderInfo,
  ItemSlot,
  PassiveNode,
  PlaystyleProfile,
  Poe2Build,
  PoeItem,
} from './types/poe2';
import { SEED_BUILDS } from './data/seedBuilds';
import { computeBuildMetrics } from './lib/buildEngine';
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
  const [builds, setBuilds] = useState<Poe2Build[]>(SEED_BUILDS);
  const [activeBuildId, setActiveBuildId] = useState<string>(SEED_BUILDS[0].id);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [upgradeSlotFocus, setUpgradeSlotFocus] = useState<ItemSlot | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [providers, setProviders] = useState<AiProviderInfo[]>([
    {
      id: 'built-in',
      label: 'Built-in PoE 2 Engine',
      model: 'Deterministic Theorycraft',
      configured: true,
      envVarHint: 'Always ready',
    },
  ]);
  const [selectedProvider, setSelectedProvider] = useState<AiProviderInfo['id']>('built-in');

  useEffect(() => {
    fetch('/api/builds')
      .then((r) => r.json())
      .then((data: { builds?: Poe2Build[] }) => {
        if (data.builds && data.builds.length > 0) {
          setBuilds(data.builds);
          setActiveBuildId((prev) =>
            data.builds!.some((b) => b.id === prev) ? prev : data.builds![0].id,
          );
        }
      })
      .catch(() => {
        // Keep seeded builds
      });

    fetch('/api/ai/providers')
      .then((r) => r.json())
      .then((data: { providers?: AiProviderInfo[] }) => {
        if (data.providers && data.providers.length > 0) {
          setProviders(data.providers);
          const firstExternal = data.providers.find((p) => p.id !== 'built-in' && p.configured);
          if (firstExternal) setSelectedProvider(firstExternal.id);
        }
      })
      .catch(() => {
        // Keep built-in provider
      });
  }, []);

  const activeBuild = useMemo(
    () => builds.find((b) => b.id === activeBuildId) || builds[0],
    [builds, activeBuildId],
  );

  const metrics = useMemo(() => computeBuildMetrics(activeBuild), [activeBuild]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab, activeBuildId]);

  const persistBuildUpdate = async (buildId: string, patch: Partial<Poe2Build>) => {
    setBuilds((prev) =>
      prev.map((b) => (b.id === buildId ? { ...b, ...patch } : b)),
    );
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
    await persistBuildUpdate(activeBuild.id, { playstyle });
  };

  const handleEquipCandidate = async (candidate: PoeItem) => {
    const existingIdx = activeBuild.items.findIndex((it) => it.slot === candidate.slot);
    const nextItems =
      existingIdx >= 0
        ? activeBuild.items.map((it, i) => (i === existingIdx ? candidate : it))
        : [...activeBuild.items, candidate];
    await persistBuildUpdate(activeBuild.id, { items: nextItems });
  };

  const handleUpdatePassives = async (passiveNodes: PassiveNode[], anointName?: string) => {
    await persistBuildUpdate(activeBuild.id, {
      passiveNodes,
      ...(anointName ? { anointName } : {}),
    });
  };

  const handleBuildImported = (newBuild: Poe2Build) => {
    setBuilds((prev) => {
      const exists = prev.some((b) => b.id === newBuild.id);
      return exists ? prev.map((b) => (b.id === newBuild.id ? newBuild : b)) : [newBuild, ...prev];
    });
    setActiveBuildId(newBuild.id);
    setActiveTab('overview');
  };

  const handleDeleteBuild = async (buildId: string) => {
    if (builds.length <= 1) return;
    try {
      const res = await fetch(`/api/builds/${encodeURIComponent(buildId)}`, { method: 'DELETE' });
      if (res.ok) {
        setBuilds((prev) => {
          const next = prev.filter((b) => b.id !== buildId);
          if (activeBuildId === buildId && next[0]) setActiveBuildId(next[0].id);
          return next;
        });
      }
    } catch {
      // ignore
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
          ExileForge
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

        <ul className="space-y-1.5" aria-label="Character roster">
          {builds.map((b) => {
            const selected = b.id === activeBuild.id;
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
                      Lv.{b.level} · {b.ascendancy}
                    </div>
                  </div>
                </button>
                {builds.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove ${b.characterName}`}
                    onClick={() => handleDeleteBuild(b.id)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-[#6D717E] opacity-0 transition-opacity hover:text-[#E05A64] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Footer note */}
      <div className="border-t border-[#232730] px-5 py-3 text-[11px] text-[#7D7970]">
        Path of Exile 2 · Patch 0.2.1
      </div>
    </div>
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
                ExileForge
              </span>
              <span className="hidden text-[#525663] sm:inline lg:hidden" aria-hidden="true">/</span>
              <span className="hidden truncate font-medium text-[#E6E2D8] sm:inline">{activeNavLabel}</span>
              <span className="hidden text-[#525663] md:inline" aria-hidden="true">/</span>
              <span className="hidden truncate text-[#969187] md:inline">
                {activeBuild.characterName} · {activeBuild.ascendancy}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-3.5 py-2 text-xs font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Import / Sync
          </button>
        </header>

        {/* Active View Canvas */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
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

          {activeTab === 'compendium' && <CompendiumView />}
        </main>
      </div>

      <ImportSyncModal
        open={importOpen}
        activeBuild={activeBuild}
        onClose={() => setImportOpen(false)}
        onBuildImported={handleBuildImported}
      />
    </div>
  );
}
