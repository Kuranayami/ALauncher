import {
  Accessibility,
  CheckCircle2,
  Cookie,
  ExternalLink,
  FileText,
  Globe,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';

type LegalTab = 'privacy' | 'terms' | 'cookies' | 'copyright';

const THIRD_PARTY_SERVICES = [
  {
    service: 'Mojang / Piston Meta',
    purpose: 'Fetch official Minecraft version list and download Vanilla server JARs',
    when: 'When listing versions or creating a Vanilla server',
  },
  {
    service: 'Fabric, Forge, NeoForge, PaperMC',
    purpose: 'Download official server software loaders and builds',
    when: 'When creating or updating a modded/plugin server',
  },
  {
    service: 'Eclipse Adoptium (Temurin)',
    purpose: 'Download SHA-256 verified portable Java runtimes',
    when: 'When you install a Java runtime in Java Runtimes',
  },
  {
    service: 'GeyserMC (Geyser + Floodgate)',
    purpose: 'Enable optional Java + Bedrock Crossplay',
    when: 'When you create a Crossplay server or enable Crossplay',
  },
  {
    service: 'Modrinth & CurseForge',
    purpose: 'Search and download modpacks, mods, plugins, datapacks, and worlds',
    when: 'When you browse Discover or install content (CurseForge requires your optional API key)',
  },
  {
    service: 'playit.gg & Cloudflare Quick Tunnels',
    purpose: 'Optional game port tunneling or temporary HTTPS Remote Co-Admin sharing',
    when: 'Only when you explicitly start a tunnel in Multiplayer',
  },
  {
    service: 'Discord Webhooks',
    purpose: 'Optional server start/stop/crash notifications to your own channel',
    when: 'Only if you paste a Discord webhook URL in Settings',
  },
];

export function LegalView() {
  const [tab, setTab] = useState<LegalTab>('privacy');

  const tabs: Array<{ id: LegalTab; label: string; icon: typeof ShieldCheck }> = [
    { id: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
    { id: 'terms', label: 'Terms & License', icon: FileText },
    { id: 'cookies', label: 'Cookies & Storage', icon: Cookie },
    { id: 'copyright', label: 'Disclaimers & A11y', icon: Accessibility },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Legal, Privacy &amp; About
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">
            Transparency, software license terms, official links, and Minecraft trademark disclaimers for ALauncher.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://kuralauncher.ai.studio/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold"
          >
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Official Website</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
          <a
            href="https://github.com/Kuranayami/ALauncher"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
          >
            <span>GitHub Releases</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Prominent Mojang / Microsoft Non-Affiliation Notice (Always Visible) */}
      <section
        aria-labelledby="mojang-disclaimer-heading"
        className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-3"
      >
        <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 text-xs leading-relaxed">
          <h2
            id="mojang-disclaimer-heading"
            className="font-display text-sm font-bold text-[var(--text-primary)]"
          >
            Official Non-Affiliation Disclaimer
          </h2>
          <blockquote className="hang-quotes text-[var(--text-primary)] font-semibold">
            &ldquo;NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.&rdquo;
          </blockquote>
          <p className="text-[var(--text-secondary)]">
            ALauncher is an independent, proprietary server management application created by{' '}
            <strong className="text-[var(--text-primary)]">Kuranayami</strong> (All Rights Reserved). Official downloads are published exclusively at{' '}
            <a
              href="https://kuralauncher.ai.studio/"
              target="_blank"
              rel="noopener noreferrer"
              className="accent-text underline"
            >
              kuralauncher.ai.studio
            </a>{' '}
            and{' '}
            <a
              href="https://github.com/Kuranayami/ALauncher"
              target="_blank"
              rel="noopener noreferrer"
              className="accent-text underline"
            >
              github.com/Kuranayami/ALauncher
            </a>
            .
          </p>
        </div>
      </section>

      {/* Section Tabs */}
      <div
        role="tablist"
        aria-label="Legal and policy sections"
        className="flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                active
                  ? 'accent-pill'
                  : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panel: Privacy Policy */}
      {tab === 'privacy' && (
        <div role="tabpanel" className="space-y-4">
          <div className="surface rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              Local-First Privacy Policy
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              ALauncher runs entirely on your own machine (<code className="font-mono">127.0.0.1</code>). We do not operate central user accounts, tracking servers, analytics scripts, ad networks, or crash-reporting telemetry.
            </p>
            <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 accent-text shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[var(--text-primary)]">Only necessary local data:</strong> Server configs, worlds, mods, logs, and optional API keys/webhooks are stored strictly inside your local <code className="font-mono">data/</code> folder.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 accent-text shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[var(--text-primary)]">Zero analytics or tracking:</strong> ALauncher never sends usage metrics, hardware fingerprints, IP addresses, or personal data to the developer.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 accent-text shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[var(--text-primary)]">You control external requests:</strong> Network calls happen only when you click an action that talks to an external game/mod/tunnel service listed below.
                </span>
              </li>
            </ul>
          </div>

          <div className="surface rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
              Optional Third-Party Services &amp; APIs
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              When you trigger downloads, mod searches, or optional tunneling, your device connects directly to those providers under their respective privacy policies:
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <caption className="visually-hidden">
                  Optional third-party services contacted by ALauncher when triggered by the user
                </caption>
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th scope="col" className="py-2 pr-3 font-semibold">Service</th>
                    <th scope="col" className="py-2 pr-3 font-semibold">Purpose</th>
                    <th scope="col" className="py-2 font-semibold">When contacted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {THIRD_PARTY_SERVICES.map((row) => (
                    <tr key={row.service}>
                      <th scope="row" className="py-2.5 pr-3 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        {row.service}
                      </th>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">{row.purpose}</td>
                      <td className="py-2.5 text-[var(--text-muted)]">{row.when}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab Panel: Terms & License */}
      {tab === 'terms' && (
        <div role="tabpanel" className="space-y-4">
          <div className="surface rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 accent-text" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Terms of Use &amp; Software License
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              Copyright &copy; 2026&ndash;2027 <strong className="text-[var(--text-primary)]">Kuranayami</strong>. <strong className="text-[var(--text-primary)]">All Rights Reserved.</strong> Official builds of ALauncher are free to download and run for personal, non-commercial use. Copying, modifying, rebranding, redistributing, or republishing ALauncher or its code as your own software without prior written permission is strictly prohibited.
            </p>
            <div className="space-y-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">
              <p className="hang-quotes">
                <strong className="text-[var(--text-primary)]">1. Provided &ldquo;As Is&rdquo;:</strong>{' '}
                ALauncher is provided without warranty of any kind, express or implied. Always keep regular backups of important Minecraft worlds before installing mods, upgrading server engines, or importing folders.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">2. Minecraft EULA Compliance:</strong>{' '}
                Running a Minecraft server requires accepting Mojang&apos;s official End User License Agreement (
                <a
                  href="https://aka.ms/MinecraftEULA"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="accent-text underline"
                >
                  aka.ms/MinecraftEULA
                </a>
                ). You are responsible for complying with the Minecraft EULA and applicable local laws when hosting a server for other players.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">3. Third-Party Mods, Plugins &amp; Tunnels:</strong>{' '}
                Mods, modpacks, plugins, datapacks, and worlds downloaded via Modrinth, CurseForge, or manual uploads belong to their respective authors and are governed by their own licenses. Only install content from creators you trust and only share Remote Co-Admin links with trusted friends.
              </p>
              <p>
                <strong className="text-[var(--text-primary)]">4. Self-Hosting &amp; Network Safety:</strong>{' '}
                Never expose port <code className="font-mono">8765</code> directly on your router. Use the built-in playit.gg game tunnel for Minecraft traffic and the opt-in password-protected Cloudflare Quick Tunnel only when temporarily sharing control with a co-admin.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Tab Panel: Cookies & Local Storage */}
      {tab === 'cookies' && (
        <div role="tabpanel" className="space-y-4">
          <div className="surface rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              Cookies &amp; Local Storage Notice
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              ALauncher does <strong className="text-[var(--text-primary)]">not</strong> use advertising, analytics, or cross-site tracking cookies. Only strictly necessary local browser storage is used for core app functionality:
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <caption className="visually-hidden">
                  Cookies and browser storage entries used by ALauncher
                </caption>
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th scope="col" className="py-2 pr-3 font-semibold">Key / Cookie</th>
                    <th scope="col" className="py-2 pr-3 font-semibold">Type</th>
                    <th scope="col" className="py-2 font-semibold">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <th scope="row" className="py-2.5 pr-3 font-mono text-[var(--text-primary)]">
                      alauncher_theme
                    </th>
                    <td className="py-2.5 pr-3 text-[var(--text-secondary)]">localStorage</td>
                    <td className="py-2.5 text-[var(--text-secondary)]">
                      Remembers your selected color theme locally on this device.
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-2.5 pr-3 font-mono text-[var(--text-primary)]">
                      alauncher_sidebar_collapsed
                    </th>
                    <td className="py-2.5 pr-3 text-[var(--text-secondary)]">localStorage</td>
                    <td className="py-2.5 text-[var(--text-secondary)]">
                      Remembers whether the navigation sidebar is expanded or collapsed.
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-2.5 pr-3 font-mono text-[var(--text-primary)]">
                      alauncher_remote_session
                    </th>
                    <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                      Strictly necessary cookie (HttpOnly, Secure, SameSite=Lax)
                    </td>
                    <td className="py-2.5 text-[var(--text-secondary)]">
                      Set only when signing into an opt-in Remote Co-Admin Cloudflare link to authenticate your session.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab Panel: Copyright, Trademarks & Accessibility */}
      {tab === 'copyright' && (
        <div role="tabpanel" className="space-y-4">
          <div className="surface rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              Original Artwork, Copyright &amp; Trademarks
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              ALauncher&apos;s interface layout, geometric vector emblems, and isometric icons are original works created for ALauncher. UI icons are provided by{' '}
              <strong className="text-[var(--text-primary)]">Lucide</strong> under the ISC License. Mod, modpack, and plugin thumbnails shown in Discover are fetched live from Modrinth or CurseForge and remain the property of their respective authors.
            </p>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Minecraft is a trademark of Mojang Synergies AB / Microsoft Corporation. Fabric, Forge, NeoForge, PaperMC, GeyserMC, Modrinth, CurseForge, playit.gg, Cloudflare, Discord, and Eclipse Adoptium are trademarks or registered trademarks of their respective owners and are used strictly for descriptive compatibility reference.
            </p>
          </div>

          <div className="surface rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              Accessibility Statement
            </h2>
            <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 accent-text shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[var(--text-primary)]">WCAG AA Contrast:</strong> Primary, secondary, and muted text tokens across all 5 themes are calibrated for readable contrast, with Windows Forced Colors (High Contrast) support.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 accent-text shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[var(--text-primary)]">Keyboard &amp; Screen Reader Support:</strong> Includes a skip-to-main-content link, semantic page landmarks, labeled navigation &amp; icon buttons, visible <code className="font-mono">:focus-visible</code> outlines, and native HTML <code className="font-mono">&lt;dialog&gt;</code> modals with Escape dismissal.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 accent-text shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong className="text-[var(--text-primary)]">Reduced Motion:</strong> Respects your operating system&apos;s <code className="font-mono">prefers-reduced-motion</code> setting automatically.
                </span>
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
