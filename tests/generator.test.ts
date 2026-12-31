import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

function extractBatBlock(
  content: string,
  beginMarker: string,
  endMarker: string
): Uint8Array {
  const start = content.lastIndexOf(beginMarker);
  expect(start, `Missing marker ${beginMarker}`).toBeGreaterThan(-1);
  const afterStart = start + beginMarker.length;
  const end = content.indexOf(endMarker, afterStart);
  expect(end, `Missing marker ${endMarker}`).toBeGreaterThan(afterStart);
  return base64ToUint8(content.slice(afterStart, end));
}

function extractWindowsPayload(content: string): Uint8Array {
  return extractBatBlock(content, "::FLOW_PAY_BEGIN", "::FLOW_PAY_END");
}

function extractWindowsDecryptor(content: string): string {
  return Buffer.from(
    extractBatBlock(content, "::FLOW_DEC_BEGIN", "::FLOW_DEC_END")
  ).toString("utf8");
}

function extractWindowsPs1(content: string): string {
  return Buffer.from(
    extractBatBlock(content, "::FLOW_PS1_BEGIN", "::FLOW_PS1_END")
  ).toString("utf8");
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
    });

    expect(filename).toBe("My_Workflow.flow.command");
    expect(content.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(content).toContain('FLOW_DEFAULT_N8N_VERSION="latest"');
    expect(content).toContain('FLOW_DEFAULT_NODE_VERSION="24.24.0"');
    expect(content).toContain('FLOW_LIB_DIR="${FLOW_ROOT}/lib"');
    expect(content).toContain("hash-wasm@4 fflate@0.8");
    expect(content).toContain("createDecipheriv");
    expect(content).toContain("FLOW_HOME");
    expect(content).toContain("n8n-versions");
    expect(content).toContain("npm_config_cache");
    expect(content).toContain("Insufficient disk space");
    expect(content).toContain("tail -n 30");
    expect(content).toContain("-ge 24");
    expect(content).toContain("/healthz");
    expect(content).toContain("/workflow/");
    expect(content).toContain('export PATH="${NODE_DIR}:${PATH}"');
    expect(content).toContain("encryption.key");
    expect(content.indexOf("encryption.key")).toBeLessThan(
      content.indexOf("import:credentials")
    );
    expect(content.indexOf("import:credentials")).toBeLessThan(
      content.indexOf("import:workflow")
    );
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

  it("generates a clean two-stage Windows .bat script with .flow\\lib caching and embedded PS1", () => {
    const { filename, content } = generateWindowsScript({
      workflowName: "My Workflow",
      flowBytes: fakeFlowBytes,
    });

    expect(filename).toBe("My_Workflow.flow.bat");
    expect(content.startsWith("@echo off\r\n")).toBe(true);
    expect(content).toContain('if not "%FLOW_EXIT%"=="0"');
    expect(content).toContain("pause");

    for (const line of content.split("\r\n")) {
      expect(line.length).toBeLessThan(500);
    }

    const ps1 = extractWindowsPs1(content);
    expect(ps1).toContain("$DefaultN8nVersion = 'latest'");
    expect(ps1).toContain("$DefaultNodeVersion = '24.24.0'");
    expect(ps1).toContain("'hash-wasm@4'");
    expect(ps1).toContain("'fflate@0.8'");
    expect(ps1).toContain("FLOW_HOME");
    expect(ps1).toContain("D:\\.flow");
    expect(ps1).toContain("n8n-versions");
    expect(ps1).toContain("npm_config_cache");
    expect(ps1).toContain("Insufficient disk space");
    expect(ps1).toContain("Tail 30");
    expect(ps1).toContain("-ge 24");
    expect(ps1).toContain("/healthz");
    expect(ps1).toContain("/workflow/");
    expect(ps1).toContain("$env:PATH = $nodeDir + ';' + $env:PATH");
    expect(ps1).toContain("encryption.key");
    expect(ps1.indexOf("encryption.key")).toBeLessThan(
      ps1.indexOf("import:credentials")
    );
    expect(ps1.indexOf("import:credentials")).toBeLessThan(
      ps1.indexOf("import:workflow")
    );
    expect(extractWindowsPayload(content)).toEqual(fakeFlowBytes);
  });

  it("executes the extracted .command and .bat Node.js decryptors end-to-end", async () => {
    const manifestJson = JSON.stringify(
      {
        schemaVersion: 1,
        createdAt: "2026-12-30T00:00:00.000Z",
        workflowName: "Exec Test Flow",
        n8nVersion: "latest",
        nodeVersion: "24.24.0",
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
      {
        id: "c1",
        name: "Demo Cred",
        type: "httpHeaderAuth",
        data: { name: "X-Key", value: "secret" },
      },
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
      const okRun = runEmbeddedDecryptor({
        decryptorSource: target.decryptorSource,
        flowBytes: target.payload,
        password: "test-pass-123",
      });
      try {
        expect(okRun.proc.status, `${target.label}: ${okRun.proc.stderr}`).toBe(
          0
        );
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
      n8nVersion: "latest",
      nodeVersion: "24.24.0",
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

    expect(win.filename).toBe("sample-test.flow.bat");
    expect(win.content).not.toContain("EnableDelayedExpansion");
    expect(win.content).toMatch(/^@echo off\r\n/);
    for (const line of win.content.split("\r\n")) {
      expect(line.length).toBeLessThan(500);
    }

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

  it.skipIf(process.platform !== "win32")(
    "executes generated .bat via real cmd.exe without parser errors and cleans up temp .ps1",
    async () => {
      const flowBytes = await packAndEncrypt(
        {
          "manifest.json": strToU8(
            JSON.stringify({
              schemaVersion: 1,
              createdAt: "2026-12-31T00:00:00.000Z",
              workflowName: "CMD Smoke",
              n8nVersion: "latest",
              nodeVersion: "24.24.0",
              communityPackages: {},
              envKeys: [],
              files: [],
              warnings: [],
            })
          ),
        },
        "right-pass-123"
      );

      const win = generateWindowsScript({
        workflowName: "cmd-smoke",
        flowBytes,
      });

      const workDir = mkdtempSync(path.join(tmpdir(), "flow-cmd-smoke-"));
      const tempDir = path.join(workDir, "tmp");
      const fakeProfile = path.join(workDir, "profile");
      const libDir = path.join(fakeProfile, ".flow", "lib");
      mkdirSync(tempDir, { recursive: true });
      mkdirSync(libDir, { recursive: true });
      // Copy only hash-wasm and fflate to simulate cached %USERPROFILE%\.flow\lib offline
      const fakeNm = path.join(libDir, "node_modules");
      mkdirSync(fakeNm, { recursive: true });
      cpSync(
        path.join(process.cwd(), "node_modules", "hash-wasm"),
        path.join(fakeNm, "hash-wasm"),
        { recursive: true }
      );
      cpSync(
        path.join(process.cwd(), "node_modules", "fflate"),
        path.join(fakeNm, "fflate"),
        { recursive: true }
      );

      const batPath = path.join(workDir, win.filename);
      writeFileSync(batPath, win.content, "utf8");

      try {
        const proc = spawnSync("cmd.exe", ["/c", batPath], {
          encoding: "utf8",
          env: {
            ...process.env,
            USERPROFILE: fakeProfile,
            TEMP: tempDir,
            TMP: tempDir,
            FLOW_NO_PAUSE: "1",
            FLOW_PASSWORD: "wrong-pass",
            FLOW_SKIP_PORT_CHECK: "1",
          },
        });

        const combinedOutput = `${proc.stdout ?? ""}\n${proc.stderr ?? ""}`;
        expect(combinedOutput).not.toContain("ParserError");
        expect(proc.status).not.toBe(0);
        expect(proc.status).not.toBe(123);
        // On Node >= 24 it reaches decryptor ("Incorrect password"); on older Node it enforces Node 24 LTS download.
        const isExpectedOutcome =
          combinedOutput.includes("Incorrect password") ||
          combinedOutput.includes("Downloading standalone Node.js v24.24.0 LTS");
        expect(isExpectedOutcome, combinedOutput).toBe(true);

        // Confirm temp .ps1 launcher was cleaned up
        const leftoverPs1 = readdirSync(tempDir).filter((f) =>
          f.endsWith(".ps1")
        );
        expect(leftoverPs1).toEqual([]);
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
    30000
  );
});
