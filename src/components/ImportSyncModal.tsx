import { useEffect, useRef, useState } from 'react';
import { Check, Download, ExternalLink, RefreshCw, Upload, X } from 'lucide-react';
import type { Poe2Build } from '../types/poe2';

interface ImportSyncModalProps {
  open: boolean;
  activeBuild: Poe2Build;
  onClose: () => void;
  onBuildImported: (build: Poe2Build) => void;
}

interface AuthStatus {
  connected: boolean;
  accountName: string | null;
  oauthConfigured: boolean;
  redirectUri: string;
}

interface RemoteCharacter {
  name: string;
  class: string;
  league: string;
  level: number;
}

const SAMPLE_BUILDPLANNER_JSON = JSON.stringify(
  {
    name: 'Nyx_TempestMonk',
    class: 'Monk',
    ascendancy: 'Invoker',
    level: 91,
    league: 'Dawn of the Hunt',
    accountName: 'Local BuildPlanner',
    anointName: 'Wild Storm',
    items: [
      {
        slot: 'MainHand',
        name: 'Stormcaller Pillar',
        baseType: 'Expert Gothic Quarterstaff',
        rarity: 'Rare',
        itemLevel: 81,
        explicits: [
          '152% increased Physical Damage',
          'Adds 24 to 195 Lightning Damage',
          '18% increased Attack Speed',
          '+3.2% to Critical Hit Chance',
        ],
      },
      {
        slot: 'BodyArmour',
        name: 'Graceful Shroud',
        baseType: 'Expert Waxed Jacket',
        rarity: 'Rare',
        itemLevel: 82,
        explicits: [
          '+860 to Evasion Rating',
          '+340 to maximum Energy Shield',
          '+110 to maximum Life',
          '+38% to Fire Resistance',
          '+36% to Cold Resistance',
        ],
      },
      {
        slot: 'Boots',
        name: 'Zephyr Steps',
        baseType: 'Expert Frayed Shoes',
        rarity: 'Rare',
        itemLevel: 80,
        explicits: [
          '35% increased Movement Speed',
          '+140 to maximum Energy Shield',
          '+35% to Lightning Resistance',
          '+26% to Chaos Resistance',
        ],
      },
    ],
    skills: [
      {
        gemName: 'Tempest Flurry',
        gemLevel: 20,
        quality: 20,
        category: 'Active',
        weaponSet: 'Set I',
        estimatedDps: 158000,
        supports: ['Martial Tempo', 'Lightning Infusion', 'Primal Armament'],
      },
      {
        gemName: 'Tempest Bell',
        gemLevel: 20,
        quality: 20,
        category: 'Active',
        weaponSet: 'Set II',
        estimatedDps: 215000,
        supports: ['Overabundance', 'Rageforged', 'Concentrated Effect'],
      },
      {
        gemName: 'Herald of Thunder',
        gemLevel: 19,
        quality: 20,
        category: 'Spirit',
        weaponSet: 'Both',
        spiritCost: 30,
        supports: ['Innervate'],
      },
    ],
  },
  null,
  2,
);

