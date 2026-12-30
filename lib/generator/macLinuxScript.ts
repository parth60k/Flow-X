import { sanitizeFileName, uint8ToBase64 } from "@/lib/vault/encoding";
import { getEmbeddedDecryptorSource } from "@/lib/generator/embeddedDecryptor";

export interface ScriptGeneratorOptions {
  workflowName: string;
  flowBytes: Uint8Array;
  n8nVersion?: string;
  nodeVersion?: string;
}

function wrapBase64(b64: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join("\n");
}

/**
 * Generates a self-contained macOS/Linux `.command` bash bootstrapper with the
 * encrypted `.flow` container embedded as Base64.
 *
 * Runtime sequence on target machine:
 * 1. Prompt user silently for password.
 * 2. Check for Node.js (>=20); download official standalone binary into ~/.flow/runtimes/ if missing.
 * 3. Ensure cached decryptor dependencies (hash-wasm@4, fflate@0.8) in ~/.flow/lib/.
 * 4. Run embedded Node.js decryptor (node:crypto AES-256-GCM + AAD + authTag) to unpack into 0700 temp dir.
 * 5. Provision isolated ~/.flow/apps/<uuid>/ with N8N_USER_FOLDER, install pinned n8n + community packages,
 *    generate fresh N8N_ENCRYPTION_KEY, import credentials & workflows, zero-wipe temp secrets, start n8n.
 */
