import { Image as ImageIcon, Loader2, Sparkles, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import type { ServerRecord } from '../../types';

interface MotdIconDesignerProps {
  server: ServerRecord;
  motd: string;
  onChangeMotd: (next: string) => void;
  onIconChanged: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const MC_COLORS: Array<{ code: string; hex: string; name: string }> = [
  { code: '§0', hex: '#000000', name: 'Black' },
  { code: '§1', hex: '#0000AA', name: 'Dark Blue' },
  { code: '§2', hex: '#00AA00', name: 'Dark Green' },
  { code: '§3', hex: '#00AAAA', name: 'Dark Aqua' },
  { code: '§4', hex: '#AA0000', name: 'Dark Red' },
  { code: '§5', hex: '#AA00AA', name: 'Dark Purple' },
  { code: '§6', hex: '#FFAA00', name: 'Gold' },
  { code: '§7', hex: '#AAAAAA', name: 'Gray' },
  { code: '§8', hex: '#555555', name: 'Dark Gray' },
  { code: '§9', hex: '#5555FF', name: 'Blue' },
  { code: '§a', hex: '#55FF55', name: 'Green' },
  { code: '§b', hex: '#55FFFF', name: 'Aqua' },
  { code: '§c', hex: '#FF5555', name: 'Red' },
  { code: '§d', hex: '#FF55FF', name: 'Light Purple' },
  { code: '§e', hex: '#FFFF55', name: 'Yellow' },
  { code: '§f', hex: '#FFFFFF', name: 'White' },
];

const COLOR_MAP: Record<string, string> = Object.fromEntries(
  MC_COLORS.map((c) => [c.code[1].toLowerCase(), c.hex])
);

const MOTD_PRESETS = [
  { label: 'Violet SMP', value: '§d§lALauncher SMP §7— §fSurvival & Friends\n§7Join now on §b1.21+' },
  { label: 'Emerald Survival', value: '§a§lEmerald Survival §8| §fVanilla+\n§724/7 Cozy World §e★ Welcome!' },
  { label: 'Crossplay Hub', value: '§b§lJava §f+ §a§lBedrock §dCrossplay!\n§7PC, Phone, Xbox, PS & Switch welcome' },
];

/** Render Minecraft § / & color & format codes into live styled spans */
function renderMinecraftText(raw: string) {
  const normalized = raw.replace(/\\n/g, '\n').replace(/&([0-9a-fk-or])/gi, '§$1');
  const lines = normalized.split('\n').slice(0, 2);

  return lines.map((line, lineIdx) => {
    const tokens: Array<{
      text: string;
      color: string;
      bold: boolean;
      italic: boolean;
      underline: boolean;
      strike: boolean;
    }> = [];
    let color = '#AAAAAA';
    let bold = false;
    let italic = false;
    let underline = false;
    let strike = false;
    let buf = '';

    const flush = () => {
      if (buf) {
        tokens.push({ text: buf, color, bold, italic, underline, strike });
        buf = '';
      }
    };

    for (let i = 0; i < line.length; i++) {
      if (line[i] === '§' && i + 1 < line.length) {
        const ch = line[i + 1].toLowerCase();
        if (COLOR_MAP[ch]) {
          flush();
          color = COLOR_MAP[ch];
          bold = italic = underline = strike = false;
          i++;
          continue;
        }
        if (ch === 'l') {
          flush();
          bold = true;
          i++;
          continue;
        }
        if (ch === 'o') {
          flush();
          italic = true;
          i++;
          continue;
        }
        if (ch === 'n') {
          flush();
          underline = true;
          i++;
          continue;
        }
        if (ch === 'm') {
          flush();
          strike = true;
          i++;
          continue;
        }
        if (ch === 'r') {
          flush();
          color = '#AAAAAA';
          bold = italic = underline = strike = false;
          i++;
          continue;
        }
      }
      buf += line[i];
    }
    flush();

    return (
      <div key={lineIdx} className="truncate min-h-[18px]">
        {tokens.length === 0 ? (
          <span>&nbsp;</span>
        ) : (
          tokens.map((t, idx) => (
            <span
              key={idx}
              style={{
                color: t.color,
                fontWeight: t.bold ? 700 : 400,
                fontStyle: t.italic ? 'italic' : 'normal',
                textDecoration: `${t.underline ? 'underline' : ''} ${t.strike ? 'line-through' : ''}`.trim() || 'none',
              }}
            >
              {t.text}
            </span>
          ))
        )}
      </div>
    );
  });
}

async function resizeTo64Png(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  // Center-crop square
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, 64, 64);
  bitmap.close();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode 64x64 PNG'));
    }, 'image/png');
  });
}