export function ImportSyncModal({
  open,
  activeBuild,
  onClose,
  onBuildImported,
}: ImportSyncModalProps) {
  const [tab, setTab] = useState<'api' | 'json'>('api');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [characters, setCharacters] = useState<RemoteCharacter[]>([]);
  const [loadingChars, setLoadingChars] = useState(false);
  const [syncingChar, setSyncingChar] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const [jsonInput, setJsonInput] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [importingJson, setImportingJson] = useState(false);
  const [copiedExport, setCopiedExport] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const refreshAuthStatus = async () => {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as AuthStatus;
      setAuthStatus(data);
      if (data.connected) {
        fetchRemoteCharacters();
      }
    } catch {
      // ignore transient error
    }
  };

  const fetchRemoteCharacters = async () => {
    setLoadingChars(true);
    setApiError(null);
    try {
      const res = await fetch('/api/poe/characters', { credentials: 'include' });
      const data = (await res.json()) as { characters?: RemoteCharacter[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not load PoE 2 characters.');
      setCharacters(data.characters || []);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to fetch characters.');
    } finally {
      setLoadingChars(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    refreshAuthStatus();

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setApiError(null);
        refreshAuthStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setApiError(event.data.error || 'Path of Exile OAuth failed.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [open]);

  if (!open) return null;

  const handleConnectPoe = async () => {
    setApiError(null);
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'OAuth client credentials are not configured yet.');
      }
      const popup = window.open(data.url, 'poe2_oauth_popup', 'width=600,height=700');
      if (!popup) {
        setConnecting(false);
        setApiError('Popup blocked by browser. Allow popups for this site to connect your Path of Exile account.');
        return;
      }
      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        refreshAuthStatus();
      }, 500);
    } catch (err) {
      setConnecting(false);
      setApiError(err instanceof Error ? err.message : 'Unable to start PoE 2 OAuth.');
    }
  };

  const handleDisconnect = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    setCharacters([]);
    refreshAuthStatus();
  };

  const handleSyncCharacter = async (charName: string) => {
    setSyncingChar(charName);
    setApiError(null);
    try {
      const res = await fetch(`/api/poe/sync/${encodeURIComponent(charName)}`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json()) as { build?: Poe2Build; error?: string };
      if (!res.ok || !data.build) throw new Error(data.error || 'Failed to sync character.');
      onBuildImported(data.build);
      onClose();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Character sync failed.');
    } finally {
      setSyncingChar(null);
    }
  };

  const handleImportJson = async () => {
    setJsonError(null);
    if (!jsonInput.trim()) {
      setJsonError('Paste a native Path of Exile 2 BuildPlanner JSON payload before importing.');
      return;
    }
    setImportingJson(true);
    try {
      const res = await fetch('/api/builds/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawJson: jsonInput }),
      });
      const data = (await res.json()) as { build?: Poe2Build; error?: string };
      if (!res.ok || !data.build) throw new Error(data.error || 'Could not import JSON.');
      onBuildImported(data.build);
      setJsonInput('');
      onClose();
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImportingJson(false);
    }
  };

  const handleCopyExport = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(activeBuild, null, 2));
      setCopiedExport(true);
      window.setTimeout(() => setCopiedExport(false), 2000);
    } catch {
      // fallback ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-sync-title"
    >
      <div className="w-full max-w-2xl rounded-lg border border-[#2D323E] bg-[#14161B] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#272B35] px-6 py-4">
          <div>
            <h2 id="import-sync-title" className="font-display text-lg font-bold text-[#F3EFE6]">
              Import & Sync Path of Exile 2 Build
            </h2>
            <p className="text-xs text-[#969187]">
              Official PoE 2 API OAuth 2.1 sync or native BuildPlanner JSON — zero Path of Building dependency
            </p>
          </div>
          <button
            type="button"
            aria-label="Close import modal"
            onClick={onClose}
            className="rounded p-1.5 text-[#969187] hover:bg-[#1E222B] hover:text-[#F3EFE6]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="border-b border-[#272B35] px-6 pt-3">
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => setTab('api')}
              className={`border-b-2 pb-2.5 text-sm font-medium transition-colors ${
                tab === 'api'
                  ? 'border-[#C89B54] text-[#F3EFE6]'
                  : 'border-transparent text-[#8E897F] hover:text-[#E6E2D8]'
              }`}
            >
              Official PoE 2 API Sync
            </button>
            <button
              type="button"
              onClick={() => setTab('json')}
              className={`border-b-2 pb-2.5 text-sm font-medium transition-colors ${
                tab === 'json'
                  ? 'border-[#C89B54] text-[#F3EFE6]'
                  : 'border-transparent text-[#8E897F] hover:text-[#E6E2D8]'
              }`}
            >
              Native BuildPlanner JSON
            </button>
          </div>
        </div>

        <div className="p-6">
          {tab === 'api' ? (
            <div className="space-y-4">
              <div className="rounded-md bg-[#101217] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#F3EFE6]">
                      {authStatus?.connected
                        ? `Connected as ${authStatus.accountName || 'Path of Exile Account'}`
                        : 'Grinding Gear Games OAuth 2.1 (Realm: poe2)'}
                    </div>
                    <p className="mt-0.5 text-xs text-[#969187]">
                      Endpoint: <span className="font-mono text-[#CFCBC1]">GET api.pathofexile.com/character/poe2</span> · Scopes: account:profile, account:characters
                    </p>
                  </div>

                  {authStatus?.connected ? (
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      className="rounded-md border border-[#343946] px-3 py-1.5 text-xs font-medium text-[#E05A64] hover:border-[#E05A64] whitespace-nowrap shrink-0"
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectPoe}
                      disabled={connecting}
                      className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-xs font-semibold text-[#0D0E11] hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {connecting ? 'Waiting for GGG...' : 'Connect PoE 2 Account'}
                    </button>
                  )}
                </div>

                <div className="mt-3 border-t border-[#20232C] pt-3 text-xs text-[#8E897F]">
                  OAuth Redirect URI:{' '}
                  <span className="font-mono text-[#CFCBC1]">
                    {`${window.location.origin}/auth/callback`}
                  </span>
                </div>
              </div>

              {apiError && (
                <p role="alert" className="text-xs font-medium text-[#E05A64]">
                  {apiError}
                </p>
              )}

              {authStatus?.connected ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#DFB46B]">Your Path of Exile 2 Characters</h3>
                    <button
                      type="button"
                      onClick={fetchRemoteCharacters}
                      className="inline-flex items-center gap-1 text-xs text-[#A8A297] hover:text-[#F3EFE6]"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingChars ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>
                  {characters.length === 0 ? (
                    <p className="text-xs text-[#8E897F]">
                      No PoE 2 characters returned yet. Log your character into a town instance for ~20 seconds to trigger GGG’s server profile snapshot.
                    </p>
                  ) : (
                    <div className="max-h-56 divide-y divide-[#20232C] overflow-y-auto rounded-md border border-[#242832] bg-[#101217]">
                      {characters.map((ch) => (
                        <div key={ch.name} className="flex items-center justify-between px-4 py-2.5">
                          <div>
                            <div className="text-sm font-medium text-[#F3EFE6]">{ch.name}</div>
                            <div className="text-xs text-[#8E897F]">
                              Lv.{ch.level} · {ch.class} · {ch.league}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={syncingChar === ch.name}
                            onClick={() => handleSyncCharacter(ch.name)}
                            className="rounded border border-[#C89B54] px-3 py-1 text-xs font-medium text-[#DFB46B] hover:bg-[#C89B54] hover:text-[#0D0E11] whitespace-nowrap shrink-0"
                          >
                            {syncingChar === ch.name ? 'Syncing...' : 'Sync Build'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-[#969187]">
                  Need immediate import without registering a GGG OAuth client?{' '}
                  <button
                    type="button"
                    onClick={() => setTab('json')}
                    className="font-medium text-[#DFB46B] underline underline-offset-2"
                  >
                    Switch to BuildPlanner JSON import
                  </button>{' '}
                  to load directly from your local Path of Exile 2 folder.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="buildplanner-json-input" className="text-xs font-medium text-[#B8B2A6]">
                  Paste PoE 2 BuildPlanner JSON (<span className="font-mono text-[#8E897F]">Documents/My Games/Path of Exile 2/BuildPlanner/</span>)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setJsonInput(SAMPLE_BUILDPLANNER_JSON);
                    setJsonError(null);
                  }}
                  className="text-xs font-medium text-[#DFB46B] hover:underline whitespace-nowrap shrink-0"
                >
                  Load Sample Monk Build JSON
                </button>
              </div>

              <textarea
                id="buildplanner-json-input"
                rows={10}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='{ "name": "ExileName", "class": "Monk", "ascendancy": "Invoker", "level": 91, ... }'
                className="w-full rounded-md border border-[#2D323E] bg-[#0D0E11] p-3 font-mono text-xs text-[#E6E2D8] placeholder-[#6B6E7A] focus:border-[#C89B54] focus:outline-none"
              />

              {jsonError && (
                <p role="alert" className="text-xs font-medium text-[#E05A64]">
                  {jsonError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleCopyExport}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#343946] bg-[#1B1E25] px-3 py-2 text-xs font-medium text-[#D8D3C8] hover:border-[#C89B54] whitespace-nowrap shrink-0"
                >
                  {copiedExport ? <Check className="h-3.5 w-3.5 text-[#5CC08C]" /> : <Download className="h-3.5 w-3.5" />}
                  {copiedExport ? 'Copied Active Build JSON' : `Export ${activeBuild.characterName}`}
                </button>

                <button
                  type="button"
                  onClick={handleImportJson}
                  disabled={importingJson}
                  className="inline-flex items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-4 w-4" />
                  {importingJson ? 'Importing...' : 'Import Build JSON'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