export function generateMacLinuxScript(options: ScriptGeneratorOptions): {
  filename: string;
  content: string;
} {
  const safeName = sanitizeFileName(options.workflowName);
  const nodeVersion = options.nodeVersion ?? "20.18.0";
  const n8nVersion = options.n8nVersion ?? "1.80.0";
  const payloadB64 = wrapBase64(uint8ToBase64(options.flowBytes));
  const decryptorSource = getEmbeddedDecryptorSource();

  const content = `#!/usr/bin/env bash
set -euo pipefail

FLOW_APP_NAME="${safeName}"
FLOW_DEFAULT_NODE_VERSION="${nodeVersion}"
FLOW_DEFAULT_N8N_VERSION="${n8nVersion}"
FLOW_PORT="\${FLOW_PORT:-5678}"
FLOW_ROOT="\${HOME}/.flow"
FLOW_RUNTIME_DIR="\${FLOW_ROOT}/runtimes"
FLOW_LIB_DIR="\${FLOW_ROOT}/lib"
FLOW_APPS_DIR="\${FLOW_ROOT}/apps"

echo "================================================================"
echo "  Flow Zero-Knowledge Installer — \${FLOW_APP_NAME}"
echo "================================================================"
echo ""

# 1. Prompt silently for vault password
read -r -s -p "Enter Flow vault password: " FLOW_PASSWORD
echo ""
if [ -z "\${FLOW_PASSWORD}" ]; then
  echo "Error: password cannot be empty." >&2
  exit 1
fi

# 2. Ensure Node.js >= 20 is available
NODE_BIN=""
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
  if [ "\${NODE_MAJOR}" -ge 20 ]; then
    NODE_BIN="$(command -v node)"
  fi
fi

if [ -z "\${NODE_BIN}" ]; then
  OS_NAME="$(uname -s | tr '[:upper:]' '[:lower:]')"
  ARCH_RAW="$(uname -m)"
  case "\${OS_NAME}" in
    darwin) NODE_OS="darwin" ;;
    linux) NODE_OS="linux" ;;
    *)
      echo "Error: unsupported OS '\${OS_NAME}' for automatic Node.js install." >&2
      exit 1
      ;;
  esac
  case "\${ARCH_RAW}" in
    x86_64|amd64) NODE_ARCH="x64" ;;
    arm64|aarch64) NODE_ARCH="arm64" ;;
    *)
      echo "Error: unsupported CPU architecture '\${ARCH_RAW}'." >&2
      exit 1
      ;;
  esac

  NODE_DIST="node-v\${FLOW_DEFAULT_NODE_VERSION}-\${NODE_OS}-\${NODE_ARCH}"
  mkdir -p "\${FLOW_RUNTIME_DIR}"
  NODE_BIN="\${FLOW_RUNTIME_DIR}/\${NODE_DIST}/bin/node"
  if [ ! -x "\${NODE_BIN}" ]; then
    echo "Downloading standalone Node.js v\${FLOW_DEFAULT_NODE_VERSION} (\${NODE_OS}-\${NODE_ARCH})..."
    curl -fsSL "https://nodejs.org/dist/v\${FLOW_DEFAULT_NODE_VERSION}/\${NODE_DIST}.tar.gz" \\
      | tar -xz -C "\${FLOW_RUNTIME_DIR}"
  fi
fi

# 3. Create restricted 0700 temp directory & zero-wipe cleanup trap
TMP_DIR="$(mktemp -d "\${TMPDIR:-/tmp}/flow-unpack.XXXXXX")"
chmod 700 "\${TMP_DIR}"
cleanup() {
  unset FLOW_PASSWORD || true
  if [ -d "\${TMP_DIR}" ]; then
    find "\${TMP_DIR}" -type f -exec sh -c '
      for f in "$@"; do
        size="$(wc -c < "$f" 2>/dev/null || echo 0)"
        if [ "$size" -gt 0 ]; then
          dd if=/dev/zero of="$f" bs=1 count="$size" conv=notrunc >/dev/null 2>&1 || true
        fi
      done
    ' _ {} + 2>/dev/null || true
    rm -rf "\${TMP_DIR}"
  fi
}
trap cleanup EXIT INT TERM

# Extract embedded Base64 .flow payload
FLOW_FILE="\${TMP_DIR}/bundle.flow"
base64 --decode <<'__FLOW_PAYLOAD_EOF__' > "\${FLOW_FILE}"
${payloadB64}
__FLOW_PAYLOAD_EOF__

# Ensure hash-wasm@4 and fflate@0.8 are cached in ~/.flow/lib/
mkdir -p "\${FLOW_LIB_DIR}"
if [ ! -d "\${FLOW_LIB_DIR}/node_modules/hash-wasm" ] || [ ! -d "\${FLOW_LIB_DIR}/node_modules/fflate" ]; then
  echo "Preparing local zero-knowledge decryptor dependencies..."
  NPM_BIN="$(dirname "\${NODE_BIN}")/npm"
  if [ ! -x "\${NPM_BIN}" ]; then NPM_BIN="$(command -v npm)"; fi
  "\${NPM_BIN}" install --prefix "\${FLOW_LIB_DIR}" --no-save --silent --no-audit --no-fund hash-wasm@4 fflate@0.8
fi

# 4. Run embedded Node.js decryptor + pre-flight checks
export FLOW_PASSWORD FLOW_FILE TMP_DIR FLOW_PORT FLOW_LIB_DIR NODE_PATH="\${FLOW_LIB_DIR}/node_modules"
"\${NODE_BIN}" - <<'__FLOW_DECRYPT_EOF__'
${decryptorSource}
__FLOW_DECRYPT_EOF__

# 5. Provision isolated ~/.flow/apps/<uuid>/
APP_UUID="$("\${NODE_BIN}" -e "console.log(require('node:crypto').randomUUID())")"
APP_DIR="\${FLOW_APPS_DIR}/\${APP_UUID}"
FILES_DIR="\${APP_DIR}/files"
mkdir -p "\${APP_DIR}" "\${FILES_DIR}"
chmod 700 "\${APP_DIR}"

UNPACKED_DIR="\${TMP_DIR}/unpacked"
if [ -d "\${UNPACKED_DIR}/files" ]; then
  cp -R "\${UNPACKED_DIR}/files/." "\${FILES_DIR}/"
fi

# Generate fresh N8N_ENCRYPTION_KEY
N8N_ENCRYPTION_KEY="$("\${NODE_BIN}" -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
export N8N_USER_FOLDER="\${APP_DIR}"
export N8N_ENCRYPTION_KEY
export FLOW_FILES_DIR="\${FILES_DIR}"
export N8N_PORT="\${FLOW_PORT}"

# Load env vars from decrypted .env if present
if [ -f "\${UNPACKED_DIR}/.env" ]; then
  set -a
  # shellcheck disable=SC1090
  source "\${UNPACKED_DIR}/.env"
  set +a
fi

N8N_VER="\${FLOW_DEFAULT_N8N_VERSION}"
if [ -f "\${TMP_DIR}/n8n_version.txt" ]; then
  DETECTED_VER="$(cat "\${TMP_DIR}/n8n_version.txt")"
  if [ -n "\${DETECTED_VER}" ]; then N8N_VER="\${DETECTED_VER}"; fi
fi

NPM_BIN="$(dirname "\${NODE_BIN}")/npm"
if [ ! -x "\${NPM_BIN}" ]; then NPM_BIN="$(command -v npm)"; fi

echo "Installing pinned n8n@\${N8N_VER} into \${APP_DIR}..."
(cd "\${APP_DIR}" && [ -f package.json ] || printf '{"private":true}\\n' > package.json)
(cd "\${APP_DIR}" && "\${NPM_BIN}" install --silent --no-audit --no-fund "n8n@\${N8N_VER}")

if [ -f "\${TMP_DIR}/community_pkgs.txt" ]; then
  PKGS="$(cat "\${TMP_DIR}/community_pkgs.txt")"
  if [ -n "\${PKGS}" ]; then
    echo "Installing community packages: \${PKGS}"
    # shellcheck disable=SC2086
    (cd "\${APP_DIR}" && "\${NPM_BIN}" install --silent --no-audit --no-fund \${PKGS})
  fi
fi

N8N_BIN="\${APP_DIR}/node_modules/.bin/n8n"
if [ -f "\${UNPACKED_DIR}/credentials.json" ]; then
  echo "Importing credentials..."
  "\${N8N_BIN}" import:credentials --input="\${UNPACKED_DIR}/credentials.json"
fi

if [ -d "\${UNPACKED_DIR}/workflows" ]; then
  echo "Importing workflows..."
  "\${N8N_BIN}" import:workflow --separate --input="\${UNPACKED_DIR}/workflows"
fi

# Zero-wipe and remove temporary secrets before launching n8n
cleanup

# Launch n8n and open browser
OPEN_URL="http://localhost:\${N8N_PORT}"
echo "Starting n8n at \${OPEN_URL} ..."
(sleep 3 && (open "\${OPEN_URL}" >/dev/null 2>&1 || xdg-open "\${OPEN_URL}" >/dev/null 2>&1 || true)) &
exec "\${N8N_BIN}" start
`;

  return {
    filename: `${safeName}.flow.command`,
    content,
  };
}
