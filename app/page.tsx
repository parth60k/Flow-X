"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { savePendingWorkflow } from "@/lib/client/session";

export default function HomePage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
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
        router.push("/pack");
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
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
          Argon2id + AES-256-GCM · 100% Client-Side
        </p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-[var(--ink)] sm:text-5xl">
          Package any n8n workflow into one encrypted file.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-[var(--ink-muted)]">
          Flow inspects exported n8n{" "}
          <code className="font-mono-code rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-sm text-[var(--ink)]">
            .json
          </code>{" "}
          files right in your browser, rewrites hardcoded local file paths for
          macOS/Linux/Windows portability, seals secrets and assets inside a
          binary{" "}
          <code className="font-mono-code rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-sm text-[var(--ink)]">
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
        className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
          dragging
            ? "border-[var(--accent)] bg-[var(--accent)]/5"
            : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--ink-muted)]"
        }`}
      >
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
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--surface-muted)] text-[var(--ink)]">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
        </div>
        <p className="text-base font-medium text-[var(--ink)]">
          Drop an n8n workflow <span className="font-mono-code">.json</span>{" "}
          file to start packing
        </p>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Or click to browse. Parsed locally via Web APIs — nothing is uploaded.
        </p>
        {error && (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/pack"
          className="inline-flex items-center justify-center rounded-xl bg-[var(--ink)] px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          Open Pack Studio
        </Link>
        <Link
          href="/unpack"
          className="inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)]"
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
          <div
            key={card.title}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
          >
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
