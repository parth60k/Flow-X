import { unzipSync } from "fflate";
import { argon2id } from "hash-wasm";
import {
  FLOW_HEADER_SIZE,
  FlowAuthError,
  parseFlowHeader,
  toStrictArrayBuffer,
} from "@/lib/vault/format";

/**
 * Validates, authenticates, decrypts, and extracts a binary `.flow` container
 * completely in memory.
 *
 * Throws `FlowAuthError` on wrong password, tampered header (AAD), or
 * corrupted ciphertext/tag.
 */
export async function decryptAndUnpack(
  blob: Uint8Array,
  password: string
): Promise<Record<string, Uint8Array>> {
  if (!password) {
    throw new FlowAuthError("Password is required to unlock this .flow file.");
  }

  const header = parseFlowHeader(blob);
  const ciphertext = blob.slice(FLOW_HEADER_SIZE);

  let keyBytes: Uint8Array | null = null;
  try {
    keyBytes = await argon2id({
      password,
      salt: header.salt,
      parallelism: header.parallelism,
      iterations: header.iterations,
      memorySize: header.memoryKiB,
      hashLength: 32,
      outputType: "binary",
    });

    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "raw",
      toStrictArrayBuffer(keyBytes),
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );

    const plaintextBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toStrictArrayBuffer(header.iv),
        additionalData: toStrictArrayBuffer(header.headerBytes),
        tagLength: 128,
      },
      cryptoKey,
      toStrictArrayBuffer(ciphertext)
    );

    return unzipSync(new Uint8Array(plaintextBuffer));
  } catch (err) {
    if (err instanceof FlowAuthError) {
      throw err;
    }
    const errName =
      err && typeof err === "object" && "name" in err ? String(err.name) : "";
    if (errName === "OperationError") {
      throw new FlowAuthError("Incorrect password or corrupted .flow file");
    }
    throw new FlowAuthError("Incorrect password or corrupted .flow file");
  } finally {
    if (keyBytes) {
      keyBytes.fill(0);
    }
  }
}
