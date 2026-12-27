import { motion } from 'framer-motion';
import { THEME_MAP, type ThemeId } from '../themes';
import type { LoaderType } from '../types';

/** Bespoke multi-tone vector emblems for each Minecraft server engine */
export function EngineEmblem({
  loader,
  size = 'md',
}: {
  loader: LoaderType;
  size?: 'sm' | 'md' | 'lg';
}) {
  const box =
    size === 'sm'
      ? 'w-8 h-8 rounded-lg'
      : size === 'lg'
      ? 'w-12 h-12 rounded-xl'
      : 'w-10 h-10 rounded-xl';
  const svgSize = size === 'sm' ? 'w-5 h-5' : size === 'lg' ? 'w-7 h-7' : 'w-6 h-6';

  if (loader === 'vanilla') {
    return (
      <div
        className={`${box} bg-gradient-to-br from-[#1f422b] via-[#152d1f] to-[#0f1c14] border border-[#34d399]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_16px_-6px_rgba(34,197,94,0.45)] flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 32 32" className={svgSize} fill="none">
          <path d="M16 4L27 10L16 16L5 10L16 4Z" fill="#4ADE80" />
          <path d="M16 4L27 10L16 16L16 4Z" fill="#22C55E" fillOpacity="0.45" />
          <path d="M5 10L16 16V28L5 22V10Z" fill="#7C5338" />
          <path d="M5 10L16 16V20L12.5 18.2V19.6L9 17.7V16.2L5 14V10Z" fill="#22C55E" />
          <path d="M27 10L16 16V28L27 22V10Z" fill="#5A3B27" />
          <path d="M27 10L16 16V20L19.5 18.1V19.5L23.5 17.3V15.8L27 14V10Z" fill="#16A34A" />
          <path d="M16 4L27 10L16 16L5 10L16 4Z" stroke="#BBF7D0" strokeOpacity="0.45" strokeWidth="0.9" />
        </svg>
      </div>
    );
  }

  if (loader === 'fabric') {
    return (
      <div
        className={`${box} bg-gradient-to-br from-[#3d311d] via-[#271f13] to-[#17130d] border border-[#f5c26b]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_16px_-6px_rgba(245,180,80,0.4)] flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 32 32" className={svgSize} fill="none">
          <path
            d="M11 7C11 5.34 12.34 4 14 4H24C25.66 4 27 5.34 27 7C27 8.66 25.66 10 24 10H22V23C22 25.76 19.76 28 17 28H9C6.79 28 5 26.21 5 24C5 21.79 6.79 20 9 20H11V7Z"
            fill="#F3DFB8"
          />
          <path
            d="M11 7C11 5.34 12.34 4 14 4H24C25.66 4 27 5.34 27 7C27 8.66 25.66 10 24 10H11V7Z"
            fill="#E0B973"
          />
          <path
            d="M9 20H18C19.66 20 21 21.34 21 23V24C21 26.21 19.21 28 17 28H9C6.79 28 5 26.21 5 24C5 21.79 6.79 20 9 20Z"
            fill="#D5A65A"
          />
          <path d="M14 13.5H19.5M14 16.5H18" stroke="#785320" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  if (loader === 'forge') {
    return (
      <div
        className={`${box} bg-gradient-to-br from-[#232b4f] via-[#171c36] to-[#101324] border border-[#818cf8]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_16px_-6px_rgba(99,102,241,0.48)] flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 32 32" className={svgSize} fill="none">
          <path
            d="M4 11H26L28 13.5C26 16.5 23.2 17.5 20.5 17.5H19.5L21 22H24.5V25.5H7.5V22H11L12.5 17.5H10.5C7 17.5 4.8 15 4 11Z"
            fill="#A5B4FC"
          />
          <path d="M4 11H26L28 13.5H7C5.4 13.5 4.4 12.5 4 11Z" fill="#E0E7FF" />
          <path d="M11 22H21L24.5 25.5H7.5L11 22Z" fill="#6366F1" />
          <circle cx="21" cy="7.5" r="1.4" fill="#FBBF24" />
          <circle cx="16.5" cy="6" r="1" fill="#FDE68A" />
        </svg>
      </div>
    );
  }

  if (loader === 'neoforge') {
    return (
      <div
        className={`${box} bg-gradient-to-br from-[#472515] via-[#2c170e] to-[#190e09] border border-[#fb923c]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_16px_-6px_rgba(249,115,22,0.48)] flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 32 32" className={svgSize} fill="none">
          <path
            d="M16.5 4C18.5 8.5 24 10.5 24 17C24 21.97 20.42 26 16 26C11.58 26 8 21.97 8 17C8 13.6 9.8 11.2 11.5 9.6C11.3 11.6 12.2 13 13.4 13.5C12.7 10.2 14.3 6.5 16.5 4Z"
            fill="#FB923C"
          />
          <path
            d="M16.2 12.5C17.4 15 20.2 16.4 20.2 19.6C20.2 22.4 18.3 24.5 16 24.5C13.7 24.5 11.8 22.4 11.8 19.6C11.8 17.5 13.2 15.8 14.6 14.9C14.7 16.1 15.3 16.8 15.9 17.1C15.5 15.4 15.7 13.8 16.2 12.5Z"
            fill="#FDE047"
          />
          <path d="M10 26.5H22" stroke="#F97316" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  if (loader === 'crossplay') {
    return (
      <div
        className={`${box} bg-gradient-to-br from-[#13424a] via-[#102d38] to-[#0d1c24] border border-[#2dd4bf]/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_16px_-6px_rgba(45,212,191,0.5)] flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 32 32" className={svgSize} fill="none">
          {/* Java emerald cube (left) + Bedrock cyan diamond (right) linked by bridge arc */}
          <path d="M10.5 7L16.5 10.2L10.5 13.4L4.5 10.2L10.5 7Z" fill="#4ADE80" />
          <path d="M4.5 10.2L10.5 13.4V20.5L4.5 17.3V10.2Z" fill="#22C55E" />
          <path d="M16.5 10.2L10.5 13.4V20.5L16.5 17.3V10.2Z" fill="#15803D" />
          <path d="M21.5 12L27.5 15.2L21.5 18.4L15.5 15.2L21.5 12Z" fill="#67E8F9" />
          <path d="M15.5 15.2L21.5 18.4V25.5L15.5 22.3V15.2Z" fill="#06B6D4" />
          <path d="M27.5 15.2L21.5 18.4V25.5L27.5 22.3V15.2Z" fill="#0E7490" />
          <path
            d="M11 6.5C14.8 4.2 19.6 5.2 22 9.2"
            stroke="#A5F3FC"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="22.5" cy="9.5" r="1.4" fill="#FDE047" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`${box} bg-gradient-to-br from-[#16364d] via-[#102536] to-[#0b1824] border border-[#38bdf8]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_16px_-6px_rgba(56,189,248,0.45)] flex items-center justify-center shrink-0`}
    >
      <svg viewBox="0 0 32 32" className={svgSize} fill="none">
        <path d="M27 6L5 15.2L13.6 18.4L27 6Z" fill="#E0F2FE" />
        <path d="M27 6L13.6 18.4L17.6 26.5L27 6Z" fill="#7DD3FC" />
        <path d="M13.6 18.4L15.4 24.2L18.2 20.6L13.6 18.4Z" fill="#0284C7" />
      </svg>
    </div>
  );
}

const RISING_MOTES = [
  { left: '16%', delay: '0s', size: 6, idx: 0 },
  { left: '34%', delay: '-1.5s', size: 4, idx: 1 },
  { left: '54%', delay: '-3.1s', size: 5, idx: 2 },
  { left: '72%', delay: '-0.8s', size: 6, idx: 0 },
  { left: '84%', delay: '-2.4s', size: 4, idx: 1 },
];

/** Theme-reactive floating isometric Minecraft voxel island with rising pixel motes */
export function HeroVoxelArt({ theme = 'emerald' }: { theme?: ThemeId }) {
  const def = THEME_MAP[theme] || THEME_MAP.emerald;
  const [topA, topB, topC] = def.blockTop;
  const [p0, p1, p2] = def.particleColors;
  const gradId = `voxelTop-${theme}`;

  return (
    <div className="relative w-[235px] h-[178px] select-none shrink-0 hidden md:flex items-center justify-center">
      {/* Ambient theme aurora behind cube */}
      <div
        className="absolute w-40 h-40 rounded-full blur-3xl animate-aurora pointer-events-none"
        style={{ backgroundColor: def.accentHex, opacity: 0.24 }}
      />
      <div
        className="absolute w-24 h-24 -right-1 top-3 rounded-full blur-2xl animate-aurora pointer-events-none"
        style={{ backgroundColor: def.accentSecondaryHex, opacity: 0.18, animationDelay: '-3.5s' }}
      />

      {/* Rising Minecraft sparkle / ember / Enderman particles */}
      {RISING_MOTES.map((m, i) => (
        <span
          key={i}
          className="absolute bottom-6 rounded-[2px] animate-particle-rise pointer-events-none"
          style={{
            left: m.left,
            width: `${m.size}px`,
            height: `${m.size}px`,
            animationDelay: m.delay,
            backgroundColor: def.particleColors[m.idx],
            boxShadow: `0 0 10px ${def.particleColors[m.idx]}`,
          }}
        />
      ))}

      {/* Interactive hover-lift isometric Minecraft block */}
      <motion.svg
        viewBox="0 0 220 175"
        className="w-full h-full drop-shadow-[0_24px_30px_rgba(0,0,0,0.55)] cursor-pointer"
        fill="none"
        initial={{ opacity: 0, scale: 0.9, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        whileHover={{ scale: 1.06, rotate: -1.5 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      >
        <ellipse cx="110" cy="154" rx="52" ry="12" fill="#000000" fillOpacity="0.38" />

        <g className="animate-float-slow">
          {/* Top Face */}
          <path d="M110 30L166 60L110 90L54 60L110 30Z" fill={`url(#${gradId})`} />
          <path
            d="M82 45L138 75M138 45L82 75"
            stroke="#FFFFFF"
            strokeOpacity="0.22"
            strokeWidth="1"
          />

          {/* Left Stone Face */}
          <path d="M54 60L110 90V142L54 112V60Z" fill="url(#leftStoneDark)" />
          <path
            d="M54 60L110 90V104L98 98V103L84 95V90L72 84V89L54 79V60Z"
            fill={topB}
          />
          <path d="M72 103L82 108V116L72 111V103Z" fill={def.blockOreLeft} />
          <path d="M90 116L97 120V127L90 123V116Z" fill={topA} />

          {/* Right Stone Face */}
          <path d="M166 60L110 90V142L166 112V60Z" fill="url(#rightStoneDark)" />
          <path
            d="M166 60L110 90V104L124 96.5V101L139 93V88L152 81V86L166 78.5V60Z"
            fill={topC}
          />
          <path d="M132 105L143 99V108L132 114V105Z" fill={def.blockOreRight} />
          <path d="M148 92L155 88V95L148 99V92Z" fill={p1} />

          <path
            d="M110 30L166 60L110 90L54 60L110 30Z"
            stroke="#FFFFFF"
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
        </g>

        {/* Orbiting Mini Cube 1 */}
        <g className="animate-float-alt">
          <path d="M186 24L200 31.5L186 39L172 31.5L186 24Z" fill={p0} />
          <path d="M172 31.5L186 39V52L172 44.5V31.5Z" fill={topB} />
          <path d="M200 31.5L186 39V52L200 44.5V31.5Z" fill={topC} />
        </g>

        {/* Orbiting Mini Cube 2 */}
        <g className="animate-float-alt" style={{ animationDelay: '-2.5s' }}>
          <path d="M30 82L41 88L30 94L19 88L30 82Z" fill={p1} />
          <path d="M19 88L30 94V104L19 98V88Z" fill={def.accentSecondaryHex} />
          <path d="M41 88L30 94V104L41 98V88Z" fill="#1E293B" fillOpacity="0.65" />
        </g>

        {/* Orbiting Tiny Spark Cube 3 */}
        <g className="animate-float-slow" style={{ animationDelay: '-1.8s' }}>
          <path d="M42 28L50 32.5L42 37L34 32.5L42 28Z" fill={p2} />
          <path d="M34 32.5L42 37V44L34 39.5V32.5Z" fill={p2} fillOpacity="0.75" />
          <path d="M50 32.5L42 37V44L50 39.5V32.5Z" fill="#000000" fillOpacity="0.35" />
        </g>

        <defs>
          <linearGradient id={gradId} x1="54" y1="30" x2="166" y2="90" gradientUnits="userSpaceOnUse">
            <stop stopColor={topA} />
            <stop offset="0.55" stopColor={topB} />
            <stop offset="1" stopColor={topC} />
          </linearGradient>
          <linearGradient id="leftStoneDark" x1="54" y1="60" x2="110" y2="142" gradientUnits="userSpaceOnUse">
            <stop stopColor="#353E52" />
            <stop offset="1" stopColor="#1E2432" />
          </linearGradient>
          <linearGradient id="rightStoneDark" x1="166" y1="60" x2="110" y2="142" gradientUnits="userSpaceOnUse">
            <stop stopColor="#262D3D" />
            <stop offset="1" stopColor="#141822" />
          </linearGradient>
        </defs>
      </motion.svg>
    </div>
  );
}
