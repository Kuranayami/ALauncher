import { motion } from 'framer-motion';

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <motion.div
      whileHover={{ scale: 1.025 }}
      transition={{ type: 'spring', stiffness: 420, damping: 24 }}
      className="flex items-center gap-3 select-none"
    >
      <div
        className="relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all duration-300"
        style={{
          background: 'linear-gradient(135deg, var(--accent) 0%, var(--accent-strong) 100%)',
          border: '1px solid rgba(var(--accent-rgb), 0.55)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.4), 0 8px 22px -6px rgba(var(--accent-rgb), 0.65)',
        }}
      >
        <svg viewBox="0 0 28 28" className="w-5 h-5" style={{ color: 'var(--accent-ink)' }} fill="none">
          <path
            d="M14 3L24 8.75V19.25L14 25L4 19.25V8.75L14 3Z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M9.6 18.2L14 9.2L18.4 18.2M11.3 15.4H16.7"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {!compact && (
        <div className="leading-none">
          <div className="font-display text-[17px] font-bold tracking-tight text-[var(--text-primary)]">
            ALauncher
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5 font-medium">
            Server Launcher
          </div>
        </div>
      )}
    </motion.div>
  );
}
