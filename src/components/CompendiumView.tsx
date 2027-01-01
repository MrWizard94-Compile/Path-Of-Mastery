import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, RefreshCw, Search } from 'lucide-react';
import type { CompendiumClass, CompendiumGem, CompendiumMechanic } from '../types/poe2';

interface VersionedGameDataBundle {
  schemaVersion: string;
  bundleVersion: string;
  patchVersion: string;
  leagueName: string;
  checksum: string;
  generatedAt: string;
  passiveTreeMeta?: {
    sourceRepo: string;
    patchVersion: string;
    commitSha: string;
    shortSha: string;
    nodeCount: number;
    keystoneCount: number;
    notableCount: number;
    jewelCount: number;
    ascendancyCount: number;
    recipeCount: number;
    curvedArcCount: number;
  };
  gems: CompendiumGem[];
  mechanics: CompendiumMechanic[];
  classes: CompendiumClass[];
}

interface LeagueMeta {
  lastCheckedAt: string;
  liveLeagues: string[];
}

export function CompendiumView() {
  const [subTab, setSubTab] = useState<'gems' | 'mechanics' | 'classes'>('gems');
  const [search, setSearch] = useState('');
  const [gemTypeFilter, setGemTypeFilter] = useState<'All' | 'Active Skill' | 'Support' | 'Spirit'>('All');
  const [attrFilter, setAttrFilter] = useState<'All' | 'Strength' | 'Dexterity' | 'Intelligence' | 'Hybrid'>('All');
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(true);
  const [bundleError, setBundleError] = useState<string | null>(null);
  const [bundle, setBundle] = useState<VersionedGameDataBundle | null>(null);
  const [leagueMeta, setLeagueMeta] = useState<LeagueMeta>({ lastCheckedAt: '', liveLeagues: [] });

  useEffect(() => {
    let active = true;
    setLoadingBundle(true);
    fetch('/game-data/poe2-bundle.json')
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to load game data bundle (${r.status})`);
        return r.json();
      })
      .then((res: VersionedGameDataBundle) => {
        if (active) {
          setBundle(res);
          setBundleError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setBundleError(err instanceof Error ? err.message : 'Unable to load versioned game data bundle.');
        }
      })
      .finally(() => {
        if (active) setLoadingBundle(false);
      });

    fetch('/api/game-data/leagues')
      .then((r) => r.json())
      .then((res: { meta?: LeagueMeta }) => {
        if (active && res.meta) {
          setLeagueMeta(res.meta);
        }
      })
      .catch(() => {
        // Live leagues remain unsynced until fetched
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSyncGameData = async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const resp = await fetch('/api/game-data/sync', { method: 'POST' });
      const res = (await resp.json()) as { meta?: LeagueMeta; note?: string };
      if (res.meta) {
        setLeagueMeta(res.meta);
      }
      setSyncNote(res.note || 'Game reference verified.');
    } catch {
      setSyncNote('Could not reach live league endpoint; versioned local data bundle remains active.');
    } finally {
      setSyncing(false);
    }
  };

  const gems = bundle?.gems || [];
  const mechanics = bundle?.mechanics || [];
  const classes = bundle?.classes || [];

  const filteredGems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return gems.filter((gem) => {
      if (gemTypeFilter !== 'All' && gem.type !== gemTypeFilter) return false;
      if (attrFilter !== 'All' && gem.attribute !== attrFilter) return false;
      if (!q) return true;
      return (
        gem.name.toLowerCase().includes(q) ||
        gem.summary.toLowerCase().includes(q) ||
        gem.tags.some((t) => t.toLowerCase().includes(q)) ||
        gem.synergies.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [gems, gemTypeFilter, attrFilter, search]);

  const filteredMechanics = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mechanics;
    return mechanics.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q) ||
        m.formulaOrRule.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [mechanics, search]);

  const filteredClasses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.playstyleIdentity.toLowerCase().includes(q) ||
        c.ascendancies.some(
          (a) => a.name.toLowerCase().includes(q) || a.signature.toLowerCase().includes(q),
        ),
    );
  }, [classes, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F3EFE6]">Path of Exile 2 Compendium</h1>
          <p className="mt-1 text-sm text-[#969187]">
            {bundle ? `${bundle.patchVersion} · Data Bundle v${bundle.bundleVersion}` : 'Loading versioned game data bundle...'} ·{' '}
            {leagueMeta.liveLeagues.length > 0
              ? `Active Leagues: ${leagueMeta.liveLeagues.slice(0, 3).join(', ')}`
              : 'Click Sync Official Patch Info to fetch active leagues'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncGameData}
          disabled={syncing}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#5C6275] bg-[#14161B] px-3.5 py-2 text-xs font-medium text-[#E6E2D8] transition-colors hover:border-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#DFB46B] ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          {syncing ? 'Checking API...' : 'Sync Official Patch Info'}
        </button>
      </div>

      {syncNote && (
        <p role="status" className="flex items-center gap-1.5 text-xs text-[#5CC08C]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {syncNote}
        </p>
      )}

      {bundleError && (
        <p role="alert" className="flex items-center gap-1.5 text-sm text-[#F09199]">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {bundleError}
        </p>
      )}

      {/* Segmented Section Tabs + Search */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#5C6275] bg-[#14161B] p-1">
          <button
            type="button"
            onClick={() => setSubTab('gems')}
            className={`min-h-[38px] rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'gems' ? 'bg-[#222630] text-[#F3EFE6]' : 'text-[#A8A297] hover:text-[#E6E2D8]'
            }`}
          >
            Skill, Spirit &amp; Support Gems ({gems.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mechanics')}
            className={`min-h-[38px] rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'mechanics' ? 'bg-[#222630] text-[#F3EFE6]' : 'text-[#A8A297] hover:text-[#E6E2D8]'
            }`}
          >
            Game Mechanics ({mechanics.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('classes')}
            className={`min-h-[38px] rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'classes' ? 'bg-[#222630] text-[#F3EFE6]' : 'text-[#A8A297] hover:text-[#E6E2D8]'
            }`}
          >
            Classes &amp; Ascendancies ({classes.length})
          </button>
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#969187]"
            aria-hidden="true"
          />
          <label htmlFor="compendium-search" className="sr-only">
            Search Path of Exile 2 compendium
          </label>
          <input
            id="compendium-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter gems, tags, mechanics..."
            className="min-h-[44px] w-full rounded-md border border-[#5C6275] bg-[#14161B] py-2 pl-9 pr-3 text-sm text-[#E6E2D8] placeholder-[#7B7F8D] focus:border-[#DFB46B] focus:outline-none"
          />
        </div>
      </div>

      {loadingBundle ? (
        <div className="rounded-lg border border-[#343946] bg-[#14161B] p-8 text-sm text-[#969187]">
          Loading versioned Path of Exile 2 game data bundle...
        </div>
      ) : (
        <>
          {/* Sub-Tab 1: Skill, Support & Spirit Gems */}
          {subTab === 'gems' && (
            <section className="rounded-lg border border-[#343946] bg-[#14161B]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#272B35] px-5 py-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['All', 'Active Skill', 'Spirit', 'Support'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setGemTypeFilter(t)}
                      className={`min-h-[38px] rounded border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        gemTypeFilter === t
                          ? 'border-[#C89B54] bg-[#C89B54] text-[#0D0E11]'
                          : 'border-[#5C6275] bg-[#1B1E25] text-[#CFCBC1] hover:border-[#DFB46B] hover:text-[#F3EFE6]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="gem-attr-filter" className="text-xs text-[#969187]">
                    Attribute
                  </label>
                  <select
                    id="gem-attr-filter"
                    value={attrFilter}
                    onChange={(e) => setAttrFilter(e.target.value as typeof attrFilter)}
                    className="min-h-[38px] rounded border border-[#5C6275] bg-[#0D0E11] px-2.5 py-1 text-xs text-[#E6E2D8] focus:border-[#DFB46B] focus:outline-none"
                  >
                    <option value="All">All Attributes</option>
                    <option value="Strength">Strength</option>
                    <option value="Dexterity">Dexterity</option>
                    <option value="Intelligence">Intelligence</option>
                    <option value="Hybrid">Hybrid</option>
                  </select>
                </div>
              </div>

              {filteredGems.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#8E897F]">
                  No Path of Exile 2 gems match your current filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#232730] text-xs text-[#969187]">
                        <th className="px-5 py-3 font-medium">Gem</th>
                        <th className="px-3 py-3 font-medium">Category &amp; Req</th>
                        <th className="px-3 py-3 font-medium">Cost / Tier</th>
                        <th className="px-5 py-3 font-medium">Mechanics &amp; Key Synergies</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#20232C]">
                      {filteredGems.map((gem) => (
                        <tr key={gem.id} className="align-top transition-colors hover:bg-[#181B22]">
                          <td className="px-5 py-3.5 whitespace-nowrap">
                            <div className="font-semibold text-[#F3EFE6]">{gem.name}</div>
                            <div className="mt-0.5 text-xs text-[#969187]">{gem.tags.join(' · ')}</div>
                          </td>
                          <td className="px-3 py-3.5 text-xs text-[#B8B2A6] whitespace-nowrap">
                            <div>{gem.type}</div>
                            <div className="mt-0.5 text-[#969187]">
                              {gem.attribute} · {gem.weaponReq}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 font-mono text-xs tabular-nums whitespace-nowrap">
                            {gem.spiritCost ? (
                              <div className="text-[#DFB46B]">{gem.spiritCost} Spirit</div>
                            ) : gem.manaMultiplier ? (
                              <div className="text-[#9CB7DF]">{gem.manaMultiplier}% Mana</div>
                            ) : (
                              <div className="text-[#A8A297]">Active</div>
                            )}
                            <div className="mt-0.5 text-[#8E897F]">Tier {gem.tier}</div>
                          </td>
                          <td className="px-5 py-3.5 text-xs leading-relaxed text-[#D0CCC2]">
                            <p>{gem.summary}</p>
                            <p className="mt-1 text-[#969187]">
                              <span className="text-[#DFB46B]">Synergies:</span> {gem.synergies.join(', ')}
                            </p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Sub-Tab 2: Updated Game Mechanics */}
          {subTab === 'mechanics' &&
            (filteredMechanics.length === 0 ? (
              <div className="rounded-lg border border-[#343946] bg-[#14161B] p-10 text-center text-sm text-[#8E897F]">
                No Path of Exile 2 mechanics match your search query.
              </div>
            ) : (
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {filteredMechanics.map((mech) => (
                  <article key={mech.id} className="rounded-lg border border-[#343946] bg-[#14161B] p-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="font-display text-base font-semibold text-[#F3EFE6]">{mech.title}</h2>
                      <span className="text-xs text-[#969187] whitespace-nowrap">
                        {mech.category} · {mech.patchTag}
                      </span>
                    </div>
                    <p className="mt-2.5 text-sm leading-relaxed text-[#CFCBC1]">{mech.summary}</p>
                    <div className="mt-3 rounded border border-[#2D323E] bg-[#101217] px-3.5 py-2.5 font-mono text-xs text-[#DFB46B]">
                      {mech.formulaOrRule}
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-[#A8A297]">
                      <strong className="text-[#E6E2D8]">Builder Takeaway:</strong> {mech.builderTakeaway}
                    </p>
                  </article>
                ))}
              </section>
            ))}

          {/* Sub-Tab 3: Classes & Ascendancies */}
          {subTab === 'classes' &&
            (filteredClasses.length === 0 ? (
              <div className="rounded-lg border border-[#343946] bg-[#14161B] p-10 text-center text-sm text-[#8E897F]">
                No Path of Exile 2 classes or ascendancies match your search query.
              </div>
            ) : (
              <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {filteredClasses.map((cls) => (
                  <article key={cls.name} className="rounded-lg border border-[#343946] bg-[#14161B] p-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="font-display text-lg font-semibold text-[#F3EFE6]">{cls.name}</h2>
                      <span className="text-xs text-[#DFB46B]">{cls.primaryAttributes}</span>
                    </div>
                    <p className="mt-1 text-xs text-[#969187]">{cls.playstyleIdentity}</p>

                    <div className="mt-4 divide-y divide-[#20232C] border-t border-[#232730]">
                      {cls.ascendancies.map((asc) => (
                        <div key={asc.name} className="py-2.5">
                          <div className="text-sm font-semibold text-[#E6E2D8]">{asc.name}</div>
                          <p className="mt-0.5 text-xs text-[#A8A297]">{asc.signature}</p>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </section>
            ))}
        </>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs text-[#8E897F]">
        <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Loaded dynamically from versioned static data bundle (
          {bundle ? `v${bundle.bundleVersion} · sha256:${bundle.checksum}` : 'pending'}
          {bundle?.passiveTreeMeta
            ? ` · Official Passive Tree ${bundle.passiveTreeMeta.patchVersion} (${bundle.passiveTreeMeta.shortSha}, ${bundle.passiveTreeMeta.nodeCount.toLocaleString()} nodes, ${bundle.passiveTreeMeta.recipeCount} anoint recipes)`
            : ''}
          ) — separated from UI app code.
        </span>
      </div>
    </div>
  );
}
