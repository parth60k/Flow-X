import { sanitizeFileName, uint8ToBase64 } from "@/lib/vault/encoding";
import { getEmbeddedDecryptorSource } from "@/lib/generator/embeddedDecryptor";
import type { ScriptGeneratorOptions } from "@/lib/generator/macLinuxScript";

function wrapBase64Crlf(b64: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join("\r\n");
}

/**
 * Generates a self-contained Windows `.bat` bootstrapper combining Batch +
 * PowerShell + the shared embedded Node.js Argon2id/AES-256-GCM decryptor
 * with the Base64-encoded `.flow` container appended after `__FLOW_PAYLOAD__`.
 */
export function generateWindowsScript(options: ScriptGeneratorOptions): {
  filename: string;
  content: string;
} {
  const safeName = sanitizeFileName(options.workflowName);
  const nodeVersion = options.nodeVersion ?? "20.18.0";
  const n8nVersion = options.n8nVersion ?? "1.80.0";
  const payloadB64 = wrapBase64Crlf(uint8ToBase64(options.flowBytes));
  const decryptorB64 = uint8ToBase64(
    new TextEncoder().encode(getEmbeddedDecryptorSource())
  );

  const lines = [
    "@echo off",
    "setlocal",
    `title Flow Zero-Knowledge Installer - ${safeName}`,
    "echo ================================================================",
    `echo   Flow Zero-Knowledge Installer -- ${safeName}`,
    "echo ================================================================",
    "echo.",
    `set "FLOW_SELF=%~f0"`,
    `set "FLOW_DEFAULT_NODE_VERSION=${nodeVersion}"`,
    `set "FLOW_DEFAULT_N8N_VERSION=${n8nVersion}"`,
    `set "FLOW_DECRYPTOR_B64=${decryptorB64}"`,
    `if not defined FLOW_PORT set "FLOW_PORT=5678"`,
    "",
    "powershell -NoProfile -ExecutionPolicy Bypass -Command ^",
    '  "$ErrorActionPreference = \'Stop\';" ^',
    '  "$self = $env:FLOW_SELF;" ^',
    '  "$nodeVer = $env:FLOW_DEFAULT_NODE_VERSION;" ^',
    '  "$n8nVer = $env:FLOW_DEFAULT_N8N_VERSION;" ^',
    '  "$port = $env:FLOW_PORT;" ^',
    '  "$sec = Read-Host \'Enter Flow vault password\' -AsSecureString;" ^',
    '  "$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec);" ^',
    '  "$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto($ptr);" ^',
    '  "[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);" ^',
    '  "if ([string]::IsNullOrEmpty($pw)) { throw \'Password cannot be empty.\' };" ^',
    '  "$flowRoot = Join-Path $env:USERPROFILE \'.flow\';" ^',
    '  "$runtimeDir = Join-Path $flowRoot \'runtimes\';" ^',
    '  "$libDir = Join-Path $flowRoot \'lib\';" ^',
    '  "$appsDir = Join-Path $flowRoot \'apps\';" ^',
    '  "$nodeBin = $null;" ^',
    '  "if (Get-Command node -ErrorAction SilentlyContinue) { $maj = [int](& node -p \'process.versions.node.split(\".\")[0]\'); if ($maj -ge 20) { $nodeBin = (Get-Command node).Source } };" ^',
    '  "if (-not $nodeBin) {" ^',
    '  "  New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null;" ^',
    '  "  $dist = \'node-v\' + $nodeVer + \'-win-x64\';" ^',
    '  "  $nodeBin = Join-Path (Join-Path $runtimeDir $dist) \'node.exe\';" ^',
    '  "  if (-not (Test-Path $nodeBin)) {" ^',
    '  "    Write-Host (\'Downloading standalone Node.js v\' + $nodeVer + \' (win-x64)...\');" ^',
    '  "    $zip = Join-Path $runtimeDir ($dist + \'.zip\');" ^',
    '  "    Invoke-WebRequest -Uri (\'https://nodejs.org/dist/v\' + $nodeVer + \'/\' + $dist + \'.zip\') -OutFile $zip;" ^',
    '  "    Expand-Archive -Path $zip -DestinationPath $runtimeDir -Force;" ^',
    '  "    Remove-Item $zip -Force;" ^',
    '  "  }" ^',
    '  "};" ^',
    '  "$tmpDir = Join-Path $env:TEMP (\'flow-unpack-\' + [guid]::NewGuid().ToString(\'N\'));" ^',
    '  "New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null;" ^',
    '  "try {" ^',
    '  "  $all = Get-Content -Path $self -Raw;" ^',
    '  "  $marker = \'__FLOW_PAYLOAD__\';" ^',
    '  "  $idx = $all.LastIndexOf($marker);" ^',
    '  "  if ($idx -lt 0) { throw \'Embedded payload marker not found.\' };" ^',
    '  "  $b64 = ($all.Substring($idx + $marker.Length) -replace \'\\s+\', \'\');" ^',
    '  "  $flowFile = Join-Path $tmpDir \'bundle.flow\';" ^',
    '  "  [IO.File]::WriteAllBytes($flowFile, [Convert]::FromBase64String($b64));" ^',
    '  "  New-Item -ItemType Directory -Force -Path $libDir | Out-Null;" ^',
    '  "  $npmBin = Join-Path (Split-Path $nodeBin) \'npm.cmd\';" ^',
    '  "  if (-not (Test-Path $npmBin)) { $npmBin = (Get-Command npm).Source };" ^',
    '  "  $hasHashWasm = Test-Path (Join-Path $libDir \'node_modules\\hash-wasm\');" ^',
    '  "  $hasFflate = Test-Path (Join-Path $libDir \'node_modules\\fflate\');" ^',
    '  "  if ((-not $hasHashWasm) -or (-not $hasFflate)) {" ^',
    '  "    Write-Host \'Preparing local zero-knowledge decryptor dependencies...\';" ^',
    '  "    & $npmBin install --prefix $libDir --no-save --silent --no-audit --no-fund hash-wasm@4 fflate@0.8;" ^',
    '  "  };" ^',
    '  "  $decryptScript = Join-Path $tmpDir \'decrypt.cjs\';" ^',
    '  "  [IO.File]::WriteAllBytes($decryptScript, [Convert]::FromBase64String($env:FLOW_DECRYPTOR_B64));" ^',
    '  "  $env:FLOW_PASSWORD = $pw;" ^',
    '  "  $env:FLOW_FILE = $flowFile;" ^',
    '  "  $env:TMP_DIR = $tmpDir;" ^',
    '  "  $env:FLOW_LIB_DIR = $libDir;" ^',
    '  "  $env:NODE_PATH = Join-Path $libDir \'node_modules\';" ^',
    '  "  & $nodeBin $decryptScript;" ^',
    '  "  if ($LASTEXITCODE -ne 0) { throw \'Decryption failed.\' };" ^',
    '  "  $appId = [guid]::NewGuid().ToString();" ^',
    '  "  $appDir = Join-Path $appsDir $appId;" ^',
    '  "  $filesDir = Join-Path $appDir \'files\';" ^',
    '  "  New-Item -ItemType Directory -Force -Path $filesDir | Out-Null;" ^',
    '  "  $unpacked = Join-Path $tmpDir \'unpacked\';" ^',
    '  "  if (Test-Path (Join-Path $unpacked \'files\')) { Copy-Item -Recurse -Force (Join-Path $unpacked \'files\\*\') $filesDir };" ^',
    '  "  $env:N8N_USER_FOLDER = $appDir;" ^',
    '  "  $env:N8N_ENCRYPTION_KEY = (& $nodeBin -e \'console.log(require(\"node:crypto\").randomBytes(32).toString(\"hex\"))\');" ^',
    '  "  $env:FLOW_FILES_DIR = $filesDir;" ^',
    '  "  $env:N8N_PORT = $port;" ^',
    '  "  $manifestPath = Join-Path $unpacked \'manifest.json\';" ^',
    '  "  $pkgs = @();" ^',
    '  "  if (Test-Path $manifestPath) { $m = Get-Content $manifestPath -Raw | ConvertFrom-Json; if ($m.n8nVersion) { $n8nVer = $m.n8nVersion }; if ($m.communityPackages) { $m.communityPackages.PSObject.Properties | ForEach-Object { $pkgs += ($_.Name + \'@\' + $_.Value) } } };" ^',
    '  "  Set-Content -Path (Join-Path $appDir \'package.json\') -Value \'{\\\"private\\\":true}\';" ^',
    '  "  Write-Host (\'Installing pinned n8n@\' + $n8nVer + \'...\');" ^',
    '  "  Push-Location $appDir; & $npmBin install --silent --no-audit --no-fund (\'n8n@\' + $n8nVer); if ($pkgs.Count -gt 0) { & $npmBin install --silent --no-audit --no-fund $pkgs }; Pop-Location;" ^',
    '  "  $n8nBin = Join-Path $appDir \'node_modules\\.bin\\n8n.cmd\';" ^',
    '  "  if (Test-Path (Join-Path $unpacked \'credentials.json\')) { & $n8nBin import:credentials --input=(Join-Path $unpacked \'credentials.json\') };" ^',
    '  "  if (Test-Path (Join-Path $unpacked \'workflows\')) { & $n8nBin import:workflow --separate --input=(Join-Path $unpacked \'workflows\') };" ^',
    '  "  Start-Process (\'http://localhost:\' + $port);" ^',
    '  "  & $n8nBin start;" ^',
    '  "} finally {" ^',
    '  "  Remove-Item Env:FLOW_PASSWORD -ErrorAction SilentlyContinue;" ^',
    '  "  if (Test-Path $tmpDir) {" ^',
    '  "    Get-ChildItem -Path $tmpDir -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { try { $len = $_.Length; if ($len -gt 0) { $fs = [IO.File]::OpenWrite($_.FullName); $zeros = New-Object byte[] ([Math]::Min($len, 65536)); $rem = $len; while ($rem -gt 0) { $w = [Math]::Min($rem, $zeros.Length); $fs.Write($zeros, 0, $w); $rem -= $w }; $fs.Close() } } catch {} };" ^',
    '  "    Remove-Item -Recurse -Force $tmpDir -ErrorAction SilentlyContinue;" ^',
    '  "  };" ^',
    '  "}"',
    "exit /b %ERRORLEVEL%",
    "",
    "__FLOW_PAYLOAD__",
    payloadB64,
    "",
  ];

  return {
    filename: `${safeName}.flow.bat`,
    content: lines.join("\r\n"),
  };
}
