"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FlowSigil } from "./FlowSigil";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/pack", label: "Pack" },
  { href: "/unpack", label: "Unpack" },
];

export function FlowNav() {
  const pathname = usePathname();
  const sigilClicksRef = useRef(0);
  const [classifiedOpen, setClassifiedOpen] = useState(false);

  const handleSigilClick = () => {
    sigilClicksRef.current += 1;
    if (sigilClicksRef.current >= 3) {
      sigilClicksRef.current = 0;
      setClassifiedOpen((prev) => !prev);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg-secondary)]/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-5">
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={handleSigilClick}
            aria-label="FLOW-X Sigil"
            title="FLOW-X Sigil"
            className="flow-sigil-btn inline-flex shrink-0 items-center justify-center rounded-md p-0.5"
          >
            <FlowSigil size={36} />
          </button>

          <Link
            href="/"
            className="flex shrink-0 items-center gap-3 whitespace-nowrap text-base font-bold tracking-tight text-[var(--ink)] sm:text-lg"
          >
            <span className="font-bold tracking-[0.1em] text-[var(--ink)]">
              FLOW<span className="text-[var(--accent)]">-X</span>
            </span>
            <span className="hidden rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[#a3b5ab] sm:inline">
              Zero-Knowledge
            </span>
          </Link>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-1.5 sm:gap-2"
        >
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-medium transition-all duration-150 sm:px-4 sm:text-sm ${
                  active
                    ? "border-[var(--accent-secondary)]/60 bg-[var(--accent)] font-semibold text-[#05120c] shadow-[0_0_16px_-3px_rgba(39,217,154,0.6)]"
                    : "border-transparent text-[var(--ink-muted)] hover:border-[var(--accent)]/35 hover:bg-[var(--surface-elevated)] hover:text-[var(--accent-secondary)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Optional discoverable classified message triggered by 3x sigil click */}
      {classifiedOpen && (
        <div className="border-t border-[var(--accent)]/30 bg-[#081711]/95">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-1.5 font-mono-code text-[11px] text-[var(--accent-secondary)]">
            <span className="truncate">
              [CLASSIFIED // LAST LIGHT NETWORK] Zero-knowledge local substrate
              verified. No plaintext ever leaves this terminal.
            </span>
            <button
              type="button"
              onClick={() => setClassifiedOpen(false)}
              className="shrink-0 rounded border border-[var(--accent)]/35 px-2 py-0.5 text-[10px] uppercase tracking-wider hover:bg-[var(--accent)]/15"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
