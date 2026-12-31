"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { strToU8 } from "fflate";
import { upload } from "@vercel/blob/client";
import {
  ensureCredentialIds,
  inspectWorkflow,
} from "@/lib/inspector/parseWorkflow";
import {
  buildN8nCredentialsArray,
  getCredentialFields,
  parseExportedCredentialsFile,
  type N8nCredentialRecord,
} from "@/lib/inspector/credentials";
import { rewriteWorkflowPaths } from "@/lib/inspector/rewritePaths";
import { packAndEncrypt } from "@/lib/vault/encrypt";
import { sanitizeFileName, sha256Hex } from "@/lib/vault/encoding";
import { generateMacLinuxScript } from "@/lib/generator/macLinuxScript";
import { generateWindowsScript } from "@/lib/generator/windowsScript";
import { formatBytes, triggerDownload } from "@/lib/client/download";
import {
  clearPendingWorkflow,
  loadPendingWorkflow,
} from "@/lib/client/session";
import {
  FlowManifestSchema,
  type FlowManifest,
  type WorkflowInspectionResult,
} from "@/lib/types";

type Step = 1 | 2 | 3 | 4;

export default function PackPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<Step>(1);

  const [sourceFilename, setSourceFilename] = useState<string>("");
  const [workflowJson, setWorkflowJson] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [inspection, setInspection] =
    useState<WorkflowInspectionResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // Step 2: Editable metadata & secrets (kept in memory only)
  const [n8nVersion, setN8nVersion] = useState("latest");
  const [nodeVersion, setNodeVersion] = useState("24.24.0");
  const [credentialFields, setCredentialFields] = useState<
    Record<string, Record<string, string>>
  >({});
  const [credentialRawMode, setCredentialRawMode] = useState<
    Record<string, boolean>
  >({});
  const [credentialRawJson, setCredentialRawJson] = useState<
    Record<string, string>
  >({});
  const [importedCredentials, setImportedCredentials] = useState<
    N8nCredentialRecord[]
  >([]);
  const [credsImportMatchCount, setCredsImportMatchCount] = useState<
    number | null
  >(null);
  const [credsImportError, setCredsImportError] = useState<string | null>(null);
  const [envValues, setEnvValues] = useState<Record<string, string>>({});
  const [communityVersions, setCommunityVersions] = useState<
    Record<string, string>
  >({});
  const [subWorkflowFiles, setSubWorkflowFiles] = useState<
    Record<string, { name: string; content: string }>
  >({});
  const [localFileAttachments, setLocalFileAttachments] = useState<
    Record<string, { name: string; bytes: Uint8Array }>
  >({});

  // Step 3: Password & seal
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [sealing, setSealing] = useState(false);
  const [sealError, setSealError] = useState<string | null>(null);

  // Step 4: Output
  const [sealedBytes, setSealedBytes] = useState<Uint8Array | null>(null);
  const [sealedManifest, setSealedManifest] = useState<FlowManifest | null>(
    null
  );
  const [uploading, setUploading] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const loadWorkflowText = useCallback((filename: string, rawText: string) => {
    setParseError(null);
    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        setParseError("Invalid workflow JSON: expected a top-level object.");
        return;
      }
      const record = parsed as Record<string, unknown>;
      const result = inspectWorkflow(record);

      setSourceFilename(filename);
      setWorkflowJson(record);
      setInspection(result);
      setN8nVersion(result.n8nVersionHint ?? "latest");

      const nextEnv: Record<string, string> = {};
      result.envVars.forEach((key) => {
        nextEnv[key] = "";
      });
      setEnvValues(nextEnv);

      const nextCredFields: Record<string, Record<string, string>> = {};
      const nextRawMode: Record<string, boolean> = {};
      const nextRawJson: Record<string, string> = {};
      result.credentials.forEach((c) => {
        const specs = getCredentialFields(c.type);
        const initial: Record<string, string> = {};
        specs.forEach((s) => {
          initial[s.key] =
            s.defaultValue !== undefined ? String(s.defaultValue) : "";
        });
        nextCredFields[c.id] = initial;
        nextRawMode[c.id] = false;
        nextRawJson[c.id] = "{}";
      });
      setCredentialFields(nextCredFields);
      setCredentialRawMode(nextRawMode);
      setCredentialRawJson(nextRawJson);
      setImportedCredentials([]);
      setCredsImportMatchCount(null);
      setCredsImportError(null);

      const nextPkgs: Record<string, string> = {};
      result.communityNodes.forEach((node) => {
        nextPkgs[node.packageName] = "latest";
      });
      setCommunityVersions(nextPkgs);

      setSubWorkflowFiles({});
      setLocalFileAttachments({});
      setSealedBytes(null);
      setSealedManifest(null);
      setShareUrl(null);
      setUploadError(null);
      setStep(1);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "Failed to inspect workflow JSON."
      );
    }
  }, []);

  useEffect(() => {
    const pending = loadPendingWorkflow();
    if (!pending) return;
    clearPendingWorkflow();
    let active = true;
    queueMicrotask(() => {
      if (active) {
        loadWorkflowText(pending.filename, pending.rawJson);
      }
    });
    return () => {
      active = false;
    };
  }, [loadWorkflowText]);

  const handleUploadFile = async (file: File) => {
    const text = await file.text();
    loadWorkflowText(file.name, text);
  };

  const canSeal = useMemo(() => {
    return (
      Boolean(workflowJson && inspection) &&
      password.length >= 6 &&
      password === confirmPassword &&
      !sealing
    );
  }, [workflowJson, inspection, password, confirmPassword, sealing]);

  const handleSeal = async () => {
    if (!workflowJson || !inspection) return;
    if (password.length < 6) {
      setSealError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setSealError("Passwords do not match.");
      return;
    }

    setSealing(true);
    setSealError(null);

    try {
      const archiveFiles: Record<string, Uint8Array> = {};
      const fileMap: Record<string, string> = {};
      const manifestFiles: FlowManifest["files"] = [];

      // Attach local files and build rewrite map
      for (const localRef of inspection.localFiles) {
        const attachment = localFileAttachments[localRef.originalPath];
        if (!attachment) continue;
        const hash = await sha256Hex(attachment.bytes);
        const prefix = hash.slice(0, 8);
        const bundleFileName = `${prefix}_${sanitizeFileName(attachment.name)}`;
        const bundlePath = `files/${bundleFileName}`;
        archiveFiles[bundlePath] = attachment.bytes;
        fileMap[localRef.originalPath] = bundleFileName;
        manifestFiles.push({
          bundlePath,
          originalPath: localRef.originalPath,
          sha256: hash,
        });
      }

      // Rewrite hardcoded paths and ensure deterministic credential IDs.
      // n8n CLI `import:workflow` requires a JSON array `[workflow]` where
      // every entry has non-null `active`, `nodes`, `connections`, `settings`.
      const normalizeWorkflowForImport = (wf: unknown): unknown => {
        const list = Array.isArray(wf) ? wf : [wf];
        return list.map((item) => {
          if (typeof item !== "object" || item === null) return item;
          const rec = item as Record<string, unknown>;
          return {
            ...rec,
            name:
              typeof rec.name === "string" && rec.name.trim().length > 0
                ? rec.name
                : inspection.workflowName,
            active: typeof rec.active === "boolean" ? rec.active : false,
            nodes: Array.isArray(rec.nodes) ? rec.nodes : [],
            connections:
              typeof rec.connections === "object" && rec.connections !== null
                ? rec.connections
                : {},
            settings:
              typeof rec.settings === "object" && rec.settings !== null
                ? rec.settings
                : {},
          };
        });
      };
      const rewrittenWorkflow = ensureCredentialIds(
        rewriteWorkflowPaths(workflowJson, fileMap)
      );
      archiveFiles["workflows/main.json"] = strToU8(
        JSON.stringify(normalizeWorkflowForImport(rewrittenWorkflow), null, 2)
      );

      // Attach any uploaded sub-workflows
      for (const [subId, subFile] of Object.entries(subWorkflowFiles)) {
        const safeSubName = sanitizeFileName(subId);
        let subContent = subFile.content;
        try {
          const parsedSub = JSON.parse(subFile.content) as unknown;
          subContent = JSON.stringify(
            normalizeWorkflowForImport(parsedSub),
            null,
            2
          );
        } catch {
          // Leave raw content untouched if not parseable JSON
        }
        archiveFiles[`workflows/sub_${safeSubName}.json`] = strToU8(subContent);
      }

      // Build schema-validated n8n credentials.json import array
      if (inspection.credentials.length > 0) {
        const manualInputs: Record<string, Record<string, unknown>> = {};
        for (const cred of inspection.credentials) {
          if (credentialRawMode[cred.id]) {
            const raw = credentialRawJson[cred.id] ?? "";
            let parsed: unknown;
            try {
              parsed = JSON.parse(raw);
            } catch {
              throw new Error(
                `Invalid Raw JSON for credential "${cred.name}" (${cred.type}).`
              );
            }
            if (
              typeof parsed !== "object" ||
              parsed === null ||
              Array.isArray(parsed)
            ) {
              throw new Error(
                `Raw JSON for credential "${cred.name}" must be a JSON object.`
              );
            }
            manualInputs[cred.id] = parsed as Record<string, unknown>;
          } else {
            manualInputs[cred.id] = { ...(credentialFields[cred.id] ?? {}) };
          }
        }
        const credentialsPayload = buildN8nCredentialsArray(
          inspection.credentials,
          manualInputs,
          importedCredentials
        );
        archiveFiles["credentials.json"] = strToU8(
          JSON.stringify(credentialsPayload, null, 2)
        );
      }

      // Package .env inside container only
      const envLines = Object.entries(envValues)
        .filter(([, val]) => val.length > 0)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`);
      if (envLines.length > 0) {
        archiveFiles[".env"] = strToU8(envLines.join("\n") + "\n");
      }

      // Build and validate manifest.json
      const manifestCandidate: FlowManifest = {
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        workflowName: inspection.workflowName,
        n8nVersion: n8nVersion.trim() || "latest",
        nodeVersion: nodeVersion.trim() || "24.24.0",
        communityPackages: { ...communityVersions },
        envKeys: inspection.envVars,
        files: manifestFiles,
        warnings: inspection.warnings,
      };
      const manifest = FlowManifestSchema.parse(manifestCandidate);
      archiveFiles["manifest.json"] = strToU8(
        JSON.stringify(manifest, null, 2)
      );

      // Compress & encrypt completely in the browser
      const encrypted = await packAndEncrypt(archiveFiles, password);
      setSealedBytes(encrypted);
      setSealedManifest(manifest);
      setShareUrl(null);
      setUploadError(null);
      setStep(4);
    } catch (err) {
      setSealError(
        err instanceof Error ? err.message : "Failed to encrypt bundle."
      );
    } finally {
      setSealing(false);
    }
  };

  const handleDownloadFlow = () => {
    if (!sealedBytes || !sealedManifest) return;
    const safeName = sanitizeFileName(sealedManifest.workflowName);
    const copy = new Uint8Array(sealedBytes.byteLength);
    copy.set(sealedBytes);
    triggerDownload(copy, `${safeName}.flow`, "application/octet-stream");
  };

  const handleDownloadMacLinux = () => {
    if (!sealedBytes || !sealedManifest) return;
    const { filename, content } = generateMacLinuxScript({
      workflowName: sealedManifest.workflowName,
      flowBytes: sealedBytes,
      n8nVersion: sealedManifest.n8nVersion,
      nodeVersion: sealedManifest.nodeVersion,
    });
    triggerDownload(content, filename, "application/x-sh");
  };

  const handleDownloadWindows = () => {
    if (!sealedBytes || !sealedManifest) return;
    const { filename, content } = generateWindowsScript({
      workflowName: sealedManifest.workflowName,
      flowBytes: sealedBytes,
      n8nVersion: sealedManifest.n8nVersion,
      nodeVersion: sealedManifest.nodeVersion,
    });
    triggerDownload(content, filename, "application/x-bat");
  };

  const handleUploadShareLink = async () => {
    if (!sealedBytes || !sealedManifest) return;
    setUploading(true);
    setUploadError(null);
    setShareUrl(null);
    try {
      const alphabet =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
      const randomBytes = new Uint8Array(12);
      crypto.getRandomValues(randomBytes);
      let id = "";
      for (let i = 0; i < randomBytes.length; i++) {
        id += alphabet[randomBytes[i] % alphabet.length];
      }

      const buffer = new ArrayBuffer(sealedBytes.byteLength);
      new Uint8Array(buffer).set(sealedBytes);
      const blobPayload = new Blob([buffer], {
        type: "application/octet-stream",
      });

      await upload(`bundles/${id}.flow`, blobPayload, {
        access: "public",
        handleUploadUrl: "/api/blob/upload",
        contentType: "application/octet-stream",
      });

      setShareUrl(`${window.location.origin}/s/${id}`);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : "Share links require BLOB_READ_WRITE_TOKEN to be configured in Vercel."
      );
    } finally {
      setUploading(false);
    }
  };

  const stepLabels: Array<{ num: Step; label: string }> = [
    { num: 1, label: "1. Discovery" },
    { num: 2, label: "2. Secrets & Assets" },
    { num: 3, label: "3. Seal Vault" },
    { num: 4, label: "4. Export" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Pack Studio
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            All analysis, path rewriting, compression, and Argon2id + AES-256-GCM
            encryption run locally in your browser.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
        >
          {workflowJson ? "Load different .json" : "Upload workflow .json"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleUploadFile(file);
          }}
        />
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stepLabels.map((item) => {
          const isCurrent = step === item.num;
          const isUnlocked =
            item.num === 1 ||
            (item.num === 2 && Boolean(inspection)) ||
            (item.num === 3 && Boolean(inspection)) ||
            (item.num === 4 && Boolean(sealedBytes));
          return (
            <button
              key={item.num}
              type="button"
              disabled={!isUnlocked}
              onClick={() => setStep(item.num)}
              className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                isCurrent
                  ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                  : isUnlocked
                    ? "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                    : "cursor-not-allowed border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--ink-muted)]/60"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {parseError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[var(--danger)]">
          {parseError}
        </div>
      )}

      {/* Empty State */}
      {!inspection && (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-10 text-center">
          <p className="text-sm font-medium text-[var(--ink)]">
            No workflow loaded yet.
          </p>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Upload an exported n8n <span className="font-mono-code">.json</span>{" "}
            file to run auto-discovery.
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 rounded-xl bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white hover:opacity-90"
          >
            Select .json File
          </button>
        </div>
      )}

      {/* Step 1: Auto-Discovery & Portability Warnings */}
      {inspection && step === 1 && (
        <div className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
            <div>
              <h2 className="text-lg font-semibold text-[var(--ink)]">
                {inspection.workflowName}
              </h2>
              <p className="font-mono-code text-xs text-[var(--ink-muted)]">
                {sourceFilename} · n8n hint:{" "}
                {inspection.n8nVersionHint ?? "not detected (default latest)"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="rounded-xl bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Configure Secrets &amp; Assets →
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-5">
            {[
              { label: "Credentials", count: inspection.credentials.length },
              { label: "$env Vars", count: inspection.envVars.length },
              {
                label: "Community Nodes",
                count: inspection.communityNodes.length,
              },
              {
                label: "Sub-workflows",
                count: inspection.subWorkflowIds.length,
              },
              { label: "Local Files", count: inspection.localFiles.length },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3"
              >
                <p className="text-xl font-semibold text-[var(--ink)]">
                  {stat.count}
                </p>
                <p className="text-xs text-[var(--ink-muted)]">{stat.label}</p>
              </div>
            ))}
          </div>

          {/* Warnings */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Portability Warnings ({inspection.warnings.length})
            </h3>
            {inspection.warnings.length === 0 ? (
              <p className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink-muted)]">
                No portability hazards detected.
              </p>
            ) : (
              inspection.warnings.map((w, idx) => (
                <div
                  key={`${w.code}-${idx}`}
                  className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono-code rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--warn)]">
                      {w.code}
                    </span>
                    <span className="font-medium text-[var(--ink)]">
                      {w.nodeName}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--ink-muted)]">
                    {w.message}
                  </p>
                </div>
              ))
            )}
          </div>

          {/* Discovered details */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Credentials
              </h3>
              {inspection.credentials.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--ink-muted)]">None</p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {inspection.credentials.map((c) => (
                    <li
                      key={`${c.type}-${c.id}`}
                      className="flex justify-between gap-2"
                    >
                      <span className="font-medium text-[var(--ink)]">
                        {c.name}
                      </span>
                      <span className="font-mono-code text-[var(--ink-muted)]">
                        {c.type}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                $env References &amp; Nodes
              </h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {inspection.envVars.length === 0 &&
                  inspection.communityNodes.length === 0 && (
                    <p className="text-xs text-[var(--ink-muted)]">None</p>
                  )}
                {inspection.envVars.map((env) => (
                  <span
                    key={env}
                    className="font-mono-code rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px]"
                  >
                    $env.{env}
                  </span>
                ))}
                {inspection.communityNodes.map((n) => (
                  <span
                    key={n.nodeType}
                    className="font-mono-code rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] text-[var(--accent)]"
                  >
                    {n.packageName}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Credentials, Env Vars, Sub-workflows & Local Files */}
      {inspection && step === 2 && (
        <div className="space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Target n8n version
              </span>
              <input
                type="text"
                value={n8nVersion}
                placeholder="latest"
                onChange={(e) => setN8nVersion(e.target.value)}
                className="font-mono-code w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
              <span className="block text-[11px] text-[var(--ink-muted)]">
                Use &quot;latest&quot; unless your workflow requires a specific
                older n8n version.
              </span>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Target Node.js runtime version
              </span>
              <input
                type="text"
                value={nodeVersion}
                onChange={(e) => setNodeVersion(e.target.value)}
                className="font-mono-code w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          {inspection.credentials.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--ink)]">
                  Credentials (encrypted in browser only)
                </h3>
                {credsImportMatchCount !== null && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                    Matched {credsImportMatchCount}/
                    {inspection.credentials.length} credentials
                  </span>
                )}
              </div>

              <label
                onDragOver={(e) => e.preventDefault()}
                onDrop={async (e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files[0];
                  if (!f) return;
                  setCredsImportError(null);
                  try {
                    const text = await f.text();
                    const parsed = parseExportedCredentialsFile(
                      JSON.parse(text)
                    );
                    setImportedCredentials(parsed);
                    let matched = 0;
                    const nextFields = { ...credentialFields };
                    const nextRaw = { ...credentialRawJson };
                    for (const cred of inspection.credentials) {
                      const hit =
                        parsed.find((p) => p.id === cred.id) ??
                        parsed.find(
                          (p) => p.type === cred.type && p.name === cred.name
                        );
                      if (hit) {
                        matched++;
                        nextRaw[cred.id] = JSON.stringify(hit.data, null, 2);
                        const fieldMap: Record<string, string> = {};
                        for (const spec of getCredentialFields(cred.type)) {
                          const val = hit.data[spec.key];
                          fieldMap[spec.key] =
                            typeof val === "string"
                              ? val
                              : val !== undefined
                                ? String(val)
                                : "";
                        }
                        nextFields[cred.id] = fieldMap;
                      }
                    }
                    setCredentialFields(nextFields);
                    setCredentialRawJson(nextRaw);
                    setCredsImportMatchCount(matched);
                  } catch (err) {
                    setCredsImportError(
                      err instanceof Error
                        ? err.message
                        : "Failed to parse credentials.json."
                    );
                  }
                }}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-xs hover:border-[var(--accent)]"
              >
                <span className="text-[var(--ink-muted)]">
                  <strong className="text-[var(--ink)]">
                    Drop n8n credentials.json (auto-fill)
                  </strong>{" "}
                  — from{" "}
                  <code className="font-mono-code">
                    n8n export:credentials --decrypted
                  </code>
                </span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="text-xs"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setCredsImportError(null);
                    try {
                      const text = await f.text();
                      const parsed = parseExportedCredentialsFile(
                        JSON.parse(text)
                      );
                      setImportedCredentials(parsed);
                      let matched = 0;
                      const nextFields = { ...credentialFields };
                      const nextRaw = { ...credentialRawJson };
                      for (const cred of inspection.credentials) {
                        const hit =
                          parsed.find((p) => p.id === cred.id) ??
                          parsed.find(
                            (p) => p.type === cred.type && p.name === cred.name
                          );
                        if (hit) {
                          matched++;
                          nextRaw[cred.id] = JSON.stringify(hit.data, null, 2);
                          const fieldMap: Record<string, string> = {};
                          for (const spec of getCredentialFields(cred.type)) {
                            const val = hit.data[spec.key];
                            fieldMap[spec.key] =
                              typeof val === "string"
                                ? val
                                : val !== undefined
                                  ? String(val)
                                  : "";
                          }
                          nextFields[cred.id] = fieldMap;
                        }
                      }
                      setCredentialFields(nextFields);
                      setCredentialRawJson(nextRaw);
                      setCredsImportMatchCount(matched);
                    } catch (err) {
                      setCredsImportError(
                        err instanceof Error
                          ? err.message
                          : "Failed to parse credentials.json."
                      );
                    }
                  }}
                />
              </label>

              {credsImportError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[var(--danger)]">
                  {credsImportError}
                </p>
              )}

              {inspection.credentials.map((cred) => {
                const specs = getCredentialFields(cred.type);
                const isRaw = Boolean(credentialRawMode[cred.id]);
                const values = credentialFields[cred.id] ?? {};
                return (
                  <div
                    key={`${cred.type}::${cred.id}`}
                    className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs">
                        <strong className="text-[var(--ink)]">
                          {cred.name}
                        </strong>{" "}
                        <span className="font-mono-code text-[var(--ink-muted)]">
                          ({cred.type} · id: {cred.id})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCredentialRawMode((prev) => ({
                            ...prev,
                            [cred.id]: !prev[cred.id],
                          }))
                        }
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                      >
                        {isRaw ? "Form Fields" : "Raw JSON"}
                      </button>
                    </div>

                    {isRaw ? (
                      <textarea
                        rows={4}
                        value={credentialRawJson[cred.id] ?? "{}"}
                        onChange={(e) =>
                          setCredentialRawJson((prev) => ({
                            ...prev,
                            [cred.id]: e.target.value,
                          }))
                        }
                        placeholder='{"apiKey": "sk-..."}'
                        className="font-mono-code w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                      />
                    ) : (
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {specs.map((spec) => {
                          const inputType =
                            spec.type ?? (spec.secret ? "password" : "text");
                          const rawVal =
                            values[spec.key] ??
                            (spec.defaultValue !== undefined
                              ? String(spec.defaultValue)
                              : "");

                          if (inputType === "boolean") {
                            const checked =
                              rawVal.trim().toLowerCase() === "true" ||
                              rawVal.trim() === "1";
                            return (
                              <label
                                key={spec.key}
                                className="flex items-center gap-2 self-end rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setCredentialFields((prev) => ({
                                      ...prev,
                                      [cred.id]: {
                                        ...(prev[cred.id] ?? {}),
                                        [spec.key]: e.target.checked
                                          ? "true"
                                          : "false",
                                      },
                                    }))
                                  }
                                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                                />
                                <span className="font-medium text-[var(--ink)]">
                                  {spec.label}{" "}
                                  <code className="font-mono-code text-[10px] text-[var(--ink-muted)]">
                                    ({spec.key})
                                  </code>
                                </span>
                              </label>
                            );
                          }

                          return (
                            <label key={spec.key} className="block space-y-1">
                              <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                                {spec.label}{" "}
                                <code className="font-mono-code text-[10px]">
                                  ({spec.key})
                                </code>
                              </span>
                              <input
                                type={inputType}
                                value={rawVal}
                                onChange={(e) =>
                                  setCredentialFields((prev) => ({
                                    ...prev,
                                    [cred.id]: {
                                      ...(prev[cred.id] ?? {}),
                                      [spec.key]: e.target.value,
                                    },
                                  }))
                                }
                                placeholder={spec.placeholder ?? ""}
                                className="font-mono-code w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {inspection.envVars.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Environment Variables ($env)
              </h3>
              {inspection.envVars.map((envKey) => (
                <label key={envKey} className="block space-y-1">
                  <span className="font-mono-code text-xs text-[var(--ink)]">
                    {envKey}
                  </span>
                  <input
                    type="password"
                    value={envValues[envKey] ?? ""}
                    onChange={(e) =>
                      setEnvValues((prev) => ({
                        ...prev,
                        [envKey]: e.target.value,
                      }))
                    }
                    placeholder={`Value for ${envKey}`}
                    className="font-mono-code w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </label>
              ))}
            </div>
          )}

          {inspection.communityNodes.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Community npm Packages
              </h3>
              {inspection.communityNodes.map((node) => (
                <label key={node.packageName} className="block space-y-1">
                  <span className="font-mono-code text-xs text-[var(--ink)]">
                    {node.packageName}
                  </span>
                  <input
                    type="text"
                    value={communityVersions[node.packageName] ?? "latest"}
                    onChange={(e) =>
                      setCommunityVersions((prev) => ({
                        ...prev,
                        [node.packageName]: e.target.value,
                      }))
                    }
                    className="font-mono-code w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                  />
                </label>
              ))}
            </div>
          )}

          {inspection.subWorkflowIds.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Sub-workflows (optional .json attachments)
              </h3>
              {inspection.subWorkflowIds.map((subId) => (
                <div
                  key={subId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
                >
                  <div>
                    <p className="font-mono-code text-xs font-medium text-[var(--ink)]">
                      {subId}
                    </p>
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      {subWorkflowFiles[subId]
                        ? `Attached: ${subWorkflowFiles[subId].name}`
                        : "Not attached"}
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".json"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const content = await f.text();
                      setSubWorkflowFiles((prev) => ({
                        ...prev,
                        [subId]: { name: f.name, content },
                      }));
                    }}
                    className="text-xs"
                  />
                </div>
              ))}
            </div>
          )}

          {inspection.localFiles.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Hardcoded Local Files (rewritten to{" "}
                <span className="font-mono-code text-xs">
                  {"={{$env.FLOW_FILES_DIR}}/..."}
                </span>
                )
              </h3>
              {inspection.localFiles.map((lf) => (
                <div
                  key={`${lf.nodeId}-${lf.paramPath}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono-code text-xs font-medium text-[var(--ink)]">
                      {lf.originalPath}
                    </p>
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      Node: {lf.nodeName} ·{" "}
                      {localFileAttachments[lf.originalPath]
                        ? `Attached: ${localFileAttachments[lf.originalPath].name}`
                        : "Attach file to bundle & rewrite path"}
                    </p>
                  </div>
                  <input
                    type="file"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const buf = new Uint8Array(await f.arrayBuffer());
                      setLocalFileAttachments((prev) => ({
                        ...prev,
                        [lf.originalPath]: { name: f.name, bytes: buf },
                      }));
                    }}
                    className="text-xs"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
            >
              ← Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="rounded-xl bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Continue to Seal Vault →
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Password & Client-Side Seal */}
      {inspection && step === 3 && (
        <div className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div>
            <h2 className="text-lg font-semibold text-[var(--ink)]">
              Seal Encrypted .flow Container
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Key derivation uses Argon2id (64 MiB memory, 3 iterations,
              parallelism 4) in WASM, then AES-256-GCM with the 64-byte header
              bound as Additional Authenticated Data.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Vault Password (min 6 characters)
              </span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Choose a strong passphrase"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Confirm Password
              </span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter passphrase"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          {sealError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-[var(--danger)]">
              {sealError}
            </p>
          )}

          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
            >
              ← Back
            </button>
            <button
              type="button"
              disabled={!canSeal}
              onClick={() => void handleSeal()}
              className="rounded-xl bg-[var(--accent)] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sealing ? "Encrypting in Browser..." : "Compress & Seal .flow"}
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Export */}
      {sealedBytes && sealedManifest && step === 4 && (
        <div className="space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                Sealed Successfully (Client-Side)
              </p>
              <h2 className="mt-1 text-lg font-semibold text-[var(--ink)]">
                {sealedManifest.workflowName}
              </h2>
              <p className="font-mono-code text-xs text-[var(--ink-muted)]">
                Container size: {formatBytes(sealedBytes.byteLength)} · n8n{" "}
                {sealedManifest.n8nVersion} · Node {sealedManifest.nodeVersion}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={handleDownloadMacLinux}
              className="rounded-xl bg-[var(--ink)] px-4 py-3 text-left text-white transition-opacity hover:opacity-90"
            >
              <span className="block text-sm font-semibold">
                Download .command
              </span>
              <span className="mt-0.5 block text-xs text-white/75">
                macOS / Linux one-click installer
              </span>
            </button>
            <button
              type="button"
              onClick={handleDownloadWindows}
              className="rounded-xl bg-[var(--ink)] px-4 py-3 text-left text-white transition-opacity hover:opacity-90"
            >
              <span className="block text-sm font-semibold">Download .bat</span>
              <span className="mt-0.5 block text-xs text-white/75">
                Windows one-click installer
              </span>
            </button>
            <button
              type="button"
              onClick={handleDownloadFlow}
              className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-left text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)]"
            >
              <span className="block text-sm font-semibold">
                Download .flow
              </span>
              <span className="mt-0.5 block text-xs text-[var(--ink-muted)]">
                Raw encrypted binary container
              </span>
            </button>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--ink)]">
                  Encrypted Share Link (Vercel Blob)
                </h3>
                <p className="text-xs text-[var(--ink-muted)]">
                  Uploads only the opaque encrypted{" "}
                  <span className="font-mono-code">.flow</span> bytes directly
                  from your browser to Vercel Blob.
                </p>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleUploadShareLink()}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:opacity-50"
              >
                {uploading ? "Uploading..." : "Create Share Link"}
              </button>
            </div>

            {shareUrl && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 p-2.5">
                <a
                  href={shareUrl}
                  className="font-mono-code min-w-0 flex-1 truncate text-xs text-[var(--accent)] underline"
                >
                  {shareUrl}
                </a>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(shareUrl)}
                  className="rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white"
                >
                  Copy
                </button>
              </div>
            )}

            {uploadError && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[var(--warn)]">
                {uploadError}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
