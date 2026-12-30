/**
 * Returns the shared standalone Node.js (>=20) decryptor source code embedded
 * into both `.command` (macOS/Linux) and `.bat` (Windows) bootstrappers.
 *
 * Uses:
 * - `hash-wasm` + `fflate` loaded from `FLOW_LIB_DIR/node_modules`
 * - `node:crypto` `createDecipheriv("aes-256-gcm", key, iv)` with `setAAD()`
 *   bound to header bytes `0..63` and `setAuthTag()` bound to trailing 16 bytes
 */
export function getEmbeddedDecryptorSource(): string {
  return `const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const crypto = require("node:crypto");
const { createRequire } = require("node:module");

const libDir = process.env.FLOW_LIB_DIR;
if (!libDir) {
  throw new Error("FLOW_LIB_DIR is not set.");
}
const libRequire = createRequire(path.join(libDir, "package.json"));
const { argon2id } = libRequire("hash-wasm");
const { unzipSync } = libRequire("fflate");

(async () => {
  const password = process.env.FLOW_PASSWORD;
  const flowFile = process.env.FLOW_FILE;
  const tmpDir = process.env.TMP_DIR;
  if (!password) throw new Error("FLOW_PASSWORD is required.");
  if (!flowFile) throw new Error("FLOW_FILE is required.");
  if (!tmpDir) throw new Error("TMP_DIR is required.");

  const rawBuf = fs.readFileSync(flowFile);
  if (rawBuf.byteLength < 80) {
    throw new Error("Invalid .flow container: too small.");
  }

  const header = rawBuf.subarray(0, 64);
  const magic = header.subarray(0, 4).toString("ascii");
  if (magic !== "FLOW") {
    throw new Error("Invalid .flow container: missing FLOW magic header.");
  }

  const version = header.readUInt16BE(4);
  if (version !== 1) {
    throw new Error("Unsupported .flow format version: " + version);
  }

  const kdfId = header.readUInt8(6);
  const cipherId = header.readUInt8(7);
  if (kdfId !== 1) throw new Error("Unsupported KDF id: " + kdfId);
  if (cipherId !== 1) throw new Error("Unsupported cipher id: " + cipherId);

  const memoryKiB = header.readUInt32BE(8);
  const iterations = header.readUInt32BE(12);
  const parallelism = header.readUInt32BE(16);
  const salt = new Uint8Array(header.subarray(20, 36));
  const iv = header.subarray(36, 48);

  const body = rawBuf.subarray(64);
  const authTag = body.subarray(body.byteLength - 16);
  const ciphertext = body.subarray(0, body.byteLength - 16);

  const keyBytes = await argon2id({
    password,
    salt,
    parallelism,
    iterations,
    memorySize: memoryKiB,
    hashLength: 32,
    outputType: "binary",
  });

  let plaintext;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", keyBytes, iv);
    decipher.setAAD(header);
    decipher.setAuthTag(authTag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (err) {
    throw new Error("Incorrect password or corrupted .flow file.");
  } finally {
    keyBytes.fill(0);
  }

  const files = unzipSync(new Uint8Array(plaintext));
  plaintext.fill(0);

  const outDir = path.join(tmpDir, "unpacked");
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  for (const [relPath, data] of Object.entries(files)) {
    const normalized = path.normalize(relPath).replace(/^(\\.\\.(\\/|\\\\|$))+/, "");
    const target = path.join(outDir, normalized);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, data, { mode: 0o600 });
  }

  const manifestPath = path.join(outDir, "manifest.json");
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    console.log("Verified bundle:", manifest.workflowName, "(n8n " + manifest.n8nVersion + ")");
    if (Array.isArray(manifest.warnings) && manifest.warnings.length > 0) {
      console.log("Portability warnings:");
      for (const w of manifest.warnings) {
        console.log("  [" + w.code + "] " + w.nodeName + ": " + w.message);
      }
    }
    fs.writeFileSync(path.join(tmpDir, "n8n_version.txt"), manifest.n8nVersion || "", "utf8");
    const pkgs = Object.entries(manifest.communityPackages || {}).map(([k, v]) => (v ? k + "@" + v : k));
    fs.writeFileSync(path.join(tmpDir, "community_pkgs.txt"), pkgs.join(" "), "utf8");
  }

  if (process.env.FLOW_SKIP_PORT_CHECK !== "1") {
    const port = Number(process.env.FLOW_PORT || 5678);
    await new Promise((resolve) => {
      const server = net.createServer();
      server.once("error", () => {
        console.warn("Warning: port " + port + " appears to be in use. Set FLOW_PORT to override.");
        resolve();
      });
      server.once("listening", () => {
        server.close(() => resolve());
      });
      server.listen(port, "127.0.0.1");
    });
  }
})().catch((err) => {
  console.error("Flow decrypt failed:", err && err.message ? err.message : err);
  process.exit(1);
});`;
}
