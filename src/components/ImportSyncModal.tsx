import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  ExternalLink,
  FileUp,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { Poe2Build } from '../types/poe2';
import { downloadPoe2BuildFile, exportBuildToPoe2BuildFile } from '../lib/buildPlannerFormat';
import { FocusTrapModal } from './FocusTrapModal';

interface ImportSyncModalProps {
  open: boolean;
  initialTab?: 'api' | 'json';
  activeBuild: Poe2Build | null;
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

export function ImportSyncModal({
  open,
  initialTab = 'api',
  activeBuild,
  onClose,
  onBuildImported,
}: ImportSyncModalProps) {
  const [tab, setTab] = useState<'api' | 'json'>(initialTab);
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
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

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab]);

  const handleConnectPoe = async () => {
    setApiError(null);
    if (authStatus && !authStatus.oauthConfigured) {
      setApiError(
        'POE_CLIENT_ID & POE_CLIENT_SECRET are not configured in server environment variables yet. Add them in your server secrets or switch to BuildPlanner JSON import.',
      );
      return;
    }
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
      setJsonError('Paste or upload a native Path of Exile 2 .build / JSON payload before importing.');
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
      if (!res.ok || !data.build) throw new Error(data.error || 'Could not import .build / JSON.');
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
    if (!activeBuild) return;
    const text = JSON.stringify(exportBuildToPoe2BuildFile(activeBuild), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedExport(true);
      window.setTimeout(() => setCopiedExport(false), 2000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedExport(true);
        window.setTimeout(() => setCopiedExport(false), 2000);
      } catch {
        // ignore if both clipboard APIs are blocked
      }
    }
  };

  const handleLoadJsonFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setJsonInput(text);
      setJsonError(null);
    } catch {
      setJsonError('Could not read the selected .build / JSON file.');
    }
  };

  return (
    <FocusTrapModal
      open={open}
      labelledBy="import-sync-title"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="flex items-center justify-between border-b border-[#272B35] px-6 py-4">
        <div>
          <h2 id="import-sync-title" className="font-display text-lg font-bold text-[#F3EFE6]">
            Import &amp; Sync Path of Exile 2 Build
          </h2>
          <p className="text-xs text-[#969187]">
            Official PoE 2 API OAuth 2.1 sync or native PoE 2 .build / JSON plans — zero Path of Building dependency
          </p>
        </div>
        <button
          type="button"
          aria-label="Close import modal"
          onClick={onClose}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#5C6275] text-[#CFCBC1] hover:bg-[#1E222B] hover:text-[#F3EFE6]"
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
            className={`min-h-[44px] border-b-2 pb-2.5 text-sm font-medium transition-colors ${
              tab === 'api'
                ? 'border-[#C89B54] text-[#F3EFE6]'
                : 'border-transparent text-[#969187] hover:text-[#E6E2D8]'
            }`}
          >
            Official PoE 2 API Sync
          </button>
          <button
            type="button"
            onClick={() => setTab('json')}
            className={`min-h-[44px] border-b-2 pb-2.5 text-sm font-medium transition-colors ${
              tab === 'json'
                ? 'border-[#C89B54] text-[#F3EFE6]'
                : 'border-transparent text-[#969187] hover:text-[#E6E2D8]'
            }`}
          >
            PoE 2 .build / JSON
          </button>
        </div>
      </div>

      <div className="p-6">
        {tab === 'api' ? (
          <div className="space-y-4">
            <div className="rounded-md border border-[#2D323E] bg-[#101217] p-4">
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
                    className="min-h-[44px] rounded-md border border-[#5C6275] px-3.5 py-2 text-xs font-medium text-[#F09199] hover:border-[#F09199] whitespace-nowrap shrink-0"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleConnectPoe}
                    disabled={connecting}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-xs font-semibold text-[#0D0E11] hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    {connecting ? 'Waiting for GGG...' : 'Connect PoE 2 Account'}
                  </button>
                )}
              </div>

              <div className="mt-3 border-t border-[#20232C] pt-3 text-xs text-[#969187]">
                OAuth Redirect URI:{' '}
                <span className="font-mono text-[#CFCBC1]">
                  {`${window.location.origin}/auth/callback`}
                </span>
              </div>
            </div>

            {apiError && (
              <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-[#F09199]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{apiError}</span>
              </p>
            )}

            {authStatus?.connected ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#DFB46B]">Your Path of Exile 2 Characters</h3>
                  <button
                    type="button"
                    onClick={fetchRemoteCharacters}
                    className="inline-flex min-h-[36px] items-center gap-1 text-xs text-[#A8A297] hover:text-[#F3EFE6]"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingChars ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                </div>
                {characters.length === 0 ? (
                  <p className="text-xs text-[#969187]">
                    No PoE 2 characters returned yet. Log your character into a town instance for ~20 seconds to trigger GGG’s server profile snapshot.
                  </p>
                ) : (
                  <div className="max-h-56 divide-y divide-[#20232C] overflow-y-auto rounded-md border border-[#343946] bg-[#101217]">
                    {characters.map((ch) => (
                      <div key={ch.name} className="flex items-center justify-between px-4 py-2.5">
                        <div>
                          <div className="text-sm font-medium text-[#F3EFE6]">{ch.name}</div>
                          <div className="text-xs text-[#969187]">
                            Lv.{ch.level} · {ch.class} · {ch.league}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={syncingChar === ch.name}
                          onClick={() => handleSyncCharacter(ch.name)}
                          className="min-h-[40px] rounded border border-[#C89B54] px-3 py-1.5 text-xs font-medium text-[#DFB46B] hover:bg-[#C89B54] hover:text-[#0D0E11] whitespace-nowrap shrink-0"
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
                Need to load or export an offline build plan without registering a GGG OAuth client?{' '}
                <button
                  type="button"
                  onClick={() => setTab('json')}
                  className="font-medium text-[#DFB46B] underline underline-offset-2"
                >
                  Switch to PoE 2 .build / JSON
                </button>{' '}
                for two-way in-game BuildPlanner files.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border border-[#2D323E] bg-[#101217] px-3.5 py-2.5 text-xs leading-relaxed text-[#B8B2A6]">
              <span className="font-semibold text-[#F0C165]">PoE 2 BuildPlanner Folder:</span> Drop exported{' '}
              <span className="font-mono text-[#ECE8DF]">.build</span> files into{' '}
              <span className="font-mono text-[#9AF2FD]">Documents/My Games/Path of Exile 2/BuildPlanner/</span>{' '}
              to load them <strong className="text-[#F3EFE6]">into</strong> Path of Exile 2. (PoE 2 does not auto-export live characters to that folder — use Official PoE 2 API Sync for live characters, or import/export <span className="font-mono text-[#ECE8DF]">.build</span> plans here.)
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="buildplanner-json-input" className="text-xs font-medium text-[#B8B2A6]">
                Paste or upload a PoE 2 <span className="font-mono text-[#ECE8DF]">.build</span> or{' '}
                <span className="font-mono text-[#ECE8DF]">.json</span> file
              </label>
              <div>
                <input
                  ref={fileInputRef}
                  data-testid="build-file-input"
                  type="file"
                  accept=".build,.json,application/json"
                  className="sr-only"
                  onChange={(e) => {
                    handleLoadJsonFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 text-xs font-medium text-[#DFB46B] hover:underline whitespace-nowrap shrink-0"
                >
                  <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Choose .build / .json File
                </button>
              </div>
            </div>

            <textarea
              id="buildplanner-json-input"
              rows={9}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder="Paste a Path of Exile 2 .build plan or Path Of Mastery JSON payload here..."
              className="w-full rounded-md border border-[#5C6275] bg-[#0D0E11] p-3 font-mono text-xs text-[#E6E2D8] placeholder-[#7B7F8D] focus:border-[#DFB46B] focus:outline-none"
            />

            {jsonError && (
              <p role="alert" className="flex items-start gap-1.5 text-xs font-medium text-[#F09199]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{jsonError}</span>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {activeBuild ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="modal-download-build-btn"
                    onClick={() => downloadPoe2BuildFile(activeBuild)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#D9A74E]/80 bg-[#1B1710] px-3.5 py-2 text-xs font-medium text-[#F7D488] hover:border-[#F0C165] whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download .build
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyExport}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#5C6275] bg-[#1B1E25] px-3.5 py-2 text-xs font-medium text-[#E6E2D8] hover:border-[#DFB46B] whitespace-nowrap shrink-0"
                  >
                    {copiedExport ? (
                      <Check className="h-3.5 w-3.5 text-[#5CC08C]" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {copiedExport ? 'Copied .build JSON' : 'Copy .build JSON'}
                  </button>
                </div>
              ) : (
                <span className="text-xs text-[#969187]">Required fields: name, class (or ascendancy)</span>
              )}

              <button
                type="button"
                onClick={handleImportJson}
                disabled={importingJson}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2 text-sm font-semibold text-[#0D0E11] hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {importingJson ? 'Importing...' : 'Import .build / JSON'}
              </button>
            </div>
          </div>
        )}
      </div>
    </FocusTrapModal>
  );
}
