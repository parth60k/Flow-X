"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { savePendingWorkflow } from "@/lib/client/session";
import { EmeraldSwordSvg } from "@/components/EmeraldSwordSvg";

const CONVERGE_NODES = [
  { tx: "-120px", ty: "-54px", delay: "0ms" },
  { tx: "126px", ty: "-48px", delay: "90ms" },
  { tx: "-114px", ty: "52px", delay: "160ms" },
  { tx: "118px", ty: "56px", delay: "60ms" },
  { tx: "0px", ty: "-72px", delay: "120ms" },
  { tx: "0px", ty: "72px", delay: "190ms" },
];

export default function HomePage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const navTimerRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedFile, setConfirmedFile] = useState<string | null>(null);
  const [rippleKey, setRippleKey] = useState(0);

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      setConfirmedFile(null);
      if (!file.name.toLowerCase().endsWith(".json")) {
        setError("Please drop an exported n8n workflow .json file.");
        return;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as unknown;
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          setError("Invalid workflow JSON: expected a top-level object.");
          return;
        }
        savePendingWorkflow(file.name, text);
        setConfirmedFile(file.name);
        setRippleKey((k) => k + 1);
        navTimerRef.current = window.setTimeout(() => {
          router.push("/pack");
        }, 320);
      } catch {
        setError("Could not parse JSON file. Ensure it is valid n8n JSON.");
      }
    },
    [router]
  );

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) {
        void handleFile(file);
      }
    },
    [handleFile]
  );

  return (
    <div className="space-y-10 pt-6">
      <section className="space-y-4">
        <p className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink-muted)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] shadow-[0_0_8px_rgba(39,217,154,0.8)]" />
          Argon2id + AES-256-GCM · 100% Client-Side
        </p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-[var(--ink)] sm:text-5xl">
          Package any n8n workflow into one encrypted file.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-[var(--ink-muted)]">
          Flow inspects exported n8n{" "}
          <code className="font-mono-code rounded border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-sm text-[var(--accent-secondary)]">
            .json
          </code>{" "}
          files right in your browser, rewrites hardcoded local file paths for
          macOS/Linux/Windows portability, seals secrets and assets inside a
          binary{" "}
          <code className="font-mono-code rounded border border-[var(--border)] bg-[var(--surface-elevated)] px-1.5 py-0.5 text-sm text-[var(--accent-secondary)]">
            .flow
          </code>{" "}
          container, and builds a one-click OS installer. Zero plaintext ever
          leaves your browser.
        </p>
      </section>

      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`relative overflow-hidden rounded-2xl border-2 border-dashed p-10 text-center transition-all duration-200 ${
          dragging || confirmedFile
            ? "border-[var(--accent)] bg-[var(--accent)]/12 shadow-[0_0_32px_rgba(39,217,154,0.22)]"
            : "border-[var(--border)] bg-[var(--surface)]/92 hover:border-[var(--accent)]/55 hover:bg-[var(--surface-elevated)]/80 hover:shadow-[0_0_24px_rgba(39,217,154,0.14)]"
        }`}
      >
        {/* Converging emerald particles when dragging a file over dropzone */}
        {dragging && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            {CONVERGE_NODES.map((n, i) => (
              <span
                key={i}
                className="flow-drop-converge"
                style={
                  {
                    "--tx": n.tx,
                    "--ty": n.ty,
                    animationDelay: n.delay,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        )}

        {/* Circular emerald energy ripple on confirmed valid JSON upload */}
        {rippleKey > 0 && (
          <span
            key={rippleKey}
            aria-hidden="true"
            className="flow-drop-ripple pointer-events-none"
          />
        )}

        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <div className="relative z-10 mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] text-[var(--accent)]">
          {confirmedFile ? (
            <EmeraldSwordSvg size={30} className="flow-confirm-slash" />
          ) : (
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          )}
        </div>
        <p className="relative z-10 text-base font-medium text-[var(--ink)]">
          Drop an n8n workflow{" "}
          <span className="font-mono-code text-[var(--accent-secondary)]">
            .json
          </span>{" "}
          file to start packing
        </p>
        <p className="relative z-10 mt-1 text-sm text-[var(--ink-muted)]">
          Or click to browse. Parsed locally via Web APIs — nothing is uploaded.
        </p>
        {confirmedFile && !error && (
          <p
            role="status"
            className="relative z-10 mt-4 rounded-lg border border-[var(--accent)]/50 bg-[#0b2319] px-3 py-2 text-sm font-medium text-[var(--accent-secondary)]"
          >
            Verified {confirmedFile} — opening Pack Studio…
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="relative z-10 mt-4 rounded-lg border border-[var(--danger)]/45 bg-[#200e10] px-3 py-2 text-sm text-[var(--danger)]"
          >
            {error}
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/pack"
          className="flow-btn-primary inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold"
        >
          Open Pack Studio
        </Link>
        <Link
          href="/unpack"
          className="flow-btn-secondary inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-sm font-medium"
        >
          Verify &amp; Unpack a .flow File
        </Link>
      </div>

      <section className="grid gap-4 pt-2 sm:grid-cols-3">
        {[
          {
            title: "Auto-Discovery",
            body: "Detects credentials, $env variables, community npm nodes, sub-workflow IDs, hardcoded file paths, and portability hazards.",
          },
          {
            title: "Authenticated Vault",
            body: "Packs assets with fflate and seals the archive with Argon2id (64 MiB) + AES-256-GCM binding the 64-byte header as AAD.",
          },
          {
            title: "Portable Installers",
            body: "Exports a single .command (macOS/Linux) or .bat (Windows) bootstrapper with the encrypted payload embedded as Base64.",
          },
        ].map((card) => (
          <div key={card.title} className="flow-card rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              {card.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              {card.body}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
