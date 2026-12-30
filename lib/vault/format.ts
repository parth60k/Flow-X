export const FLOW_MAGIC = new Uint8Array([0x46, 0x4c, 0x4f, 0x57]); // "FLOW"
export const FLOW_HEADER_SIZE = 64;
export const FLOW_FORMAT_VERSION = 1;
export const FLOW_KDF_ARGON2ID = 1;
export const FLOW_CIPHER_AES_256_GCM = 1;

export const DEFAULT_ARGON2_MEMORY_KIB = 65536; // 64 MiB
export const DEFAULT_ARGON2_ITERATIONS = 3;
export const DEFAULT_ARGON2_PARALLELISM = 4;

export const FLOW_SALT_OFFSET = 20;
export const FLOW_SALT_LENGTH = 16;
export const FLOW_IV_OFFSET = 36;
export const FLOW_IV_LENGTH = 12;
export const FLOW_RESERVED_OFFSET = 48;
export const FLOW_RESERVED_LENGTH = 16;
export const FLOW_GCM_TAG_LENGTH = 16; // 128-bit auth tag

export interface FlowHeader {
  version: number;
  kdfId: number;
  cipherId: number;
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  salt: Uint8Array;
  iv: Uint8Array;
  headerBytes: Uint8Array;
}

export class FlowFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FlowFormatError";
  }
}

export class FlowAuthError extends Error {
  constructor(message = "Incorrect password or corrupted .flow file") {
    super(message);
    this.name = "FlowAuthError";
  }
}

export function buildFlowHeader(params: {
  salt: Uint8Array;
  iv: Uint8Array;
  memoryKiB?: number;
  iterations?: number;
  parallelism?: number;
}): Uint8Array<ArrayBuffer> {
  if (params.salt.byteLength !== FLOW_SALT_LENGTH) {
    throw new FlowFormatError(
      `Invalid salt length: expected ${FLOW_SALT_LENGTH}, got ${params.salt.byteLength}`
    );
  }
  if (params.iv.byteLength !== FLOW_IV_LENGTH) {
    throw new FlowFormatError(
      `Invalid IV length: expected ${FLOW_IV_LENGTH}, got ${params.iv.byteLength}`
    );
  }

  const buffer = new ArrayBuffer(FLOW_HEADER_SIZE);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Bytes 0..3: Magic ASCII "FLOW"
  bytes.set(FLOW_MAGIC, 0);
  // Bytes 4..5: Format version uint16BE = 1
  view.setUint16(4, FLOW_FORMAT_VERSION, false);
  // Byte 6: KDF ID uint8 = 1 (Argon2id)
  view.setUint8(6, FLOW_KDF_ARGON2ID);
  // Byte 7: Cipher ID uint8 = 1 (AES-256-GCM)
  view.setUint8(7, FLOW_CIPHER_AES_256_GCM);
  // Bytes 8..11: Argon2 memory KiB uint32BE
  view.setUint32(8, params.memoryKiB ?? DEFAULT_ARGON2_MEMORY_KIB, false);
  // Bytes 12..15: Argon2 iterations uint32BE
  view.setUint32(12, params.iterations ?? DEFAULT_ARGON2_ITERATIONS, false);
  // Bytes 16..19: Argon2 parallelism uint32BE
  view.setUint32(16, params.parallelism ?? DEFAULT_ARGON2_PARALLELISM, false);
  // Bytes 20..35: Salt (16 bytes)
  bytes.set(params.salt, FLOW_SALT_OFFSET);
  // Bytes 36..47: IV (12 bytes)
  bytes.set(params.iv, FLOW_IV_OFFSET);
  // Bytes 48..63: Reserved zero-padded (already 0)

  return bytes;
}

export function parseFlowHeader(blob: Uint8Array): FlowHeader {
  if (blob.byteLength < FLOW_HEADER_SIZE + FLOW_GCM_TAG_LENGTH) {
    throw new FlowFormatError(
      "File is too small to be a valid .flow container."
    );
  }

  for (let i = 0; i < FLOW_MAGIC.length; i++) {
    if (blob[i] !== FLOW_MAGIC[i]) {
      throw new FlowFormatError(
        'Invalid .flow container: missing "FLOW" magic header.'
      );
    }
  }

  const headerBytes = blob.slice(0, FLOW_HEADER_SIZE);
  const view = new DataView(
    headerBytes.buffer,
    headerBytes.byteOffset,
    headerBytes.byteLength
  );

  const version = view.getUint16(4, false);
  if (version !== FLOW_FORMAT_VERSION) {
    throw new FlowFormatError(
      `Unsupported .flow format version: ${version}. Expected ${FLOW_FORMAT_VERSION}.`
    );
  }

  const kdfId = view.getUint8(6);
  if (kdfId !== FLOW_KDF_ARGON2ID) {
    throw new FlowFormatError(`Unsupported KDF identifier: ${kdfId}.`);
  }

  const cipherId = view.getUint8(7);
  if (cipherId !== FLOW_CIPHER_AES_256_GCM) {
    throw new FlowFormatError(`Unsupported cipher identifier: ${cipherId}.`);
  }

  const memoryKiB = view.getUint32(8, false);
  const iterations = view.getUint32(12, false);
  const parallelism = view.getUint32(16, false);

  if (memoryKiB === 0 || iterations === 0 || parallelism === 0) {
    throw new FlowFormatError("Invalid Argon2id parameters in header.");
  }

  const salt = headerBytes.slice(
    FLOW_SALT_OFFSET,
    FLOW_SALT_OFFSET + FLOW_SALT_LENGTH
  );
  const iv = headerBytes.slice(FLOW_IV_OFFSET, FLOW_IV_OFFSET + FLOW_IV_LENGTH);

  return {
    version,
    kdfId,
    cipherId,
    memoryKiB,
    iterations,
    parallelism,
    salt,
    iv,
    headerBytes,
  };
}

/**
 * Copies any Uint8Array into a fresh Uint8Array backed by a strict ArrayBuffer,
 * satisfying Web Crypto API TypeScript typing in TS 5.8+.
 */
export function toStrictArrayBuffer(
  bytes: Uint8Array
): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(bytes.byteLength);
  const out = new Uint8Array(buf);
  out.set(bytes);
  return out;
}