export function MotdIconDesigner({
  server,
  motd,
  onChangeMotd,
  onIconChanged,
  onNotify,
}: MotdIconDesignerProps) {
  const [iconBust, setIconBust] = useState(Date.now());
  const [hasIcon, setHasIcon] = useState(Boolean(server.has_icon));
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setHasIcon(Boolean(server.has_icon));
  }, [server.id, server.has_icon]);

  const insertCode = (code: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChangeMotd(motd + code);
      return;
    }
    const start = el.selectionStart ?? motd.length;
    const end = el.selectionEnd ?? motd.length;
    const next = motd.slice(0, start) + code + motd.slice(end);
    onChangeMotd(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + code.length, start + code.length);
    });
  };

  const handleIconFile = async (file: File) => {
    setUploadingIcon(true);
    try {
      const pngBlob = await resizeTo64Png(file);
      await api.uploadServerIcon(server.id, pngBlob);
      setHasIcon(true);
      setIconBust(Date.now());
      onIconChanged();
      onNotify('Uploaded 64×64 server-icon.png (restart server to refresh in Minecraft)', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleDeleteIcon = async () => {
    try {
      await api.deleteServerIcon(server.id);
      setHasIcon(false);
      onIconChanged();
      onNotify('Removed custom server-icon.png', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const displayMotd = motd.replace(/\\n/g, '\n');

  return (
    <div className="surface rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 accent-text" />
            Server Icon &amp; Live MOTD Designer
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Drop any image (auto-cropped to 64×64 <code className="font-mono">server-icon.png</code>) and style your multiplayer MOTD. Click <strong>Save properties</strong> below to apply MOTD changes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {MOTD_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => onChangeMotd(p.value.replace(/\n/g, '\\n'))}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Minecraft Multiplayer Server List Preview */}
      <div className="rounded-xl bg-[#101218] border border-white/10 p-3.5 flex items-center gap-3.5 shadow-inner">
        <div
          onClick={() => inputRef.current?.click()}
          title="Click to upload server-icon.png"
          className="relative w-16 h-16 rounded-lg bg-[#1d212b] border border-white/15 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer group"
        >
          {hasIcon ? (
            <img
              src={`/api/servers/${encodeURIComponent(server.id)}/icon?t=${iconBust}`}
              alt="server-icon"
              onError={() => setHasIcon(false)}
              className="w-full h-full object-cover [image-rendering:pixelated]"
            />
          ) : (
            <ImageIcon className="w-6 h-6 text-[#6c7589]" />
          )}
          <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
            {uploadingIcon ? (
              <Loader2 className="w-4 h-4 animate-spin text-white" />
            ) : (
              <Upload className="w-4 h-4 text-white" />
            )}
          </div>
        </div>

        <div className="flex-1 min-w-0 font-mono">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-white truncate">{server.name}</span>
            <div className="flex items-center gap-2 shrink-0 text-xs text-[#aaaaaa]">
              <span>
                {server.runtime.player_count}/{server.max_players}
              </span>
              {/* Classic 5-bar green Minecraft ping meter */}
              <div className="flex items-end gap-[2px] h-3">
                {[4, 6, 8, 10, 12].map((h, i) => (
                  <span
                    key={i}
                    style={{ height: `${h}px` }}
                    className="w-[3px] rounded-[1px] bg-[#22c55e]"
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="text-[13px] leading-[1.35] mt-1">
            {renderMinecraftText(displayMotd || 'A Minecraft Server')}
          </div>
        </div>
      </div>

      {/* Controls: Icon Upload + Color/Format Swatches + MOTD Input */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {MC_COLORS.map((c) => (
            <button
              key={c.code}
              type="button"
              title={`${c.name} (${c.code})`}
              onClick={() => insertCode(c.code)}
              style={{ backgroundColor: c.hex }}
              className="w-5 h-5 rounded-md border border-white/25 hover:scale-110 transition cursor-pointer"
            />
          ))}
          <span className="w-px h-4 bg-[var(--border-subtle)] mx-1" />
          {[
            { code: '§l', label: 'B', cls: 'font-bold' },
            { code: '§o', label: 'I', cls: 'italic' },
            { code: '§n', label: 'U', cls: 'underline' },
            { code: '§r', label: 'Reset', cls: '' },
          ].map((f) => (
            <button
              key={f.code}
              type="button"
              onClick={() => insertCode(f.code)}
              className={`px-2 py-0.5 rounded-md text-[11px] bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer ${f.cls}`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleIconFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={uploadingIcon}
            onClick={() => inputRef.current?.click()}
            className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
          >
            <Upload className="w-3 h-3 accent-text" />
            <span>{hasIcon ? 'Change Icon' : 'Upload Icon'}</span>
          </button>
          {hasIcon && (
            <button
              type="button"
              onClick={handleDeleteIcon}
              title="Remove custom icon"
              className="btn-secondary p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <textarea
        ref={textareaRef}
        rows={2}
        value={displayMotd}
        onChange={(e) => onChangeMotd(e.target.value.replace(/\r?\n/g, '\\n'))}
        placeholder="Line 1 of your MOTD&#10;Line 2 (optional)"
        className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
      />
    </div>
  );
}
