import {
  Ban,
  Crown,
  Eraser,
  Gift,
  Heart,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  UserCheck,
  UserMinus,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import type { PlayersState, ServerRecord } from '../../types';
import { CustomSelect } from '../CustomSelect';

interface PlayersTabProps {
  server: ServerRecord;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type PlayerListTab = 'ops' | 'whitelist' | 'bans' | 'ban_ips';

const GIVE_ITEM_PRESETS = [
  { value: 'minecraft:diamond', label: 'Diamond' },
  { value: 'minecraft:netherite_ingot', label: 'Netherite Ingot' },
  { value: 'minecraft:golden_apple', label: 'Golden Apple' },
  { value: 'minecraft:enchanted_golden_apple', label: 'Enchanted Golden Apple' },
  { value: 'minecraft:totem_of_undying', label: 'Totem of Undying' },
  { value: 'minecraft:elytra', label: 'Elytra' },
  { value: 'minecraft:firework_rocket', label: 'Firework Rocket' },
  { value: 'minecraft:cooked_beef', label: 'Steak (Cooked Beef)' },
  { value: 'minecraft:torch', label: 'Torch' },
  { value: 'minecraft:ender_pearl', label: 'Ender Pearl' },
  { value: 'minecraft:iron_ingot', label: 'Iron Ingot' },
  { value: 'minecraft:experience_bottle', label: 'Bottle o’ Enchanting' },
];

export function PlayersTab({ server, onNotify }: PlayersTabProps) {
  const [state, setState] = useState<PlayersState | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<PlayerListTab>('ops');
  const [inputName, setInputName] = useState('');
  const [reason, setReason] = useState('Banned by operator');
  const [opLevel, setOpLevel] = useState(4);
  const [busy, setBusy] = useState(false);

  // Built-in Command Center state
  const [cmdBusy, setCmdBusy] = useState<string | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<string>('@a');
  const [customTarget, setCustomTarget] = useState('');
  const [tpDest, setTpDest] = useState('0 100 0');
  const [giveItem, setGiveItem] = useState('minecraft:diamond');
  const [giveCustomItem, setGiveCustomItem] = useState('');
  const [giveCount, setGiveCount] = useState(16);

  // Inline per-player TP / Give drawer
  const [activeCardTool, setActiveCardTool] = useState<{
    player: string;
    tool: 'tp' | 'give';
  } | null>(null);
  const [cardTpDest, setCardTpDest] = useState('0 100 0');
  const [cardGiveItem, setCardGiveItem] = useState('minecraft:diamond');
  const [cardGiveCount, setCardGiveCount] = useState(16);

  const isRunning = server.runtime.status === 'running' || server.runtime.status === 'starting';

  const online = useMemo(() => {
    const rtList = server.runtime.online_players || [];
    const stList = state?.online || [];
    const merged = Array.from(new Set([...rtList, ...stList]));
    return merged.sort((a, b) => a.localeCompare(b));
  }, [server.runtime.online_players, state?.online]);

  const loadPlayers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getPlayers(server.id);
      setState(data);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, onNotify]);

  useEffect(() => {
    loadPlayers();
  }, [loadPlayers]);

  const runServerCommands = async (commands: string[], label: string) => {
    if (!isRunning) {
      onNotify('Start the server first to run live commands.', 'error');
      return;
    }
    setCmdBusy(label);
    try {
      for (const cmd of commands) {
        await api.sendCommand(server.id, cmd);
      }
      onNotify(label, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCmdBusy(null);
    }
  };

  const handleSyncOnline = async () => {
    if (isRunning) {
      try {
        await api.sendCommand(server.id, 'list');
        window.setTimeout(loadPlayers, 500);
        onNotify('Synced online players via /list', 'success');
        return;
      } catch {
        // Fallback to normal refresh
      }
    }
    await loadPlayers();
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = inputName.trim();
    if (!val) return;
    setBusy(true);
    try {
      if (subTab === 'ops') {
        await api.addOp(server.id, val, opLevel);
        onNotify(`Added ${val} as operator (level ${opLevel})`, 'success');
      } else if (subTab === 'whitelist') {
        await api.addWhitelist(server.id, val);
        onNotify(`Added ${val} to whitelist`, 'success');
      } else if (subTab === 'bans') {
        await api.banPlayer(server.id, val, reason);
        onNotify(`Banned ${val}`, 'success');
      } else {
        await api.banIp(server.id, val, reason);
        onNotify(`Banned IP ${val}`, 'success');
      }
      setInputName('');
      await loadPlayers();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAction = async (action: 'kick' | 'op' | 'ban', username: string) => {
    try {
      if (action === 'kick') {
        await api.kickPlayer(server.id, username, 'Kicked via ALauncher');
        onNotify(`Kicked ${username}`, 'success');
      } else if (action === 'op') {
        await api.addOp(server.id, username, 4);
        onNotify(`Promoted ${username} to operator`, 'success');
      } else {
        await api.banPlayer(server.id, username, 'Banned via ALauncher');
        onNotify(`Banned ${username}`, 'success');
      }
      await loadPlayers();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const effectiveTarget =
    selectedTarget === '__custom__' ? customTarget.trim() : selectedTarget;

  const targetOptions = [
    { value: '@a', label: '@a (All Online Players)' },
    { value: '@p', label: '@p (Nearest Player)' },
    ...online.map((p) => ({
      value: p,
      label: p.startsWith('.') ? `${p} (Bedrock)` : p,
    })),
    { value: '__custom__', label: 'Custom username...' },
  ];

  const handleRunTargeted = (
    buildCmds: (target: string) => { cmds: string[]; msg: string }
  ) => {
    if (!effectiveTarget) {
      onNotify('Select or enter a target player first.', 'error');
      return;
    }
    const { cmds, msg } = buildCmds(effectiveTarget);
    runServerCommands(cmds, msg);
  };

  return (
    <div className="space-y-4">
      {/* Online Players Monitoring + Per-Player Built-In Actions */}
      <div className="surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[var(--text-primary)]">Online players</span>
            <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              {online.length}/{server.max_players}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {isRunning && (
              <button
                type="button"
                onClick={handleSyncOnline}
                title="Query live server with /list to resync online players"
                className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 accent-text ${loading ? 'animate-spin' : ''}`} />
                <span>Sync (/list)</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadPlayers}
              title="Refresh player lists"
              className="btn-secondary p-1.5 rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {online.length === 0 ? (
          <div className="py-6 text-center rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
            No players online right now.
            {isRunning && ' Click "Sync (/list)" if someone joined before ALauncher opened.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {online.map((player) => {
              const isBedrock = player.startsWith('.');
              const initials = player.replace(/^\./, '').slice(0, 2).toUpperCase();
              const isTpOpen =
                activeCardTool?.player === player && activeCardTool.tool === 'tp';
              const isGiveOpen =
                activeCardTool?.player === player && activeCardTool.tool === 'give';

              return (
                <div
                  key={player}
                  className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-2.5"
                >
                  {/* Top Row: Avatar, Name, Bedrock Badge, Moderation Icons */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg accent-pill font-mono font-bold text-xs flex items-center justify-center shrink-0">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {player}
                          </span>
                          {isBedrock && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-500/15 text-teal-300 border border-teal-400/30">
                              Bedrock
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          Online
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleQuickAction('op', player)}
                        title={`Make ${player} operator`}
                        className="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 cursor-pointer"
                      >
                        <Crown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAction('kick', player)}
                        title={`Kick ${player}`}
                        className="btn-secondary p-1.5 rounded-lg cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickAction('ban', player)}
                        title={`Ban ${player}`}
                        className="btn-danger p-1.5 rounded-lg cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Gamemode & Action Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'creative', label: 'Creative' },
                        { id: 'survival', label: 'Survival' },
                        { id: 'spectator', label: 'Spectator' },
                        { id: 'adventure', label: 'Adventure' },
                      ] as const
                    ).map((gm) => (
                      <button
                        key={gm.id}
                        type="button"
                        disabled={!isRunning || Boolean(cmdBusy)}
                        onClick={() =>
                          runServerCommands(
                            [`gamemode ${gm.id} ${player}`],
                            `Set ${player} to ${gm.label} mode`
                          )
                        }
                        className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer disabled:opacity-45"
                      >
                        {gm.label}
                      </button>
                    ))}

                    <button
                      type="button"
                      disabled={!isRunning || Boolean(cmdBusy)}
                      onClick={() =>
                        runServerCommands(
                          [
                            `effect give ${player} minecraft:instant_health 1 10 true`,
                            `effect give ${player} minecraft:saturation 1 20 true`,
                          ],
                          `Healed & fed ${player}`
                        )
                      }
                      title="Heal & refill hunger"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 cursor-pointer disabled:opacity-45"
                    >
                      <Heart className="w-3 h-3" />
                      <span>Heal</span>
                    </button>

                    <button
                      type="button"
                      disabled={!isRunning}
                      onClick={() =>
                        setActiveCardTool(isTpOpen ? null : { player, tool: 'tp' })
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-45 ${
                        isTpOpen
                          ? 'accent-pill'
                          : 'bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      <span>TP</span>
                    </button>

                    <button
                      type="button"
                      disabled={!isRunning}
                      onClick={() =>
                        setActiveCardTool(isGiveOpen ? null : { player, tool: 'give' })
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-45 ${
                        isGiveOpen
                          ? 'accent-pill'
                          : 'bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <Gift className="w-3 h-3" />
                      <span>Give</span>
                    </button>

                    <button
                      type="button"
                      disabled={!isRunning || Boolean(cmdBusy)}
                      onClick={() =>
                        runServerCommands([`kill ${player}`], `Killed ${player}`)
                      }
                      title={`Kill ${player}`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-500/12 hover:bg-rose-500/22 text-rose-300 border border-rose-500/30 cursor-pointer disabled:opacity-45"
                    >
                      <Skull className="w-3 h-3" />
                      <span>Kill</span>
                    </button>
                  </div>

                  {/* Inline TP Mini-Drawer */}
                  {isTpOpen && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={cardTpDest}
                        onChange={(e) => setCardTpDest(e.target.value)}
                        placeholder="Player name or x y z (e.g. 0 100 0)"
                        className="input-field flex-1 min-w-[150px] px-2.5 py-1.5 rounded-lg text-xs font-mono"
                      />
                      {online
                        .filter((other) => other !== player)
                        .slice(0, 2)
                        .map((other) => (
                          <button
                            key={other}
                            type="button"
                            onClick={() =>
                              runServerCommands(
                                [`tp ${player} ${other}`],
                                `Teleported ${player} → ${other}`
                              )
                            }
                            className="btn-secondary px-2 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                          >
                            → {other}
                          </button>
                        ))}
                      <button
                        type="button"
                        disabled={!cardTpDest.trim()}
                        onClick={() =>
                          runServerCommands(
                            [`tp ${player} ${cardTpDest.trim()}`],
                            `Teleported ${player} → ${cardTpDest.trim()}`
                          )
                        }
                        className="btn-primary px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Teleport
                      </button>
                    </div>
                  )}

                  {/* Inline Give Mini-Drawer */}
                  {isGiveOpen && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5">
                      <div className="flex-1 min-w-[150px]">
                        <CustomSelect
                          value={cardGiveItem}
                          onChange={setCardGiveItem}
                          options={GIVE_ITEM_PRESETS}
                          ariaLabel="Item to give"
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                        />
                      </div>
                      <input
                        type="number"
                        min={1}
                        max={640}
                        value={cardGiveCount}
                        onChange={(e) => setCardGiveCount(Math.max(1, Number(e.target.value)))}
                        className="input-field w-16 px-2 py-1.5 rounded-lg text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          runServerCommands(
                            [`give ${player} ${cardGiveItem} ${cardGiveCount}`],
                            `Gave ${cardGiveCount}× ${cardGiveItem.replace('minecraft:', '')} to ${player}`
                          )
                        }
                        className="btn-primary px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Give
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Built-In Commands Center (Works for Any Player, @a, or World Controls) */}
      <div className="surface rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Terminal className="w-4 h-4 accent-text" />
              Built-in Server &amp; Player Commands
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              1-click gamemode, teleport, kill, heal, give items, and world controls — no syntax to memorize.
            </p>
          </div>
          {!isRunning && (
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/12 text-amber-300 border border-amber-500/30">
              Start server to run live commands
            </span>
          )}
        </div>

        {/* Target Selector + Quick Player Actions */}
        <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">Target:</span>
            <div className="w-56">
              <CustomSelect
                value={selectedTarget}
                onChange={setSelectedTarget}
                options={targetOptions}
                ariaLabel="Command target player"
                className="w-full px-2.5 py-1.5 rounded-lg text-xs"
              />
            </div>
            {selectedTarget === '__custom__' && (
              <input
                type="text"
                value={customTarget}
                onChange={(e) => setCustomTarget(e.target.value)}
                placeholder="Player username (e.g. .itsurboynelvin or Steve)"
                className="input-field flex-1 min-w-[200px] px-3 py-1.5 rounded-lg text-xs font-mono"
              />
            )}
          </div>

          {/* Gamemode + Common Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'creative', label: 'Creative' },
                { id: 'survival', label: 'Survival' },
                { id: 'spectator', label: 'Spectator' },
                { id: 'adventure', label: 'Adventure' },
              ] as const
            ).map((gm) => (
              <button
                key={gm.id}
                type="button"
                disabled={!isRunning || Boolean(cmdBusy)}
                onClick={() =>
                  handleRunTargeted((t) => ({
                    cmds: [`gamemode ${gm.id} ${t}`],
                    msg: `Set ${t} to ${gm.label} mode`,
                  }))
                }
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-3 h-3 accent-text" />
                <span>{gm.label}</span>
              </button>
            ))}

            <button
              type="button"
              disabled={!isRunning || Boolean(cmdBusy)}
              onClick={() =>
                handleRunTargeted((t) => ({
                  cmds: [
                    `effect give ${t} minecraft:instant_health 1 10 true`,
                    `effect give ${t} minecraft:saturation 1 20 true`,
                  ],
                  msg: `Healed & fed ${t}`,
                }))
              }
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-300 cursor-pointer"
            >
              <Heart className="w-3 h-3" />
              <span>Heal &amp; Feed</span>
            </button>

            <button
              type="button"
              disabled={!isRunning || Boolean(cmdBusy)}
              onClick={() =>
                handleRunTargeted((t) => ({
                  cmds: [
                    `effect give ${t} minecraft:speed 120 1`,
                    `effect give ${t} minecraft:night_vision 300 0`,
                  ],
                  msg: `Gave Speed + Night Vision to ${t}`,
                }))
              }
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-sky-300 cursor-pointer"
            >
              <Zap className="w-3 h-3" />
              <span>Speed + Night Vision</span>
            </button>

            <button
              type="button"
              disabled={!isRunning || Boolean(cmdBusy)}
              onClick={() =>
                handleRunTargeted((t) => ({
                  cmds: [`clear ${t}`],
                  msg: `Cleared inventory of ${t}`,
                }))
              }
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Eraser className="w-3 h-3" />
              <span>Clear Inv</span>
            </button>

            <button
              type="button"
              disabled={!isRunning || Boolean(cmdBusy)}
              onClick={() =>
                handleRunTargeted((t) => ({
                  cmds: [`kill ${t}`],
                  msg: `Killed ${t}`,
                }))
              }
              className="btn-danger inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            >
              <Skull className="w-3 h-3" />
              <span>Kill</span>
            </button>
          </div>

          {/* Teleport & Give Item Builders */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pt-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0 inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 accent-text" />
                TP to:
              </span>
              <input
                type="text"
                value={tpDest}
                onChange={(e) => setTpDest(e.target.value)}
                placeholder="Player or x y z (e.g. 0 100 0)"
                className="input-field flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                disabled={!isRunning || Boolean(cmdBusy) || !tpDest.trim()}
                onClick={() =>
                  handleRunTargeted((t) => ({
                    cmds: [`tp ${t} ${tpDest.trim()}`],
                    msg: `Teleported ${t} → ${tpDest.trim()}`,
                  }))
                }
                className="btn-primary px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 cursor-pointer"
              >
                TP
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0 inline-flex items-center gap-1">
                <Gift className="w-3 h-3 accent-text" />
                Give:
              </span>
              <div className="flex-1 min-w-[130px]">
                <CustomSelect
                  value={giveItem}
                  onChange={setGiveItem}
                  options={[
                    ...GIVE_ITEM_PRESETS,
                    { value: '__custom_item__', label: 'Custom item ID...' },
                  ]}
                  ariaLabel="Give item preset"
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                />
              </div>
              {giveItem === '__custom_item__' && (
                <input
                  type="text"
                  value={giveCustomItem}
                  onChange={(e) => setGiveCustomItem(e.target.value)}
                  placeholder="minecraft:oak_log"
                  className="input-field w-36 px-2.5 py-1.5 rounded-lg text-xs font-mono"
                />
              )}
              <input
                type="number"
                min={1}
                max={640}
                value={giveCount}
                onChange={(e) => setGiveCount(Math.max(1, Number(e.target.value)))}
                className="input-field w-16 px-2 py-1.5 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                disabled={
                  !isRunning ||
                  Boolean(cmdBusy) ||
                  (giveItem === '__custom_item__' && !giveCustomItem.trim())
                }
                onClick={() => {
                  const itemId =
                    giveItem === '__custom_item__' ? giveCustomItem.trim() : giveItem;
                  handleRunTargeted((t) => ({
                    cmds: [`give ${t} ${itemId} ${giveCount}`],
                    msg: `Gave ${giveCount}× ${itemId.replace('minecraft:', '')} to ${t}`,
                  }));
                }}
                className="btn-primary px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 cursor-pointer"
              >
                Give
              </button>
            </div>
          </div>
        </div>

        {/* World & Server Quick Commands */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[var(--text-muted)] mr-1 inline-flex items-center gap-1">
            <Sun className="w-3.5 h-3.5 accent-text" />
            World:
          </span>
          {(
            [
              { cmd: 'time set day', label: 'Day' },
              { cmd: 'time set night', label: 'Night' },
              { cmd: 'weather clear', label: 'Clear Weather' },
              { cmd: 'weather rain', label: 'Rain' },
              { cmd: 'difficulty peaceful', label: 'Peaceful' },
              { cmd: 'difficulty normal', label: 'Normal' },
              { cmd: 'difficulty hard', label: 'Hard' },
              { cmd: 'gamerule keepInventory true', label: 'Keep Inventory ON' },
              { cmd: 'gamerule keepInventory false', label: 'Keep Inventory OFF' },
              { cmd: 'save-all', label: 'Save All' },
            ] as const
          ).map((item) => (
            <button
              key={item.cmd}
              type="button"
              disabled={!isRunning || Boolean(cmdBusy)}
              onClick={() => runServerCommands([item.cmd], `Ran /${item.cmd}`)}
              className="btn-secondary px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lists (Operators / Whitelist / Banned / Banned IPs) */}
      <div className="surface rounded-2xl overflow-hidden">
        <div className="px-4 pt-2 border-b border-[var(--border-subtle)] flex flex-wrap gap-1">
          {(
            [
              { id: 'ops', label: `Operators (${state?.ops.length ?? 0})`, icon: Crown },
              { id: 'whitelist', label: `Whitelist (${state?.whitelist.length ?? 0})`, icon: UserCheck },
              { id: 'bans', label: `Banned (${state?.banned_players.length ?? 0})`, icon: Ban },
              { id: 'ban_ips', label: `Banned IPs (${state?.banned_ips.length ?? 0})`, icon: Shield },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 -mb-px transition cursor-pointer ${
                  subTab === t.id
                    ? 'border-[var(--accent)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <form
          onSubmit={handleAdd}
          className="p-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-chip)] flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={inputName}
            onChange={(e) => setInputName(e.target.value)}
            placeholder={
              subTab === 'ban_ips'
                ? 'IP address (e.g. 192.168.1.50)'
                : 'Minecraft username (Java or .Bedrock)'
            }
            className="input-field flex-1 min-w-[200px] px-3 py-1.5 rounded-lg text-xs"
          />
          {subTab === 'ops' && (
            <CustomSelect
              value={String(opLevel)}
              onChange={(v) => setOpLevel(Number(v))}
              ariaLabel="OP permission level"
              options={[
                { value: '4', label: 'Level 4 (Admin)' },
                { value: '3', label: 'Level 3 (Moderator)' },
                { value: '2', label: 'Level 2 (Commands)' },
                { value: '1', label: 'Level 1 (Spawn)' },
              ]}
              className="px-2.5 py-1.5 rounded-lg text-xs min-w-[168px]"
            />
          )}
          {(subTab === 'bans' || subTab === 'ban_ips') && (
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason"
              className="input-field w-52 px-3 py-1.5 rounded-lg text-xs"
            />
          )}
          <button
            type="submit"
            disabled={busy || !inputName.trim()}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>
              {subTab === 'ops'
                ? 'Add op'
                : subTab === 'whitelist'
                ? 'Add player'
                : subTab === 'bans'
                ? 'Ban player'
                : 'Ban IP'}
            </span>
          </button>
        </form>

        <div className="divide-y divide-[var(--border-subtle)]">
          {loading ? (
            <div className="py-10 flex justify-center text-[var(--text-secondary)] text-xs">
              <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading...
            </div>
          ) : subTab === 'ops' ? (
            state?.ops.length ? (
              state.ops.map((op) => (
                <div key={op.uuid + op.name} className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-2">
                      {op.name}
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        L{op.level}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">{op.uuid}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.removeOp(server.id, op.name);
                      loadPlayers();
                    }}
                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <div className="py-9 text-center text-xs text-[var(--text-muted)]">No operators in ops.json</div>
            )
          ) : subTab === 'whitelist' ? (
            state?.whitelist.length ? (
              state.whitelist.map((p) => (
                <div key={p.uuid + p.name} className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">{p.name}</div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">{p.uuid}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.removeWhitelist(server.id, p.name);
                      loadPlayers();
                    }}
                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <div className="py-9 text-center text-xs text-[var(--text-muted)]">Whitelist is empty</div>
            )
          ) : subTab === 'bans' ? (
            state?.banned_players.length ? (
              state.banned_players.map((b) => (
                <div key={b.uuid + b.name} className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-rose-300">{b.name}</div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">{b.reason}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.unbanPlayer(server.id, b.name);
                      loadPlayers();
                    }}
                    className="btn-secondary px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
                  >
                    Pardon
                  </button>
                </div>
              ))
            ) : (
              <div className="py-9 text-center text-xs text-[var(--text-muted)]">No banned players</div>
            )
          ) : state?.banned_ips.length ? (
            state.banned_ips.map((b) => (
              <div key={b.ip} className="px-4 py-3 flex items-center justify-between">
                <div>
                  <div className="text-sm font-mono font-medium text-rose-300">{b.ip}</div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5">{b.reason}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await api.unbanIp(server.id, b.ip);
                    loadPlayers();
                  }}
                  className="btn-secondary px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
                >
                  Unban
                </button>
              </div>
            ))
          ) : (
            <div className="py-9 text-center text-xs text-[var(--text-muted)]">No banned IPs</div>
          )}
        </div>
      </div>
    </div>
  );
}
