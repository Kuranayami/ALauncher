import { motion } from 'framer-motion';
import {
  ArrowUp,
  Box,
  ChevronDown,
  Download,
  ExternalLink,
  Filter,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Package,
  Search,
  Server,
  Settings,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, formatCompactNumber } from '../api';
import type { BrowseHit, ModrinthVersion, ServerRecord } from '../types';
import { CustomSelect } from './CustomSelect';
import { ModalShell } from './ModalShell';
import { ModSideBadge, SpringToggle } from './badges';

export type HubContentType = 'modpack' | 'mod' | 'plugin' | 'datapack' | 'world';

export interface ContentHubFilterState {
  source: 'modrinth' | 'curseforge';
  contentType: HubContentType;
  targetServerId: string;
  loader: string;
  mcVersion: string;
  categories: string[];
  serverOnly: boolean;
}

const MC_VERSION_CHOICES = [
  '',
  '26.4.1',
  '1.21.4',
  '1.21.1',
  '1.20.4',
  '1.20.1',
  '1.19.2',
  '1.18.2',
  '1.16.5',
  '1.12.2',
];

const LOADER_CHOICES = [
  { id: 'fabric', label: 'Fabric' },
  { id: 'forge', label: 'Forge' },
  { id: 'neoforge', label: 'NeoForge' },
  { id: 'paper', label: 'Paper' },
];

const CATEGORY_CHOICES = [
  'adventure',
  'optimization',
  'technology',
  'magic',
  'combat',
  'multiplayer',
  'quests',
  'utility',
  'worldgen',
  'lightweight',
];

interface ContentHubFiltersPanelProps {
  filters: ContentHubFilterState;
  servers: ServerRecord[];
  curseforgeConfigured: boolean;
  onChange: (patch: Partial<ContentHubFilterState>) => void;
  onReset: () => void;
  onOpenSettings: () => void;
}

