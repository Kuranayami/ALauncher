import { motion } from 'framer-motion';
import { ArrowLeft, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';

interface RemoteAuthGateProps {
  publicHost: string | null;
  initialError?: string | null;
  isDesktopApp: boolean;
  onAuthenticated: () => void;
  onReturnLocal: () => void;
}

export function RemoteAuthGate({
  publicHost,
  initialError,
  isDesktopApp,
  onAuthenticated,
  onReturnLocal,
}: RemoteAuthGateProps) {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    initialError === 'invalid_invite'
      ? 'That invite link is invalid or expired. Ask the host for the latest shared link.'
      : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.authRemote(token.trim());
      onAuthenticated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-screen-safe w-screen launcher-frame flex items-center justify-center p-5 text-[var(--text-primary)]">
      <motion.form
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
        onSubmit={handleSubmit}
        className="modal-surface rounded-2xl p-7 max-w-md w-full space-y-5"
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl accent-pill flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold text-[var(--text-primary)]">
              ALauncher Remote Access
            </h1>
            <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
              {publicHost || 'Shared Control Panel'}
            </p>
          </div>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          This control panel is protected by a secret invite token. Paste the full invite link or token from your friend who is hosting the Minecraft server.
        </p>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div>
          <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1.5">
            Invite Link or Token
          </label>
          <input
            type="password"
            autoFocus
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste invite link or secret token..."
            className="input-field w-full px-3.5 py-2.5 rounded-xl text-xs font-mono"
          />
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="submit"
            disabled={busy || !token.trim()}
            className="btn-primary w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            <span>Unlock Control Panel</span>
          </button>

          {isDesktopApp && (
            <button
              type="button"
              onClick={onReturnLocal}
              className="btn-secondary w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to My Local ALauncher</span>
            </button>
          )}
        </div>
      </motion.form>
    </div>
  );
}
