import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { strToU8 } from "fflate";
import { generateMacLinuxScript } from "@/lib/generator/macLinuxScript";
import { generateWindowsScript } from "@/lib/generator/windowsScript";
import { inspectWorkflow } from "@/lib/inspector/parseWorkflow";
import { rewriteWorkflowPaths } from "@/lib/inspector/rewritePaths";
import { packAndEncrypt } from "@/lib/vault/encrypt";
import { base64ToUint8, sha256Hex } from "@/lib/vault/encoding";

function findBash(): string | null {
  const candidates = [
    "bash",
    "C:\\Program Files\\Git\\bin\\bash.exe",
    "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
  ];
  for (const bin of candidates) {
    const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (probe.status === 0 && probe.stdout.includes("GNU bash")) {
      return bin;
    }
  }
  return null;
}

function extractMacLinuxPayload(content: string): Uint8Array {
  const marker = "__FLOW_PAYLOAD_EOF__' > \"${FLOW_FILE}\"\n";
  const start = content.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const end = content.indexOf("\n__FLOW_PAYLOAD_EOF__", start + marker.length);
  expect(end).toBeGreaterThan(start);
  return base64ToUint8(content.slice(start + marker.length, end));
}

function extractMacLinuxDecryptor(content: string): string {
  const marker = "\"${NODE_BIN}\" - <<'__FLOW_DECRYPT_EOF__'\n";
  const start = content.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const end = content.indexOf("\n__FLOW_DECRYPT_EOF__", start + marker.length);
  expect(end).toBeGreaterThan(start);
  return content.slice(start + marker.length, end);
}

function extractWindowsPayload(content: string): Uint8Array {
  const marker = "\r\n__FLOW_PAYLOAD__\r\n";
  const idx = content.lastIndexOf(marker);
  expect(idx).toBeGreaterThan(-1);
  return base64ToUint8(content.slice(idx + marker.length).trim());
}

function extractWindowsDecryptor(content: string): string {
  const match = content.match(/set "FLOW_DECRYPTOR_B64=([A-Za-z0-9+/=]+)"/);
  expect(match, "FLOW_DECRYPTOR_B64 variable must be present").not.toBeNull();
  return Buffer.from(match![1], "base64").toString("utf8");
}

function runEmbeddedDecryptor(params: {
  decryptorSource: string;
  flowBytes: Uint8Array;
  password: string;
}) {
  const workDir = mkdtempSync(path.join(tmpdir(), "flow-decrypt-exec-"));
  const flowFile = path.join(workDir, "bundle.flow");
  const scriptFile = path.join(workDir, "decrypt.cjs");
  writeFileSync(flowFile, params.flowBytes);
  writeFileSync(scriptFile, params.decryptorSource, "utf8");

  const proc = spawnSync(process.execPath, [scriptFile], {
    encoding: "utf8",
    env: {
      ...process.env,
      FLOW_PASSWORD: params.password,
      FLOW_FILE: flowFile,
      TMP_DIR: workDir,
      FLOW_LIB_DIR: process.cwd(),
      FLOW_SKIP_PORT_CHECK: "1",
    },
  });

  return { workDir, proc };
}