/** Right-hand Filters panel shown when Content Hub is active */
export function ContentHubFiltersPanel({
  filters,
  servers,
  curseforgeConfigured,
  onChange,
  onReset,
  onOpenSettings,
}: ContentHubFiltersPanelProps) {
  const targetServer = servers.find((s) => s.id === filters.targetServerId) || null;
  const hasFilters =
    Boolean(filters.loader) ||
    Boolean(filters.mcVersion) ||
    filters.categories.length > 0;

  const toggleCategory = (cat: string) => {
    const next = filters.categories.includes(cat)
      ? filters.categories.filter((c) => c !== cat)
      : [...filters.categories, cat];
    onChange({ categories: next });
  };

  return (
    <aside className="hidden xl:flex w-[272px] shrink-0 launcher-stage rounded-2xl flex-col justify-between overflow-hidden">
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
            <Filter className="w-3.5 h-3.5 accent-text" />
            Filters
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={onReset}
              className="text-[11px] font-semibold accent-text hover:underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>

        {/* SOURCE */}
        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Source
          </div>
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => onChange({ source: 'modrinth' })}
              className={`py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                filters.source === 'modrinth'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              Modrinth
            </button>
            <button
              type="button"
              onClick={() => onChange({ source: 'curseforge' })}
              className={`py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                filters.source === 'curseforge'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              CurseForge
            </button>
          </div>
          {filters.source === 'curseforge' && !curseforgeConfigured && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full text-left px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 flex items-center justify-between cursor-pointer"
            >
              <span>Add CurseForge API key</span>
              <Settings className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* CONTENT TYPE */}
        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Content Type
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'modpack', label: 'Modpack' },
                { id: 'mod', label: 'Mod' },
                { id: 'plugin', label: 'Plugin' },
                { id: 'datapack', label: 'Datapack' },
                { id: 'world', label: 'World' },
              ] as const
            ).map((ct) => {
              const active = filters.contentType === ct.id;
              return (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => onChange({ contentType: ct.id })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition text-left cursor-pointer ${
                    active
                      ? 'accent-pill'
                      : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {ct.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* SERVER-SAFE FILTER (for Mods & Modpacks) */}
        {filters.source === 'modrinth' &&
          (filters.contentType === 'mod' || filters.contentType === 'modpack') && (
            <div className="p-2.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
              <div className="text-[11px]">
                <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-[#22c55e]" />
                  Server-safe only
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  {filters.contentType === 'modpack'
                    ? 'Hides client-only packs & filters client mods'
                    : 'Hides client-only mods'}
                </div>
              </div>
              <SpringToggle
                checked={filters.serverOnly}
                onChange={() => onChange({ serverOnly: !filters.serverOnly })}
              />
            </div>
          )}

        {/* TARGET SERVER */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Target Server
          </div>
          <CustomSelect
            value={filters.targetServerId}
            onChange={(v) => onChange({ targetServerId: v })}
            ariaLabel="Target server"
            options={[
              { value: '', label: 'Browse All (no target)' },
              ...servers.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.loader} ${s.mc_version})`,
              })),
            ]}
            className="w-full px-2.5 py-2 rounded-lg text-xs"
          />
        </div>

        {/* GAME VERSION */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Game Version
          </div>
          <CustomSelect
            value={
              targetServer && filters.contentType !== 'modpack'
                ? targetServer.mc_version
                : filters.mcVersion
            }
            disabled={Boolean(targetServer && filters.contentType !== 'modpack')}
            onChange={(v) => onChange({ mcVersion: v })}
            mono
            ariaLabel="Game version"
            options={[
              { value: '', label: 'Any Version' },
              ...MC_VERSION_CHOICES.filter(Boolean).map((v) => ({ value: v, label: v })),
            ]}
            className="w-full px-2.5 py-2 rounded-lg text-xs"
          />
        </div>

        {/* MOD LOADERS (not needed for loader-agnostic Datapacks & Worlds) */}
        {filters.contentType !== 'datapack' && filters.contentType !== 'world' && (
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Mod Loaders
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {LOADER_CHOICES.map((ldr) => {
                const effLoader =
                  targetServer && filters.contentType !== 'modpack'
                    ? targetServer.loader
                    : filters.loader;
                const active = effLoader === ldr.id;
                return (
                  <button
                    key={ldr.id}
                    type="button"
                    disabled={Boolean(targetServer && filters.contentType !== 'modpack')}
                    onClick={() => onChange({ loader: active ? '' : ldr.id })}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition text-left cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'accent-pill'
                        : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {ldr.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* CATEGORIES */}
        {filters.source === 'modrinth' && (
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Categories
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_CHOICES.map((cat) => {
                const active = filters.categories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium capitalize border transition cursor-pointer ${
                      active
                        ? 'accent-pill'
                        : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

interface ContentHubViewProps {
  filters: ContentHubFilterState;
  servers: ServerRecord[];
  curseforgeConfigured: boolean;
  onChangeFilters: (patch: Partial<ContentHubFilterState>) => void;
  onOpenSettings: () => void;
  onServerCreated: (server: ServerRecord, taskId: string) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  externalInstallPack?: BrowseHit | null;
  onClearExternalPack?: () => void;
  externalSearchQuery?: string | null;
  onClearExternalQuery?: () => void;
}

export function ContentHubView({
  filters,
  servers,
  curseforgeConfigured,
  onChangeFilters,
  onOpenSettings,
  onServerCreated,
  onTasksStarted,
  onNotify,
  externalInstallPack,
  onClearExternalPack,
  externalSearchQuery,
  onClearExternalQuery,
}: ContentHubViewProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('downloads');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const PAGE_SIZE = 24;
  const [hits, setHits] = useState<BrowseHit[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const topAnchorRef = useRef<HTMLDivElement>(null);

  // Version Picker modal
  const [versionTarget, setVersionTarget] = useState<BrowseHit | null>(null);
  const [versionList, setVersionList] = useState<ModrinthVersion[]>([]);
  const [loadingVers, setLoadingVers] = useState(false);

  // New Modpack Server modal
  const [packTarget, setPackTarget] = useState<BrowseHit | null>(null);
  const [packServerName, setPackServerName] = useState('');
  const [packMaxRam, setPackMaxRam] = useState(4096);
  const [packPort, setPackPort] = useState(25565);
  const [packFilterClient, setPackFilterClient] = useState(true);
  const [creatingPack, setCreatingPack] = useState(false);

  useEffect(() => {
    if (externalInstallPack) {
      setPackTarget(externalInstallPack);
      setPackServerName(externalInstallPack.title);
      onClearExternalPack?.();
    }
  }, [externalInstallPack, onClearExternalPack]);

  useEffect(() => {
    if (externalSearchQuery) {
      setQuery(externalSearchQuery);
      onClearExternalQuery?.();
    }
  }, [externalSearchQuery, onClearExternalQuery]);

  const targetServer = servers.find((s) => s.id === filters.targetServerId) || null;
  const isWorldOrDatapack =
    filters.contentType === 'datapack' || filters.contentType === 'world';
  const effectiveLoader = isWorldOrDatapack
    ? ''
    : filters.contentType === 'modpack'
    ? filters.loader
    : targetServer
    ? targetServer.loader
    : filters.loader;
  const effectiveMcVersion =
    filters.contentType === 'modpack'
      ? filters.mcVersion
      : targetServer
      ? targetServer.mc_version
      : filters.mcVersion;

  const fetchPage = useCallback(
    async (offsetVal: number, append: boolean) => {
      const seq = ++reqSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const res =
          filters.source === 'modrinth'
            ? await api.browseModrinth({
                q: query,
                type: filters.contentType,
                loader: effectiveLoader || undefined,
                mc_version: effectiveMcVersion || undefined,
                sort,
                server_only:
                  (filters.contentType === 'mod' || filters.contentType === 'modpack') &&
                  filters.serverOnly,
                categories: filters.categories,
                limit: PAGE_SIZE,
                offset: offsetVal,
              })
            : await api.browseCurseForge({
                q: query,
                type: filters.contentType,
                loader: effectiveLoader || undefined,
                mc_version: effectiveMcVersion || undefined,
                limit: PAGE_SIZE,
                offset: offsetVal,
              });

        // Ignore stale responses if the user switched filters/search mid-flight
        if (seq !== reqSeqRef.current) return;

        const rawCount = typeof res.raw_count === 'number' ? res.raw_count : res.hits.length;
        const advancedOffset = offsetVal + PAGE_SIZE;
        const maxReachable =
          filters.source === 'curseforge' ? Math.min(res.total_hits, 10000) : res.total_hits;

        setTotalHits(res.total_hits);
        setNextOffset(advancedOffset);
        setHasMore(rawCount > 0 && advancedOffset < maxReachable);

        if (append) {
          setHits((prev) => {
            const seen = new Set(prev.map((h) => `${h.source}-${h.id}`));
            const fresh = res.hits.filter((h) => !seen.has(`${h.source}-${h.id}`));
            return [...prev, ...fresh];
          });
        } else {
          setHits(res.hits);
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        if (append) {
          onNotify((err as Error).message, 'error');
        } else {
          setError((err as Error).message);
          setHits([]);
          setTotalHits(0);
          setHasMore(false);
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      filters.source,
      filters.contentType,
      filters.serverOnly,
      filters.categories,
      query,
      effectiveLoader,
      effectiveMcVersion,
      sort,
      onNotify,
    ]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchPage(0, false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [fetchPage]);

  const handleLoadMore = () => {
    if (loading || loadingMore || !hasMore) return;
    fetchPage(nextOffset, true);
  };

  const handleInstallAction = async (hit: BrowseHit, versionId?: string) => {
    if (filters.contentType === 'modpack' && hit.source === 'modrinth' && !versionId) {
      setPackTarget(hit);
      setPackServerName(hit.title);
      return;
    }
    if (!targetServer) {
      onNotify('Pick a Target Server in the right Filters panel first.', 'error');
      return;
    }
    setInstallingId(hit.id);
    try {
      if (hit.source === 'modrinth') {
        await api.installModrinth(targetServer.id, {
          project_id: hit.id,
          version_id: versionId || null,
          project_type: filters.contentType,
        });
      } else {
        await api.installCurseForge(targetServer.id, {
          mod_id: Number(hit.id),
          project_type: filters.contentType,
        });
      }
      onTasksStarted();
      const targetNote =
        filters.contentType === 'datapack' ||
        (filters.contentType === 'world' && hit.source === 'modrinth')
          ? `Installing datapack "${hit.title}" into ${targetServer.name}'s world/datapacks/...`
          : filters.contentType === 'world'
          ? `Installing world "${hit.title}" to ${targetServer.name}...`
          : `Installing "${hit.title}" to ${targetServer.name}...`;
      onNotify(targetNote, 'success');
      setVersionTarget(null);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setInstallingId(null);
    }
  };

  const openVersionsModal = async (hit: BrowseHit) => {
    setVersionTarget(hit);
    setLoadingVers(true);
    setVersionList([]);
    try {
      const vers = await api.getModrinthVersions(
        hit.id,
        isWorldOrDatapack ? 'datapack' : effectiveLoader || undefined,
        effectiveMcVersion || undefined
      );
      setVersionList(vers);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoadingVers(false);
    }
  };

  const handleCreatePackServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packTarget) return;
    setCreatingPack(true);
    try {
      const res = await api.createServerFromModpack({
        name: packServerName.trim() || packTarget.title,
        source: 'modrinth',
        project_id: packTarget.id,
        min_ram_mb: Math.min(2048, packMaxRam),
        max_ram_mb: packMaxRam,
        port: packPort,
        accept_eula: true,
        filter_client_mods: packFilterClient,
      });
      onServerCreated(res.server, res.task_id);
      setPackTarget(null);
      onNotify(`Creating modpack server "${res.server.name}"...`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCreatingPack(false);
    }
  };

  const typeTitle =
    filters.contentType === 'modpack'
      ? 'Modpack'
      : filters.contentType === 'plugin'
      ? 'Plugin'
      : filters.contentType === 'datapack'
      ? 'Datapack'
      : filters.contentType === 'world'
      ? 'World'
      : 'Mod';

  return (
    <div ref={topAnchorRef} className="space-y-5">
      {/* Header */}
      <div>
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
          Content Hub
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          Find and install modpacks, server mods, plugins, datapacks, and worlds from Modrinth &amp; CurseForge
        </p>
      </div>

      {/* Full-width Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search modpacks, mods, plugins, datapacks, worlds..."
          className="input-field w-full pl-11 pr-4 py-3 rounded-xl text-sm"
        />
      </div>

      {filters.contentType === 'world' && filters.source === 'modrinth' && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2">
          <span>
            Showing Modrinth <strong>World-Gen Datapacks</strong> (Terralith, Tectonic, Incendium, etc.) — installs directly into <code className="font-mono">world/datapacks/</code>. Switch to <strong>CurseForge</strong> for full adventure/survival map <code className="font-mono">.zip</code> worlds.
          </span>
          {curseforgeConfigured && (
            <button
              type="button"
              onClick={() => onChangeFilters({ source: 'curseforge' })}
              className="text-[11px] font-semibold accent-text hover:underline cursor-pointer shrink-0"
            >
              Switch to CurseForge Worlds
            </button>
          )}
        </div>
      )}

      {/* Compact inline mobile/tablet filters when right panel is hidden (<xl) */}
      <div className="xl:hidden flex flex-wrap items-center gap-2">
        {(['modpack', 'mod', 'plugin', 'datapack', 'world'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onChangeFilters({ contentType: t })}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border cursor-pointer ${
              filters.contentType === t
                ? 'accent-pill'
                : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            {t}s
          </button>
        ))}
        {(filters.contentType === 'mod' || filters.contentType === 'modpack') && (
          <button
            type="button"
            onClick={() => onChangeFilters({ serverOnly: !filters.serverOnly })}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
              filters.serverOnly
                ? 'bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/30'
                : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            Server-safe only
          </button>
        )}
      </div>

      {/* Results Count + Sort + View Toggle Bar (Matches Image 1!) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-bold text-[var(--text-primary)]">{typeTitle}</span>
          <span className="text-[var(--text-muted)] font-mono">
            ({totalHits.toLocaleString()} results)
          </span>
          {targetServer && filters.contentType !== 'modpack' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full accent-pill text-[11px] font-medium">
              <Server className="w-3 h-3" />
              {targetServer.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <CustomSelect
            value={sort}
            onChange={setSort}
            disabled={filters.source === 'curseforge'}
            ariaLabel="Sort results"
            options={[
              { value: 'downloads', label: '↓ Downloads' },
              { value: 'relevance', label: 'Relevance' },
              { value: 'updated', label: 'Recently Updated' },
              { value: 'newest', label: 'Newest' },
            ]}
            className="px-3 py-1.5 rounded-lg text-xs min-w-[148px]"
          />

          <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-chip)] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'grid'
                  ? 'accent-pill'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'list'
                  ? 'accent-pill'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* CurseForge Notice / Error */}
      {filters.source === 'curseforge' && !curseforgeConfigured && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-primary)]">
            <strong>CurseForge API key needed</strong> for live CurseForge browsing. Add your free key in Settings, or use Modrinth with no key required.
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer"
          >
            Settings
          </button>
        </div>
      )}

      {error && !(filters.source === 'curseforge' && !curseforgeConfigured) && (
        <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Results Grid or List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-[248px] rounded-xl surface animate-pulse" />
          ))}
        </div>
      ) : hits.length === 0 ? (
        <div className="surface rounded-2xl py-16 text-center">
          <Box className="w-8 h-8 text-[var(--text-muted)] mx-auto mb-2" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">No results found</p>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Try clearing a category or version filter on the right.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {hits.map((hit, idx) => (
            <motion.div
              key={`${hit.source}-${hit.id}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: Math.min(idx * 0.02, 0.25) }}
              className="surface-interactive rounded-xl overflow-hidden flex flex-col justify-between group"
            >
              <div>
                {/* 16:9 Gallery Banner or Dot-Matrix Pattern */}
                <div className="relative h-[120px] w-full overflow-hidden dot-matrix-bg">
                  {hit.banner_url && (
                    <img
                      src={hit.banner_url}
                      alt={hit.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />

                  {/* Source badge top-right */}
                  <a
                    href={hit.url}
                    target="_blank"
                    rel="noreferrer"
                    title={`Open on ${hit.source}`}
                    className={`absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-black/70 backdrop-blur border border-white/15 flex items-center justify-center text-[10px] font-bold hover:scale-110 transition ${
                      hit.source === 'modrinth' ? 'text-[#1bd96a]' : 'text-[#f97316]'
                    }`}
                  >
                    {hit.source === 'modrinth' ? 'M' : 'CF'}
                  </a>

                  {/* Overlapping Project Icon bottom-left */}
                  {hit.icon_url ? (
                    <img
                      src={hit.icon_url}
                      alt=""
                      loading="lazy"
                      className="absolute bottom-2.5 left-3 w-11 h-11 rounded-lg object-cover border border-white/20 shadow-lg bg-black/70"
                    />
                  ) : (
                    <div className="absolute bottom-2.5 left-3 w-11 h-11 rounded-lg border border-white/15 bg-black/70 flex items-center justify-center text-[var(--text-muted)]">
                      <Package className="w-5 h-5" />
                    </div>
                  )}

                  {/* Side badge overlay on mods & modpacks */}
                  {(filters.contentType === 'mod' || filters.contentType === 'modpack') &&
                    hit.environment && (
                      <div className="absolute bottom-2.5 right-2.5">
                        <ModSideBadge environment={hit.environment} />
                      </div>
                    )}
                </div>

                {/* Card Text Body */}
                <div className="px-3.5 pt-3 pb-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-[13px] font-bold text-[var(--text-primary)] truncate">
                      {hit.title}
                    </h3>
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                      <Download className="w-2.5 h-2.5" />
                      {formatCompactNumber(hit.downloads)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)] line-clamp-2 leading-relaxed min-h-[32px]">
                    {hit.description}
                  </p>
                </div>
              </div>

              {/* Footer: Author + Solid Accent Install Button */}
              <div className="px-3.5 pb-3.5 pt-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] truncate">
                  <User className="w-3 h-3 shrink-0" />
                  <span className="truncate">{hit.author || 'Unknown'}</span>
                </span>

                <div className="flex items-center gap-1.5 shrink-0">
                  {hit.source === 'modrinth' && filters.contentType !== 'modpack' && (
                    <button
                      type="button"
                      onClick={() => openVersionsModal(hit)}
                      title="Pick version"
                      className="btn-secondary p-1.5 rounded-lg cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={installingId === hit.id}
                    onClick={() => handleInstallAction(hit)}
                    className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    {installingId === hit.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>Install</span>
                  </button>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      ) : (
        <div className="surface rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
          {hits.map((hit) => (
            <div
              key={`${hit.source}-${hit.id}`}
              className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-[var(--bg-hover)] transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                {hit.icon_url ? (
                  <img
                    src={hit.icon_url}
                    alt=""
                    className="w-10 h-10 rounded-lg object-cover border border-[var(--border-subtle)] shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-[var(--bg-chip)] flex items-center justify-center shrink-0">
                    <Package className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                      {hit.title}
                    </span>
                    {(filters.contentType === 'mod' || filters.contentType === 'modpack') && (
                      <ModSideBadge environment={hit.environment} />
                    )}
                    <a
                      href={hit.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] truncate">{hit.description}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-mono text-[var(--text-muted)] hidden sm:inline">
                  {formatCompactNumber(hit.downloads)}
                </span>
                <button
                  type="button"
                  disabled={installingId === hit.id}
                  onClick={() => handleInstallAction(hit)}
                  className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Load More Pagination Bar (Modpacks, Mods, and Plugins) */}
      {!loading && hits.length > 0 && (
        <div className="pt-2 pb-4 flex flex-col items-center gap-3">
          <div className="text-xs font-mono text-[var(--text-muted)]">
            Showing <span className="text-[var(--text-primary)] font-semibold">{hits.length.toLocaleString()}</span> of{' '}
            <span>{Math.max(totalHits, hits.length).toLocaleString()}</span> {typeTitle.toLowerCase()}s
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {hasMore ? (
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Loading more {typeTitle.toLowerCase()}s...</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4" />
                    <span>Load More {typeTitle}s</span>
                  </>
                )}
              </button>
            ) : (
              <span className="px-3.5 py-1.5 rounded-full text-[11px] font-medium bg-[var(--bg-chip)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                All matching {typeTitle.toLowerCase()}s loaded
              </span>
            )}

            {hits.length > PAGE_SIZE && (
              <button
                type="button"
                onClick={() => topAnchorRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                <span>Back to top</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Version Picker Modal */}
      <ModalShell
        open={Boolean(versionTarget)}
        onClose={() => setVersionTarget(null)}
        maxWidth="max-w-lg"
      >
        {versionTarget && (
          <div className="flex flex-col max-h-[80vh] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  {versionTarget.title}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {targetServer ? `Installing into ${targetServer.name}` : 'Select a target server first'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVersionTarget(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {loadingVers ? (
                <div className="py-10 flex justify-center text-[var(--text-secondary)] text-xs">
                  <Loader2 className="w-4 h-4 animate-spin mr-2 accent-text" /> Loading versions...
                </div>
              ) : versionList.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                  No compatible versions found.
                </div>
              ) : (
                versionList.map((v) => (
                  <div key={v.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {v.name}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                        {v.loaders.join(', ')} · MC {v.game_versions.slice(0, 4).join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!targetServer || installingId === versionTarget.id}
                      onClick={() => handleInstallAction(versionTarget, v.id)}
                      className="btn-primary px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 cursor-pointer"
                    >
                      Install
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </ModalShell>

      {/* Create Modpack Server Dialog */}
      <ModalShell open={Boolean(packTarget)} onClose={() => setPackTarget(null)} maxWidth="max-w-md">
        {packTarget && (
          <form onSubmit={handleCreatePackServer} className="p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Install Modpack Server
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Creates a dedicated server for{' '}
                  <strong className="text-[var(--text-primary)]">{packTarget.title}</strong> with its matching loader.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPackTarget(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Server Name</label>
              <input
                type="text"
                required
                value={packServerName}
                onChange={(e) => setPackServerName(e.target.value)}
                className="input-field w-full px-3 py-2 rounded-xl text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="flex justify-between text-xs text-[var(--text-secondary)] mb-1">
                  <span>Max RAM</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {(packMaxRam / 1024).toFixed(1)} GB
                  </span>
                </label>
                <input
                  type="range"
                  min={2048}
                  max={16384}
                  step={512}
                  value={packMaxRam}
                  onChange={(e) => setPackMaxRam(Number(e.target.value))}
                  className="w-full accent-range"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Port</label>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={packPort}
                  onChange={(e) => setPackPort(Number(e.target.value))}
                  className="input-field w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
                />
              </div>
            </div>

            {packTarget.environment === 'client_only' && (
              <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200 leading-relaxed">
                <strong className="block text-rose-300">Client-only modpack detected</strong>
                This pack is marked client-only on Modrinth (e.g. FPS/shader pack). Most or all of its mods will be skipped on a dedicated server.
              </div>
            )}

            <div className="p-3 rounded-xl accent-pill flex items-center justify-between gap-3">
              <div className="text-xs">
                <strong className="block text-[var(--text-primary)]">
                  Filter out client-only mods
                </strong>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Auto-skips client shaders, resource packs, HUD &amp; rendering mods so the server starts cleanly.
                </span>
              </div>
              <SpringToggle
                checked={packFilterClient}
                onChange={() => setPackFilterClient((v) => !v)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setPackTarget(null)}
                className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingPack}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                {creatingPack && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Create Server</span>
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}
