import { zipSync } from "fflate";
import { argon2id } from "hash-wasm";
import {
  buildFlowHeader,
  DEFAULT_ARGON2_ITERATIONS,
  DEFAULT_ARGON2_MEMORY_KIB,
  DEFAULT_ARGON2_PARALLELISM,
  FLOW_IV_LENGTH,
  FLOW_SALT_LENGTH,
  toStrictArrayBuffer,
} from "@/lib/vault/format";

export interface EncryptOptions {
  memoryKiB?: number;
  iterations?: number;
  parallelism?: number;
}

/**
 * Compresses `files` into a ZIP archive in memory and encrypts it into a single
 * authenticated binary `.flow` container using Argon2id + AES-256-GCM.
 *
 * Zero plaintext leaves memory. The derived key buffer is zeroed in `finally`.
 */
export async function packAndEncrypt(
  files: Record<string, Uint8Array>,
  password: string,
  options: EncryptOptions = {}
): Promise<Uint8Array> {
  if (!password) {
    throw new Error("Encryption password must not be empty.");
  }

  const memoryKiB = options.memoryKiB ?? DEFAULT_ARGON2_MEMORY_KIB;
  const iterations = options.iterations ?? DEFAULT_ARGON2_ITERATIONS;
  const parallelism = options.parallelism ?? DEFAULT_ARGON2_PARALLELISM;

  const zipped = zipSync(files, { level: 6 });

  const salt = new Uint8Array(FLOW_SALT_LENGTH);
  const iv = new Uint8Array(FLOW_IV_LENGTH);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const headerBytes = buildFlowHeader({
    salt,
    iv,
    memoryKiB,
    iterations,
    parallelism,
  });

  let keyBytes: Uint8Array | null = null;
  try {
    keyBytes = await argon2id({
      password,
      salt,
      parallelism,
      iterations,
      memorySize: memoryKiB,
      hashLength: 32,
      outputType: "binary",
    });

    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "raw",
      toStrictArrayBuffer(keyBytes),
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );

    const ciphertextBuffer = await globalThis.crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toStrictArrayBuffer(iv),
        additionalData: headerBytes,
        tagLength: 128,
      },
      cryptoKey,
      toStrictArrayBuffer(zipped)
    );

    const ciphertextBytes = new Uint8Array(ciphertextBuffer);
    const result = new Uint8Array(
      headerBytes.byteLength + ciphertextBytes.byteLength
    );
    result.set(headerBytes, 0);
    result.set(ciphertextBytes, headerBytes.byteLength);
    return result;
  } finally {
    if (keyBytes) {
      keyBytes.fill(0);
    }
  }
}
