import {
  Ban,
  Crown,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import type { PlayersState, ServerRecord } from '../../types';
import { CustomSelect } from '../CustomSelect';

interface PlayersTabProps {
  server: ServerRecord;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type PlayerListTab = 'ops' | 'whitelist' | 'bans' | 'ban_ips';

export function PlayersTab({ server, onNotify }: PlayersTabProps) {
  const [state, setState] = useState<PlayersState | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<PlayerListTab>('ops');
  const [inputName, setInputName] = useState('');
  const [reason, setReason] = useState('Banned by operator');
  const [opLevel, setOpLevel] = useState(4);
  const [busy, setBusy] = useState(false);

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

  const online = server.runtime.online_players || [];

  return (
    <div className="space-y-4">
      {/* Online Players */}
      <div className="surface rounded-xl p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm font-semibold text-white">
            Online players{' '}
            <span className="font-mono text-xs text-[#8a8f98]">
              ({online.length}/{server.max_players})
            </span>
          </div>
          <button
            type="button"
            onClick={loadPlayers}
            className="btn-secondary p-1.5 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {online.length === 0 ? (
          <div className="py-5 text-center rounded-lg bg-[#111214] border border-[#22252b] text-xs text-[#656b76]">
            No players online right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {online.map((player) => (
              <div
                key={player}
                className="px-3 py-2.5 rounded-lg bg-[#111214] border border-[#24272d] flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-md bg-[#1d2822] text-[#7ce3a5] font-mono font-semibold text-xs flex items-center justify-center uppercase">
                    {player.slice(0, 2)}
                  </div>
                  <span className="text-sm font-medium text-white truncate">{player}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleQuickAction('op', player)}
                    title="Make operator"
                    className="p-1.5 rounded-md bg-[#262015] hover:bg-[#342a1a] text-[#f0be7a] cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickAction('kick', player)}
                    title="Kick"
                    className="p-1.5 rounded-md bg-[#1f2228] hover:bg-[#2a2e36] text-[#c5cad3] cursor-pointer"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickAction('ban', player)}
                    title="Ban"
                    className="p-1.5 rounded-md bg-[#2a1719] hover:bg-[#3a1f22] text-[#f08383] cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lists */}
      <div className="surface rounded-xl overflow-hidden">
        <div className="px-4 pt-2 border-b border-[#22252b] flex flex-wrap gap-1">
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
          className="p-3.5 border-b border-[#22252b] bg-[#131518] flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={inputName}
            onChange={(e) => setInputName(e.target.value)}
            placeholder={
              subTab === 'ban_ips' ? 'IP address (e.g. 192.168.1.50)' : 'Minecraft username'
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

        <div className="divide-y divide-[#22252b]">
          {loading ? (
            <div className="py-10 flex justify-center text-[#8a8f98] text-xs">
              <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading...
            </div>
          ) : subTab === 'ops' ? (
            state?.ops.length ? (
              state.ops.map((op) => (
                <div key={op.uuid + op.name} className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-white flex items-center gap-2">
                      {op.name}
                      <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#262015] text-[#f0be7a]">
                        L{op.level}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#656b76] mt-0.5">{op.uuid}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.removeOp(server.id, op.name);
                      loadPlayers();
                    }}
                    className="p-1.5 rounded-md text-[#6e7480] hover:text-[#f08383] hover:bg-[#e05252]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <div className="py-9 text-center text-xs text-[#656b76]">No operators in ops.json</div>
            )
          ) : subTab === 'whitelist' ? (
            state?.whitelist.length ? (
              state.whitelist.map((p) => (
                <div key={p.uuid + p.name} className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-white">{p.name}</div>
                    <div className="text-[11px] font-mono text-[#656b76] mt-0.5">{p.uuid}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.removeWhitelist(server.id, p.name);
                      loadPlayers();
                    }}
                    className="p-1.5 rounded-md text-[#6e7480] hover:text-[#f08383] hover:bg-[#e05252]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            ) : (
              <div className="py-9 text-center text-xs text-[#656b76]">Whitelist is empty</div>
            )
          ) : subTab === 'bans' ? (
            state?.banned_players.length ? (
              state.banned_players.map((b) => (
                <div key={b.uuid + b.name} className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-[#f39393]">{b.name}</div>
                    <div className="text-xs text-[#8a8f98] mt-0.5">{b.reason}</div>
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
              <div className="py-9 text-center text-xs text-[#656b76]">No banned players</div>
            )
          ) : state?.banned_ips.length ? (
            state.banned_ips.map((b) => (
              <div key={b.ip} className="px-4 py-3 flex items-center justify-between">
                <div>
                  <div className="text-sm font-mono font-medium text-[#f39393]">{b.ip}</div>
                  <div className="text-xs text-[#8a8f98] mt-0.5">{b.reason}</div>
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
            <div className="py-9 text-center text-xs text-[#656b76]">No banned IPs</div>
          )}
        </div>
      </div>
    </div>
  );
}