describe("OS bootstrapper script generators", () => {
  const fakeFlowBytes = new Uint8Array([
    0x46, 0x4c, 0x4f, 0x57, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 3, 0, 0, 0, 4,
    ...new Array(44).fill(7),
    10, 20, 30, 40,
  ]);

  it("generates a valid macOS/Linux .command script with ~/.flow/lib caching and valid bash syntax", () => {
    const { filename, content } = generateMacLinuxScript({
      workflowName: "My Workflow",
      flowBytes: fakeFlowBytes,
      n8nVersion: "1.80.0",
      nodeVersion: "20.18.0",
    });

    expect(filename).toBe("My_Workflow.flow.command");
    expect(content.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(content).toContain('FLOW_LIB_DIR="${FLOW_ROOT}/lib"');
    expect(content).toContain("hash-wasm@4 fflate@0.8");
    expect(content).toContain("createDecipheriv");
    expect(extractMacLinuxPayload(content)).toEqual(fakeFlowBytes);

    const bashBin = findBash();
    if (bashBin) {
      const dir = mkdtempSync(path.join(tmpdir(), "flow-bash-check-"));
      try {
        const scriptPath = path.join(dir, filename);
        writeFileSync(scriptPath, content, "utf8");
        const check = spawnSync(bashBin, ["-n", scriptPath], {
          encoding: "utf8",
        });
        expect(check.status, check.stderr).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("generates a Windows .bat script with .flow\\lib caching and embedded decryptor", () => {
    const { filename, content } = generateWindowsScript({
      workflowName: "My Workflow",
      flowBytes: fakeFlowBytes,
    });

    expect(filename).toBe("My_Workflow.flow.bat");
    expect(content.startsWith("@echo off\r\n")).toBe(true);
    expect(content).toContain("hash-wasm@4 fflate@0.8");
    expect(content).toContain("FLOW_DECRYPTOR_B64");
    expect(extractWindowsPayload(content)).toEqual(fakeFlowBytes);
  });

  it("executes the extracted .command and .bat Node.js decryptors end-to-end", async () => {
    const manifestJson = JSON.stringify(
      {
        schemaVersion: 1,
        createdAt: "2026-12-30T00:00:00.000Z",
        workflowName: "Exec Test Flow",
        n8nVersion: "1.80.0",
        nodeVersion: "20.18.0",
        communityPackages: { "n8n-nodes-example": "1.2.3" },
        envKeys: ["API_KEY"],
        files: [],
        warnings: [],
      },
      null,
      2
    );
    const workflowJson = JSON.stringify({
      name: "Exec Test Flow",
      nodes: [{ id: "1", name: "Start", type: "n8n-nodes-base.start" }],
    });
    const credentialsJson = JSON.stringify([
      { id: "c1", name: "Demo Cred", type: "httpHeaderAuth", data: { key: "secret" } },
    ]);

    const flowBytes = await packAndEncrypt(
      {
        "manifest.json": strToU8(manifestJson),
        "workflows/main.json": strToU8(workflowJson),
        "credentials.json": strToU8(credentialsJson),
      },
      "test-pass-123"
    );

    const mac = generateMacLinuxScript({
      workflowName: "Exec Test Flow",
      flowBytes,
    });
    const win = generateWindowsScript({
      workflowName: "Exec Test Flow",
      flowBytes,
    });

    const targets = [
      {
        label: "macLinux (.command)",
        decryptorSource: extractMacLinuxDecryptor(mac.content),
        payload: extractMacLinuxPayload(mac.content),
      },
      {
        label: "windows (.bat)",
        decryptorSource: extractWindowsDecryptor(win.content),
        payload: extractWindowsPayload(win.content),
      },
    ];

    for (const target of targets) {
      // Valid password must exit 0 and unpack exact file contents
      const okRun = runEmbeddedDecryptor({
        decryptorSource: target.decryptorSource,
        flowBytes: target.payload,
        password: "test-pass-123",
      });
      try {
        expect(okRun.proc.status, `${target.label}: ${okRun.proc.stderr}`).toBe(0);
        const unpacked = path.join(okRun.workDir, "unpacked");
        expect(
          readFileSync(path.join(unpacked, "manifest.json"), "utf8")
        ).toBe(manifestJson);
        expect(
          readFileSync(path.join(unpacked, "workflows", "main.json"), "utf8")
        ).toBe(workflowJson);
        expect(
          readFileSync(path.join(unpacked, "credentials.json"), "utf8")
        ).toBe(credentialsJson);
      } finally {
        rmSync(okRun.workDir, { recursive: true, force: true });
      }

      // Wrong password must exit non-zero
      const badRun = runEmbeddedDecryptor({
        decryptorSource: target.decryptorSource,
        flowBytes: target.payload,
        password: "wrong-pass",
      });
      try {
        expect(badRun.proc.status).not.toBe(0);
        expect(badRun.proc.stderr).toContain("Incorrect password");
      } finally {
        rmSync(badRun.workDir, { recursive: true, force: true });
      }
    }
  }, 30000);

  it("handles realistic fixture workflow and Windows .bat escaping safely", async () => {
    const fixturePath = path.join(
      process.cwd(),
      "tests",
      "fixtures",
      "sample-workflow.json"
    );
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as Record<
      string,
      unknown
    >;
    const inspection = inspectWorkflow(fixture);
    expect(inspection.credentials).toEqual([
      { id: "cred-openai-1", name: "OpenAI Production Key", type: "openAiApi" },
    ]);
    expect(inspection.envVars).toEqual(["MY_API_ENDPOINT"]);
    expect(inspection.localFiles).toHaveLength(1);

    const csvBytes = strToU8("id,name\n1,Alice\n2,Bob\n");
    const csvHash = await sha256Hex(csvBytes);
    const bundleFileName = `${csvHash.slice(0, 8)}_sample.csv`;
    const rewritten = rewriteWorkflowPaths(fixture, {
      [inspection.localFiles[0].originalPath]: bundleFileName,
    });

    const manifestJson = JSON.stringify({
      schemaVersion: 1,
      createdAt: "2026-12-30T00:00:00.000Z",
      workflowName: inspection.workflowName,
      n8nVersion: "1.80.0",
      nodeVersion: "20.18.0",
      communityPackages: {},
      envKeys: inspection.envVars,
      files: [
        {
          bundlePath: `files/${bundleFileName}`,
          originalPath: inspection.localFiles[0].originalPath,
          sha256: csvHash,
        },
      ],
      warnings: inspection.warnings,
    });
    const workflowJson = JSON.stringify(rewritten, null, 2);
    const credentialsJson = JSON.stringify([
      {
        id: "cred-openai-1",
        name: "OpenAI Production Key",
        type: "openAiApi",
        data: { apiKey: "sk-test-12345" },
      },
    ]);
    const envContent = 'MY_API_ENDPOINT="https://api.example.com/v1"\n';

    const specialPassword = "P@ss%w0rd!&^";
    const flowBytes = await packAndEncrypt(
      {
        "manifest.json": strToU8(manifestJson),
        "workflows/main.json": strToU8(workflowJson),
        "credentials.json": strToU8(credentialsJson),
        ".env": strToU8(envContent),
        [`files/${bundleFileName}`]: csvBytes,
      },
      specialPassword
    );

    const win = generateWindowsScript({
      workflowName: "sample-test",
      flowBytes,
    });

    // Windows batch safety invariants
    expect(win.filename).toBe("sample-test.flow.bat");
    expect(win.content).not.toContain("EnableDelayedExpansion");
    expect(win.content).toMatch(/^@echo off\r\n/);
    // Ensure every single line stays within CMD's 8191-character limit
    for (const line of win.content.split("\r\n")) {
      expect(line.length).toBeLessThan(8191);
    }

    // Verify real execution of extracted decryptor with special-char password
    const { workDir, proc } = runEmbeddedDecryptor({
      decryptorSource: extractWindowsDecryptor(win.content),
      flowBytes: extractWindowsPayload(win.content),
      password: specialPassword,
    });
    try {
      expect(proc.status, proc.stderr).toBe(0);
      const unpacked = path.join(workDir, "unpacked");
      expect(readFileSync(path.join(unpacked, "manifest.json"), "utf8")).toBe(
        manifestJson
      );
      const unpackedWf = readFileSync(
        path.join(unpacked, "workflows", "main.json"),
        "utf8"
      );
      expect(unpackedWf).toContain(`={{$env.FLOW_FILES_DIR}}/${bundleFileName}`);
      expect(
        readFileSync(path.join(unpacked, "credentials.json"), "utf8")
      ).toBe(credentialsJson);
      expect(readFileSync(path.join(unpacked, ".env"), "utf8")).toBe(
        envContent
      );
      expect(
        readFileSync(path.join(unpacked, "files", bundleFileName))
      ).toEqual(Buffer.from(csvBytes));
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  }, 30000);
});
