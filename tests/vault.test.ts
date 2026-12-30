import { describe, expect, it } from "vitest";
import { strFromU8, strToU8 } from "fflate";
import { packAndEncrypt } from "@/lib/vault/encrypt";
import { decryptAndUnpack } from "@/lib/vault/decrypt";
import { FlowAuthError, FLOW_HEADER_SIZE } from "@/lib/vault/format";

describe("vault Argon2id + AES-256-GCM", () => {
  const password = "correct-horse-battery-staple";
  const secretToken = "SUPER_SECRET_API_KEY_9876543210";

  it("round-trips multiple files, sets FLOW magic, and leaks no plaintext", async () => {
    const inputFiles: Record<string, Uint8Array> = {
      "manifest.json": strToU8(
        JSON.stringify({ schemaVersion: 1, workflowName: "Secret Flow" })
      ),
      ".env": strToU8(`API_TOKEN=${secretToken}\n`),
      "files/data.bin": new Uint8Array([0, 1, 2, 3, 250, 251, 252, 255]),
    };

    const encrypted = await packAndEncrypt(inputFiles, password);

    // Header magic must be ASCII "FLOW"
    expect(String.fromCharCode(...encrypted.subarray(0, 4))).toBe("FLOW");
    expect(encrypted.byteLength).toBeGreaterThan(FLOW_HEADER_SIZE + 16);

    // Plaintext secret must NOT appear anywhere in encrypted container
    const encryptedText = Buffer.from(encrypted).toString("latin1");
    expect(encryptedText.includes(secretToken)).toBe(false);
    expect(encryptedText.includes("Secret Flow")).toBe(false);

    // Round-trip decrypt
    const decrypted = await decryptAndUnpack(encrypted, password);
    expect(Object.keys(decrypted).sort()).toEqual(
      Object.keys(inputFiles).sort()
    );
    expect(strFromU8(decrypted[".env"])).toBe(`API_TOKEN=${secretToken}\n`);
    expect(decrypted["files/data.bin"]).toEqual(inputFiles["files/data.bin"]);
    expect(JSON.parse(strFromU8(decrypted["manifest.json"]))).toEqual({
      schemaVersion: 1,
      workflowName: "Secret Flow",
    });
  }, 30000);

  it("rejects wrong password with FlowAuthError", async () => {
    const encrypted = await packAndEncrypt(
      { "test.txt": strToU8("hello") },
      password
    );
    await expect(
      decryptAndUnpack(encrypted, "wrong-password")
    ).rejects.toThrowError(FlowAuthError);
  }, 30000);

  it("rejects 1-bit header (AAD) tamper with FlowAuthError", async () => {
    const encrypted = await packAndEncrypt(
      { "test.txt": strToU8("hello") },
      password
    );
    const tampered = encrypted.slice();
    // Flip 1 bit in reserved header byte 50 (bound as AAD)
    tampered[50] ^= 0x01;
    await expect(decryptAndUnpack(tampered, password)).rejects.toThrowError(
      FlowAuthError
    );
  }, 30000);

  it("rejects 1-bit ciphertext tamper with FlowAuthError", async () => {
    const encrypted = await packAndEncrypt(
      { "test.txt": strToU8("hello") },
      password
    );
    const tampered = encrypted.slice();
    // Flip 1 bit in ciphertext
    tampered[FLOW_HEADER_SIZE + 2] ^= 0x01;
    await expect(decryptAndUnpack(tampered, password)).rejects.toThrowError(
      FlowAuthError
    );
  }, 30000);
});
