<div align="center">

# Flow

**Zero-knowledge portable bundler for n8n workflows.**

Inspect, rewrite, archive, and encrypt any n8n `.json` workflow entirely in your browser — and ship it as a single authenticated `.flow` container, a one-click OS installer (`.bat` / `.command`), or an encrypted share link.

[![Live Demo](https://img.shields.io/badge/Live-flow--nine--inky--11.vercel.app-0f766e?style=flat-square)](https://flow-nine-inky-11.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-16-111111?style=flat-square)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square)](https://www.typescriptlang.org)
[![Encryption](https://img.shields.io/badge/Vault-Argon2id%20%2B%20AES--256--GCM-0f766e?style=flat-square)](#binary-container-format)
[![Deploy](https://img.shields.io/badge/Deploy-Vercel-000000?style=flat-square)](https://vercel.com)

[Live App](https://flow-nine-inky-11.vercel.app) · [Pack Studio](https://flow-nine-inky-11.vercel.app/pack) · [Unpack & Verify](https://flow-nine-inky-11.vercel.app/unpack)

</div>

---

## Why Flow?

Standard n8n exports intentionally strip secrets, ignore `$env` variables, skip community npm packages, and break on hardcoded local file paths. Moving a workflow to another machine normally turns into an hour of manual setup.

**Flow solves this completely client-side:** zero plaintext API keys, credentials, or passwords ever leave your browser.

---

## Features

- **Static Auto-Discovery (`/pack`)**
  - Detects credentials, `$env` references (dot & bracket notation), community npm nodes, `executeWorkflow` sub-workflow IDs, and hardcoded local file paths.
  - Flags portability hazards: `OAUTH2_EXPIRY`, `LOCALHOST_URL`, and `OS_SHELL_COMMAND`.
- **Schema-Validated Credential Portability**
  - Accepts either manual form input or a dropped `credentials.json` (from `n8n export:credentials --decrypted`) with automatic ID matching.
  - First-class field schemas for `openAiApi`, `anthropicApi`, `googlePalmApi`, `notionApi`, `mistralCloudApi`, `groqApi`, `deepseekApi`, `telegramApi`, `slackApi`, `githubApi`, `discordBotApi`, `httpHeaderAuth`, `httpQueryAuth`, `httpBasicAuth`, `httpBearerAuth`, and **`smtp`** (pre-configured with `smtp.gmail.com`, port `465`, SSL/TLS `true`, and typed number/boolean coercion).
  - Includes a **Raw JSON** toggle for custom or OAuth2 credential shapes.
- **Cross-OS Path Rewriting**
  - Rewrites hardcoded local file paths to `={{$env.FLOW_FILES_DIR}}/<sha256_prefix>_<filename>` without mutating the source workflow JSON.
- **Zero-Knowledge Encrypted Vault**
  - Archives assets, normalized workflow JSON, `credentials.json`, `.env`, and `manifest.json` in memory with `fflate`.
  - Encrypts with **Argon2id** (`hash-wasm`, 64 MiB memory, 3 iterations, parallelism 4) + **AES-256-GCM** (Web Crypto API) with the 64-byte header bound as Additional Authenticated Data (AAD).
- **One-Click OS Bootstrappers**
  - **Windows (`.flow.bat`)**: Two-stage `.bat` → temp `.ps1` launcher with Base64-wrapped blocks, CRLF line endings, `FLOW_HOME` override & automatic `C:` → `D:\.flow` low-space fallback, Node `>=24` LTS enforcement, shared `n8n-versions/<version>` cache, automatic `sqlite3` `prebuild-install` fallback for npm 12, persistent `encryption.key`, strict `import:credentials` → `import:workflow` order, `/healthz` readiness poll, direct `/workflow/<id>` browser open, and zero-wipe temp cleanup.
  - **macOS / Linux (`.flow.command`)**: Matching POSIX bash installer with `0700` temp dir, `chmod 600` `encryption.key`, and zero-wipe `EXIT`/`INT`/`TERM` trap.
- **Browser Verifier (`/unpack`)**
  - Decrypts `.flow` containers locally in memory, rejects wrong passwords or 1-bit tampering deterministically (`FlowAuthError`), and exports workflow JSONs, `credentials.json`, and `.env`.
- **Encrypted Share Links (`/s/[id]`)**
  - Direct browser-to-Vercel-Blob uploads (`@vercel/blob/client`, up to 50 MB) bypassing Vercel's 4.5 MB serverless limit. Server only sees opaque ciphertext.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5.8 |
| Styling | Tailwind CSS v4 |
| Key Derivation | `hash-wasm` (`argon2id`, pure WASM) |
| Encryption | Web Crypto API (`AES-256-GCM`, 128-bit auth tag, header AAD) |
| Compression | `fflate` (`zipSync` / `unzipSync`) |
| Validation | `zod` v4 |
| Share Storage | `@vercel/blob` (optional — local downloads work with zero env vars) |
| Testing | Vitest 4 + ESLint 9 |

---

## Binary Container Format

Every `.flow` file starts with a fixed **64-byte unencrypted header** authenticated as AES-256-GCM `additionalData`:

| Offset | Size | Field | Value |
| --- | --- | --- | --- |
| `0..3` | 4 B | Magic | ASCII `"FLOW"` (`0x46 0x4C 0x4F 0x57`) |
| `4..5` | 2 B | Version | `uint16BE` = `1` |
| `6` | 1 B | KDF ID | `uint8` = `1` (`Argon2id`) |
| `7` | 1 B | Cipher ID | `uint8` = `1` (`AES-256-GCM`) |
| `8..11` | 4 B | Memory | `uint32BE` = `65536` KiB (64 MiB) |
| `12..15` | 4 B | Iterations | `uint32BE` = `3` |
| `16..19` | 4 B | Parallelism | `uint32BE` = `4` |
| `20..35` | 16 B | Salt | Random CSPRNG bytes |
| `36..47` | 12 B | IV | Random CSPRNG bytes |
| `48..63` | 16 B | Reserved | Zero-padded |
| `64..N` | var | Payload | `AES-256-GCM` ciphertext + 16-byte tag |

---

## Project Structure

```text
app/
├── api/blob/
│   ├── upload/route.ts        # Stateless @vercel/blob/client upload token handler
│   └── [id]/route.ts          # Lookup encrypted bundle metadata (url, size, uploadedAt)
├── pack/page.tsx              # 4-step Pack Studio (Discovery → Secrets → Seal → Export)
├── unpack/page.tsx            # Client-side .flow decryptor & verifier
├── s/[id]/page.tsx            # Zero-knowledge share link wrapper (.bat / .command / .flow)
└── page.tsx                   # Landing page with drag-and-drop workflow entry
components/
└── FlowNav.tsx                # Top navigation shell
lib/
├── inspector/                 # parseWorkflow, portabilityLint, rewritePaths, credentials
├── vault/                     # format, encoding, encrypt, decrypt
├── generator/                 # embeddedDecryptor, windowsScript, macLinuxScript
├── client/                    # download, session helpers
└── types.ts                   # Zod schemas & shared TypeScript types
tests/                         # Vitest unit, crypto, generator, and cmd.exe smoke tests
```

---

## Quick Start

### Local Development

```bash
git clone https://github.com/SurenDotCode/flow.git
cd flow
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment Variables

Local file downloads (`.flow`, `.bat`, `.command`) require **zero** environment variables. To enable shareable `/s/[id]` links, attach a Vercel Blob store or copy `.env.example`:

```env
BLOB_READ_WRITE_TOKEN=
```

Without `BLOB_READ_WRITE_TOKEN`, the Blob API routes gracefully return HTTP `503`.

### Verification

```bash
npx vitest run    # Unit, round-trip crypto, bash -n & real cmd.exe tests
npm run lint      # ESLint checks
npm run build     # Production Next.js build
```

---

## Security Model

- **Zero plaintext on server:** All parsing, path rewriting, compression, key derivation, encryption, decryption, and script generation execute strictly in the browser.
- **No persistence:** Passwords and decrypted secrets are never written to `localStorage` or logged to the console.
- **Tamper rejection:** Flipping a single bit in either the 64-byte header (AAD) or ciphertext throws `FlowAuthError`.
- **Key zeroing:** Derived 256-bit key buffers are zeroed in `finally` blocks after encrypt/decrypt operations.
- **Isolated target sandboxes:** Each installed workflow gets its own `N8N_USER_FOLDER` and persisted `encryption.key` while sharing the cached `n8n` runtime under `<FLOW_HOME>/n8n-versions/<version>`.

---

<div align="center">

Built by **Surendra ([SurenDotCode](https://github.com/SurenDotCode))** · Styled in the **ClipDevs** format.

</div>
