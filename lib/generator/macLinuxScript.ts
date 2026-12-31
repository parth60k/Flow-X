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
 * Generates a self-contained macOS/Linux `.command` bash bootstrapper with:
 * - Node.js 20 LTS enforcement (avoids npm 12 EALLOWREMOTE & sqlite3 native build issues on Node 24+).
 * - FLOW_HOME override & pre-flight free disk space check (>= 1.5 GB).
 * - Shared versioned n8n cache (<FLOW_HOME>/n8n-versions/<version>) with isolated N8N_USER_FOLDER.
 * - Full npm error tail output on failure (never swallows errors).
 * - Persistent encryption.key, strict import:credentials -> import:workflow order, zero-wipe trap.
 */
export function generateMacLinuxScript(options: ScriptGeneratorOptions): {
  filename: string;
  content: string;
} {
  const safeName = sanitizeFileName(options.workflowName);
  const nodeVersion = options.nodeVersion ?? "24.24.0";
  const n8nVersion = options.n8nVersion ?? "latest";
  const payloadB64 = wrapBase64(uint8ToBase64(options.flowBytes));
  const decryptorSource = getEmbeddedDecryptorSource();

  const content = `#!/usr/bin/env bash
set -euo pipefail

FLOW_APP_NAME="${safeName}"
FLOW_DEFAULT_NODE_VERSION="${nodeVersion}"
FLOW_DEFAULT_N8N_VERSION="${n8nVersion}"
FLOW_PORT="\${FLOW_PORT:-5678}"
FLOW_ROOT="\${FLOW_HOME:-\${HOME}/.flow}"
FLOW_RUNTIME_DIR="\${FLOW_ROOT}/runtimes"
FLOW_LIB_DIR="\${FLOW_ROOT}/lib"
FLOW_CACHE_DIR="\${FLOW_ROOT}/npm-cache"
FLOW_N8N_VERSIONS_DIR="\${FLOW_ROOT}/n8n-versions"
FLOW_APPS_DIR="\${FLOW_ROOT}/apps"
export npm_config_cache="\${FLOW_CACHE_DIR}"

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

# 2. Enforce Node.js >= 24 LTS (required by n8n@latest)
NODE_BIN=""
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p "parseInt(process.versions.node,10)" 2>/dev/null || echo 0)"
  if [ "\${NODE_MAJOR}" -ge 24 ]; then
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
    echo "Downloading standalone Node.js v\${FLOW_DEFAULT_NODE_VERSION} LTS (\${NODE_OS}-\${NODE_ARCH})..."
    curl -fsSL "https://nodejs.org/dist/v\${FLOW_DEFAULT_NODE_VERSION}/\${NODE_DIST}.tar.gz" \\
      | tar -xz -C "\${FLOW_RUNTIME_DIR}"
  fi
fi

NODE_DIR="$(dirname "\${NODE_BIN}")"
export PATH="\${NODE_DIR}:\${PATH}"

# 3. Create restricted 0700 temp directory & zero-wipe cleanup trap
TMP_DIR="$(mktemp -d "\${TMPDIR:-/tmp}/flow-unpack.XXXXXX")"
chmod 700 "\${TMP_DIR}"
NPM_LOG="\${TMP_DIR}/npm-install.log"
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

run_npm_checked() {
  local label="$1"
  shift
  if ! "$@" >"\${NPM_LOG}" 2>&1; then
    echo "" >&2
    echo "[Flow] npm error output (\${label}):" >&2
    tail -n 30 "\${NPM_LOG}" >&2 || true
    echo "Failed to install \${label}." >&2
    exit 1
  fi
}

check_disk_space() {
  local target_dir="$1"
  local label="$2"
  local min_kb=1572864 # 1.5 GB in KiB
  local avail_kb
  avail_kb="$(df -Pk "\${target_dir}" 2>/dev/null | awk 'NR==2 {print $4}' || echo 0)"
  if [ "\${avail_kb}" -gt 0 ] && [ "\${avail_kb}" -lt "\${min_kb}" ]; then
    echo "Insufficient disk space on \${target_dir}: need at least 1.5 GB free to install \${label}. Set FLOW_HOME to another drive or free up space." >&2
    exit 1
  fi
}

# Extract embedded Base64 .flow payload
FLOW_FILE="\${TMP_DIR}/bundle.flow"
base64 --decode <<'__FLOW_PAYLOAD_EOF__' > "\${FLOW_FILE}"
${payloadB64}
__FLOW_PAYLOAD_EOF__

# Ensure hash-wasm@4 and fflate@0.8 are cached in <FLOW_HOME>/lib/
mkdir -p "\${FLOW_LIB_DIR}"
if [ ! -d "\${FLOW_LIB_DIR}/node_modules/hash-wasm" ] || [ ! -d "\${FLOW_LIB_DIR}/node_modules/fflate" ]; then
  echo "Preparing local zero-knowledge decryptor dependencies..."
  NPM_BIN="$(dirname "\${NODE_BIN}")/npm"
  if [ ! -x "\${NPM_BIN}" ]; then NPM_BIN="$(command -v npm)"; fi
  run_npm_checked "decryptor dependencies" "\${NPM_BIN}" install --prefix "\${FLOW_LIB_DIR}" --no-save --no-audit --no-fund --loglevel=error hash-wasm@4 fflate@0.8
fi

# 4. Run embedded Node.js decryptor + pre-flight checks
export FLOW_PASSWORD FLOW_FILE TMP_DIR FLOW_PORT FLOW_LIB_DIR NODE_PATH="\${FLOW_LIB_DIR}/node_modules"
"\${NODE_BIN}" - <<'__FLOW_DECRYPT_EOF__'
${decryptorSource}
__FLOW_DECRYPT_EOF__

# 5. Provision isolated app sandbox (<FLOW_HOME>/apps/<uuid>/data)
APP_UUID="$("\${NODE_BIN}" -e "console.log(require('node:crypto').randomUUID())")"
APP_DIR="\${FLOW_APPS_DIR}/\${APP_UUID}"
USER_DATA_DIR="\${APP_DIR}/data"
FILES_DIR="\${APP_DIR}/files"
mkdir -p "\${USER_DATA_DIR}" "\${FILES_DIR}"
chmod 700 "\${APP_DIR}"

UNPACKED_DIR="\${TMP_DIR}/unpacked"
if [ -d "\${UNPACKED_DIR}/files" ]; then
  cp -R "\${UNPACKED_DIR}/files/." "\${FILES_DIR}/"
fi

# Persist N8N_ENCRYPTION_KEY per app sandbox (chmod 600)
ENC_KEY_FILE="\${APP_DIR}/encryption.key"
if [ -f "\${ENC_KEY_FILE}" ] && [ -s "\${ENC_KEY_FILE}" ]; then
  N8N_ENCRYPTION_KEY="$(cat "\${ENC_KEY_FILE}")"
else
  N8N_ENCRYPTION_KEY="$("\${NODE_BIN}" -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
  printf '%s' "\${N8N_ENCRYPTION_KEY}" > "\${ENC_KEY_FILE}"
  chmod 600 "\${ENC_KEY_FILE}"
fi
export N8N_USER_FOLDER="\${USER_DATA_DIR}"
export N8N_ENCRYPTION_KEY
export FLOW_FILES_DIR="\${FILES_DIR}"
export N8N_PORT="\${FLOW_PORT}"
export N8N_RUNNERS_ENABLED=true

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

# 6. Shared versioned n8n runtime cache (<FLOW_HOME>/n8n-versions/<version>)
N8N_DIR="\${FLOW_N8N_VERSIONS_DIR}/\${N8N_VER}"
N8N_BIN="\${N8N_DIR}/node_modules/.bin/n8n"
if [ ! -x "\${N8N_BIN}" ]; then
  mkdir -p "\${N8N_DIR}"
  check_disk_space "\${N8N_DIR}" "n8n@\${N8N_VER}"
  echo "Installing pinned n8n@\${N8N_VER} into shared cache \${N8N_DIR}..."
  (cd "\${N8N_DIR}" && [ -f package.json ] || printf '{"private":true}\\n' > package.json)
  (cd "\${N8N_DIR}" && run_npm_checked "n8n@\${N8N_VER}" "\${NPM_BIN}" install --no-audit --no-fund --loglevel=error "n8n@\${N8N_VER}")
else
  echo "Reusing cached n8n@\${N8N_VER} from \${N8N_DIR}"
fi

if [ -f "\${TMP_DIR}/community_pkgs.txt" ]; then
  PKGS="$(cat "\${TMP_DIR}/community_pkgs.txt")"
  if [ -n "\${PKGS}" ]; then
    echo "Installing community packages: \${PKGS}"
    # shellcheck disable=SC2086
    (cd "\${N8N_DIR}" && run_npm_checked "community packages" "\${NPM_BIN}" install --no-audit --no-fund --loglevel=error \${PKGS})
  fi
fi

# Ensure sqlite3 native binary is installed (npm 12 blocks install scripts by default)
if [ -d "\${N8N_DIR}/node_modules/sqlite3" ]; then
  if ! (cd "\${N8N_DIR}" && "\${NODE_BIN}" -e "require('sqlite3')" >/dev/null 2>&1); then
    echo "Downloading prebuilt sqlite3 native binary..."
    if [ -x "\${N8N_DIR}/node_modules/.bin/prebuild-install" ]; then
      (cd "\${N8N_DIR}/node_modules/sqlite3" && "\${N8N_DIR}/node_modules/.bin/prebuild-install" -r napi)
    elif [ -f "\${N8N_DIR}/node_modules/prebuild-install/bin.js" ]; then
      (cd "\${N8N_DIR}/node_modules/sqlite3" && "\${NODE_BIN}" "\${N8N_DIR}/node_modules/prebuild-install/bin.js" -r napi)
    fi
  fi
fi

# Strictly import credentials BEFORE workflows (skip only if missing or empty array)
if [ -f "\${UNPACKED_DIR}/credentials.json" ]; then
  CRED_COUNT="$("\${NODE_BIN}" -e "const fs=require('node:fs');const d=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));console.log(Array.isArray(d)?d.length:0);" "\${UNPACKED_DIR}/credentials.json")"
  if [ "\${CRED_COUNT}" -gt 0 ]; then
    echo "Importing \${CRED_COUNT} credential(s)..."
    "\${N8N_BIN}" import:credentials --input="\${UNPACKED_DIR}/credentials.json"
  fi
fi

OPEN_PATH=""
if [ -f "\${UNPACKED_DIR}/workflows/main.json" ]; then
  WF_ID="$("\${NODE_BIN}" -e "const fs=require('node:fs'),p=process.argv[1];const raw=JSON.parse(fs.readFileSync(p,'utf8'));const arr=(Array.isArray(raw)?raw:[raw]).map(w=>({...w,name:w.name||'Imported Workflow',active:typeof w.active==='boolean'?w.active:false,nodes:Array.isArray(w.nodes)?w.nodes:[],connections:w.connections&&typeof w.connections==='object'?w.connections:{},settings:w.settings&&typeof w.settings==='object'?w.settings:{}}));fs.writeFileSync(p,JSON.stringify(arr,null,2));console.log(arr[0]&&typeof arr[0].id==='string'?arr[0].id:'');" "\${UNPACKED_DIR}/workflows/main.json")"
  if [ -n "\${WF_ID}" ]; then OPEN_PATH="/workflow/\${WF_ID}"; fi
  echo "Importing main workflow..."
  "\${N8N_BIN}" import:workflow --input="\${UNPACKED_DIR}/workflows/main.json"
fi

if [ -d "\${UNPACKED_DIR}/workflows" ]; then
  for WF_FILE in "\${UNPACKED_DIR}/workflows"/sub_*.json; do
    if [ -f "\${WF_FILE}" ]; then
      "\${NODE_BIN}" -e "const fs=require('node:fs'),p=process.argv[1];const raw=JSON.parse(fs.readFileSync(p,'utf8'));const arr=(Array.isArray(raw)?raw:[raw]).map(w=>({...w,name:w.name||'Imported Workflow',active:typeof w.active==='boolean'?w.active:false,nodes:Array.isArray(w.nodes)?w.nodes:[],connections:w.connections&&typeof w.connections==='object'?w.connections:{},settings:w.settings&&typeof w.settings==='object'?w.settings:{}}));fs.writeFileSync(p,JSON.stringify(arr,null,2));" "\${WF_FILE}"
      echo "Importing sub-workflow \${WF_FILE}..."
      "\${N8N_BIN}" import:workflow --input="\${WF_FILE}"
    fi
  done
fi

# Zero-wipe and remove temporary secrets before launching n8n
cleanup

# Launch n8n and open browser directly to imported workflow after /healthz passes
BASE_URL="http://localhost:\${N8N_PORT}"
OPEN_URL="\${BASE_URL}\${OPEN_PATH}"
echo "Starting n8n at \${OPEN_URL} ..."
(
  for _ in $(seq 1 90); do
    if curl -fsS "\${BASE_URL}/healthz" >/dev/null 2>&1; then
      break
    fi
    sleep 0.5
  done
  (open "\${OPEN_URL}" >/dev/null 2>&1 || xdg-open "\${OPEN_URL}" >/dev/null 2>&1 || true)
) &
exec "\${N8N_BIN}" start
`;

  return {
    filename: `${safeName}.flow.command`,
    content,
  };
}
