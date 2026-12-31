"use client";

import { useRef, useState } from "react";
import { strFromU8 } from "fflate";
import { decryptAndUnpack } from "@/lib/vault/decrypt";
import { FlowAuthError, FlowFormatError } from "@/lib/vault/format";
import { formatBytes, triggerDownload } from "@/lib/client/download";
import { FlowManifestSchema, type FlowManifest } from "@/lib/types";

interface DecryptedView {
  manifest: FlowManifest | null;
  files: Record<string, Uint8Array>;
  envText: string | null;
  credentialsText: string | null;
  workflowEntries: Array<{ path: string; text: string }>;
}

export default function UnpackPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [decrypting, setDecrypting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DecryptedView | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleDecrypt = async () => {
    if (!file) {
      setError("Please select a .flow file first.");
      return;
    }
    if (!password) {
      setError("Please enter the vault password.");
      return;
    }

    setDecrypting(true);
    setError(null);
    setResult(null);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const files = await decryptAndUnpack(bytes, password);

      let manifest: FlowManifest | null = null;
      if (files["manifest.json"]) {
        const parsed = JSON.parse(strFromU8(files["manifest.json"])) as unknown;
        const checked = FlowManifestSchema.safeParse(parsed);
        if (checked.success) {
          manifest = checked.data;
        }
      }

      const envText = files[".env"] ? strFromU8(files[".env"]) : null;
      const credentialsText = files["credentials.json"]
        ? strFromU8(files["credentials.json"])
        : null;

      const workflowEntries = Object.entries(files)
        .filter(([p]) => p.startsWith("workflows/") && p.endsWith(".json"))
        .map(([path, data]) => ({ path, text: strFromU8(data) }));

      setResult({
        manifest,
        files,
        envText,
        credentialsText,
        workflowEntries,
      });
    } catch (err) {
      if (err instanceof FlowAuthError || err instanceof FlowFormatError) {
        setError(err.message);
      } else {
        setError("Incorrect password or corrupted .flow file");
      }
    } finally {
      setDecrypting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
          Unpack &amp; Verify
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Decrypt a <span className="font-mono-code">.flow</span> container
          entirely in memory. Wrong passwords or tampered bytes are rejected
          deterministically via AES-256-GCM authentication.
        </p>
      </div>

      <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className="cursor-pointer rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center hover:border-[var(--ink-muted)]"
        >
          <input
            ref={inputRef}
            type="file"
            accept=".flow,application/octet-stream"
            className="hidden"
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              setFile(selected);
              setResult(null);
              setError(null);
            }}
          />
          {file ? (
            <p className="font-mono-code text-sm font-medium text-[var(--ink)]">
              {file.name} ({formatBytes(file.size)})
            </p>
          ) : (
            <p className="text-sm text-[var(--ink-muted)]">
              Click to select a <span className="font-mono-code">.flow</span>{" "}
              encrypted file
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[220px] flex-1 space-y-1">
            <span className="text-xs font-medium text-[var(--ink-muted)]">
              Vault Password
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleDecrypt();
              }}
              placeholder="Enter passphrase to decrypt"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
          </label>
          <button
            type="button"
            disabled={decrypting || !file || !password}
            onClick={() => void handleDecrypt()}
            className="rounded-xl bg-[var(--ink)] px-5 py-2 text-sm font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {decrypting ? "Decrypting..." : "Decrypt & Verify"}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-[var(--danger)]"
          >
            {error}
          </div>
        )}
      </div>

      {result && (
        <div className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                Authenticated &amp; Verified
              </p>
              <h2 className="mt-1 text-lg font-semibold text-[var(--ink)]">
                {result.manifest?.workflowName ?? "Verified Flow Bundle"}
              </h2>
              {result.manifest && (
                <p className="font-mono-code text-xs text-[var(--ink-muted)]">
                  Created {new Date(result.manifest.createdAt).toLocaleString()}{" "}
                  · n8n {result.manifest.n8nVersion} · Node{" "}
                  {result.manifest.nodeVersion}
                </p>
              )}
            </div>
          </div>

          {result.manifest && result.manifest.warnings.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Portability Warnings
              </h3>
              {result.manifest.warnings.map((w, idx) => (
                <div
                  key={`${w.code}-${idx}`}
                  className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-mono-code font-semibold text-[var(--warn)]">
                    [{w.code}]
                  </span>{" "}
                  <strong className="text-[var(--ink)]">{w.nodeName}</strong>:{" "}
                  <span className="text-[var(--ink-muted)]">{w.message}</span>
                </div>
              ))}
            </div>
          )}

          {result.workflowEntries.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Workflows ({result.workflowEntries.length})
              </h3>
              {result.workflowEntries.map((entry) => (
                <div
                  key={entry.path}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
                >
                  <span className="font-mono-code text-xs text-[var(--ink)]">
                    {entry.path}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopy(entry.path, entry.text)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                    >
                      {copiedKey === entry.path ? "Copied" : "Copy JSON"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(
                          entry.text,
                          entry.path.split("/").pop() ?? "workflow.json",
                          "application/json"
                        )
                      }
                      className="rounded-lg bg-[var(--ink)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                    >
                      Download JSON
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {result.credentialsText && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Decrypted Credentials
                </h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy("creds", result.credentialsText ?? "")
                    }
                    className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                  >
                    {copiedKey === "creds" ? "Copied" : "Copy credentials.json"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(
                        result.credentialsText ?? "[]",
                        "credentials.json",
                        "application/json"
                      )
                    }
                    className="rounded-lg bg-[var(--ink)] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                  >
                    Download credentials.json
                  </button>
                </div>
              </div>
              <pre className="font-mono-code max-h-48 overflow-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs text-[var(--ink)]">
                {result.credentialsText}
              </pre>
            </div>
          )}

          {result.envText && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Environment Variables (.env)
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopy("env", result.envText ?? "")}
                  className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                >
                  {copiedKey === "env" ? "Copied" : "Copy .env"}
                </button>
              </div>
              <pre className="font-mono-code max-h-40 overflow-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs text-[var(--ink)]">
                {result.envText}
              </pre>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Archive Contents ({Object.keys(result.files).length} entries)
            </h3>
            <ul className="space-y-1">
              {Object.entries(result.files).map(([path, bytes]) => (
                <li
                  key={path}
                  className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs"
                >
                  <span className="font-mono-code text-[var(--ink)]">
                    {path}
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    {formatBytes(bytes.byteLength)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
