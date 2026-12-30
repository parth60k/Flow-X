"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { generateMacLinuxScript } from "@/lib/generator/macLinuxScript";
import { generateWindowsScript } from "@/lib/generator/windowsScript";
import { sanitizeFileName } from "@/lib/vault/encoding";
import { formatBytes, triggerDownload } from "@/lib/client/download";

interface BlobMeta {
  url: string;
  size: number;
  uploadedAt: string;
}

export default function SharePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);

  const [meta, setMeta] = useState<BlobMeta | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [loadingTarget, setLoadingTarget] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/blob/${encodeURIComponent(id)}`)
      .then(async (res) => {
        const body = (await res.json()) as Partial<BlobMeta> & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(
            body.error ?? `Failed to load bundle metadata (HTTP ${res.status}).`
          );
        }
        if (!body.url || typeof body.size !== "number" || !body.uploadedAt) {
          throw new Error("Invalid bundle metadata returned by server.");
        }
        if (active) {
          setMeta({
            url: body.url,
            size: body.size,
            uploadedAt: body.uploadedAt,
          });
        }
      })
      .catch((err) => {
        if (active) {
          setMetaError(
            err instanceof Error
              ? err.message
              : "Could not resolve encrypted bundle."
          );
        }
      })
      .finally(() => {
        if (active) setMetaLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const fetchEncryptedBytes = async (): Promise<Uint8Array> => {
    if (!meta?.url) {
      throw new Error("Encrypted bundle is not available.");
    }
    const response = await fetch(meta.url);
    if (!response.ok) {
      throw new Error(
        `Failed to fetch encrypted container (HTTP ${response.status}).`
      );
    }
    return new Uint8Array(await response.arrayBuffer());
  };

  const handleDownload = async (target: "mac" | "win" | "raw") => {
    setLoadingTarget(target);
    setDownloadError(null);
    const safeName = sanitizeFileName(`flow-${id}`);
    try {
      const flowBytes = await fetchEncryptedBytes();
      if (target === "raw") {
        const copy = new Uint8Array(flowBytes.byteLength);
        copy.set(flowBytes);
        triggerDownload(copy, `${safeName}.flow`, "application/octet-stream");
      } else if (target === "mac") {
        const { filename, content } = generateMacLinuxScript({
          workflowName: safeName,
          flowBytes,
        });
        triggerDownload(content, filename, "application/x-sh");
      } else {
        const { filename, content } = generateWindowsScript({
          workflowName: safeName,
          flowBytes,
        });
        triggerDownload(content, filename, "application/x-bat");
      }
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : "Could not download encrypted bundle."
      );
    } finally {
      setLoadingTarget(null);
    }
  };

  return (
    <div className="space-y-6 pt-4">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
          <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
          Zero-Knowledge Encrypted Share
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--ink)]">
          Encrypted Flow Bundle
        </h1>
        <p className="font-mono-code mt-1 text-xs text-[var(--ink-muted)]">
          Bundle ID: {id}
          {meta ? ` · ${formatBytes(meta.size)}` : ""}
          {meta ? ` · Uploaded ${new Date(meta.uploadedAt).toLocaleString()}` : ""}
        </p>
        <p className="mt-3 text-sm text-[var(--ink-muted)]">
          Only opaque ciphertext metadata is visible here. Downloading wraps the
          encrypted <span className="font-mono-code">.flow</span> payload into
          a one-click OS installer directly in your browser.
        </p>

        {metaLoading && (
          <p className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-xs text-[var(--ink-muted)]">
            Resolving encrypted bundle metadata...
          </p>
        )}

        {metaError && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-[var(--warn)]">
            {metaError}
          </div>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            disabled={!meta || loadingTarget !== null}
            onClick={() => void handleDownload("mac")}
            className="rounded-xl bg-[var(--ink)] px-4 py-3 text-left text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="block text-sm font-semibold">
              {loadingTarget === "mac" ? "Preparing..." : "Download .command"}
            </span>
            <span className="mt-0.5 block text-xs text-white/75">
              macOS / Linux installer
            </span>
          </button>

          <button
            type="button"
            disabled={!meta || loadingTarget !== null}
            onClick={() => void handleDownload("win")}
            className="rounded-xl bg-[var(--ink)] px-4 py-3 text-left text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="block text-sm font-semibold">
              {loadingTarget === "win" ? "Preparing..." : "Download .bat"}
            </span>
            <span className="mt-0.5 block text-xs text-white/75">
              Windows installer
            </span>
          </button>

          <button
            type="button"
            disabled={!meta || loadingTarget !== null}
            onClick={() => void handleDownload("raw")}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-left text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span className="block text-sm font-semibold">
              {loadingTarget === "raw" ? "Downloading..." : "Download .flow"}
            </span>
            <span className="mt-0.5 block text-xs text-[var(--ink-muted)]">
              Raw encrypted container
            </span>
          </button>
        </div>

        {downloadError && (
          <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[var(--danger)]">
            {downloadError}
          </p>
        )}

        <div className="mt-6 border-t border-[var(--border)] pt-4 text-xs text-[var(--ink-muted)]">
          Already have the <span className="font-mono-code">.flow</span> file?{" "}
          <Link href="/unpack" className="text-[var(--accent)] underline">
            Verify &amp; unpack it in your browser →
          </Link>
        </div>
      </div>
    </div>
  );
}
