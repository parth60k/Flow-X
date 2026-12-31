import type {
  CommunityNodeRef,
  CredentialRef,
  LocalFileRef,
  N8nNodeLike,
  WorkflowInspectionResult,
} from "@/lib/types";
import { lintPortability } from "@/lib/inspector/portabilityLint";

const ENV_VAR_REGEX = /\$env\.([A-Za-z0-9_]+)|\$env\[['"]([^'"]+)['"]\]/g;

const FILE_NODE_TYPES = new Set([
  "n8n-nodes-base.readBinaryFile",
  "n8n-nodes-base.readWriteFile",
  "n8n-nodes-base.writeBinaryFile",
]);

const FILE_PATH_KEYS = new Set([
  "filePath",
  "fileSelector",
  "fileName",
  "path",
  "outputFile",
]);

const BUILTIN_NODE_PREFIXES = [
  "n8n-nodes-base.",
  "@n8n/n8n-nodes-langchain.",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBuiltInNodeType(nodeType: string): boolean {
  return BUILTIN_NODE_PREFIXES.some((prefix) => nodeType.startsWith(prefix));
}

function extractNpmPackageName(nodeType: string): string {
  // For scoped packages like @scope/pkg.NodeName, split at the first dot.
  // If there is no dot, return the whole nodeType.
  const dotIndex = nodeType.indexOf(".");
  if (dotIndex === -1) return nodeType;
  return nodeType.slice(0, dotIndex);
}

function walkStrings(
  value: unknown,
  visitor: (str: string, path: string, keyName: string) => void,
  path = "parameters",
  keyName = ""
): void {
  if (typeof value === "string") {
    visitor(value, path, keyName);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      walkStrings(item, visitor, `${path}[${index}]`, keyName);
    });
    return;
  }
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      walkStrings(v, visitor, `${path}.${k}`, k);
    }
  }
}

function looksLikeHardcodedPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  // Already rewritten or using dynamic n8n expression
  if (trimmed.startsWith("=") || trimmed.includes("$env.FLOW_FILES_DIR")) {
    return false;
  }
  // Ignore URLs
  if (/^https?:\/\//i.test(trimmed)) return false;

  // Unix absolute path or home-relative path
  if (/^(\/|~\/)/.test(trimmed)) return true;
  // Windows drive-letter path (e.g., C:\foo or C:/foo)
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) return true;
  // Windows UNC path
  if (/^\\\\[^\\]+\\/.test(trimmed)) return true;

  return false;
}

function extractSubWorkflowId(parameters: Record<string, unknown>): string | null {
  const raw = parameters.workflowId;
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim();
  }
  if (isRecord(raw) && typeof raw.value === "string" && raw.value.trim().length > 0) {
    return raw.value.trim();
  }
  return null;
}

function detectN8nVersionHint(workflow: Record<string, unknown>): string | null {
  if (isRecord(workflow.meta) && typeof workflow.meta.n8nVersion === "string") {
    return workflow.meta.n8nVersion;
  }
  if (typeof workflow.n8nVersion === "string") {
    return workflow.n8nVersion;
  }
  return null;
}

export function inspectWorkflow(workflowJson: unknown): WorkflowInspectionResult {
  if (!isRecord(workflowJson)) {
    throw new Error("Invalid workflow JSON: expected a top-level object.");
  }

  const workflowName =
    typeof workflowJson.name === "string" && workflowJson.name.trim().length > 0
      ? workflowJson.name.trim()
      : "Untitled Workflow";

  const n8nVersionHint = detectN8nVersionHint(workflowJson);

  const credentialMap = new Map<string, CredentialRef>();
  const envVarSet = new Set<string>();
  const communityNodeMap = new Map<string, CommunityNodeRef>();
  const subWorkflowIdSet = new Set<string>();
  const localFiles: LocalFileRef[] = [];
  const seenLocalFiles = new Set<string>();

  const nodes = Array.isArray(workflowJson.nodes) ? workflowJson.nodes : [];
  const fallbackIdByKey = new Map<string, string>();
  let fallbackCounter = 0;

  for (const rawNode of nodes) {
    if (!isRecord(rawNode)) continue;
    const node = rawNode as N8nNodeLike;
    const nodeId = typeof node.id === "string" ? node.id : "";
    const nodeName =
      typeof node.name === "string" && node.name.trim().length > 0
        ? node.name
        : nodeId || "Unnamed Node";
    const nodeType = typeof node.type === "string" ? node.type : "";

    // 1. Credentials
    if (isRecord(node.credentials)) {
      for (const [credType, credValue] of Object.entries(node.credentials)) {
        if (!isRecord(credValue)) continue;
        const name =
          typeof credValue.name === "string" && credValue.name.trim().length > 0
            ? credValue.name
            : credType;
        const rawId =
          credValue.id !== undefined && credValue.id !== null
            ? String(credValue.id).trim()
            : "";
        const fallbackKey = `${credType}::${name}`;
        let id = rawId;
        if (!id) {
          id = fallbackIdByKey.get(fallbackKey) ?? `flow_cred_${fallbackCounter++}`;
          fallbackIdByKey.set(fallbackKey, id);
        }
        const key = `${credType}::${id}::${name}`;
        if (!credentialMap.has(key)) {
          credentialMap.set(key, { id, name, type: credType });
        }
      }
    }

    // 2. Community Nodes
    if (nodeType && !isBuiltInNodeType(nodeType)) {
      const packageName = extractNpmPackageName(nodeType);
      const key = `${nodeType}::${packageName}`;
      if (!communityNodeMap.has(key)) {
        communityNodeMap.set(key, { nodeType, packageName });
      }
    }

    // 3. Parameters inspection
    if (isRecord(node.parameters)) {
      // 3a. Sub-workflows
      if (nodeType === "n8n-nodes-base.executeWorkflow") {
        const subId = extractSubWorkflowId(node.parameters);
        if (subId) {
          subWorkflowIdSet.add(subId);
        }
      }

      // 3b. $env references & local file paths
      const isFileNode = FILE_NODE_TYPES.has(nodeType);
      walkStrings(node.parameters, (str, paramPath, keyName) => {
        ENV_VAR_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = ENV_VAR_REGEX.exec(str)) !== null) {
          const varName = match[1] ?? match[2];
          if (varName) {
            envVarSet.add(varName);
          }
        }

        if (isFileNode && FILE_PATH_KEYS.has(keyName) && looksLikeHardcodedPath(str)) {
          const fileKey = `${nodeId}::${paramPath}::${str}`;
          if (!seenLocalFiles.has(fileKey)) {
            seenLocalFiles.add(fileKey);
            localFiles.push({
              nodeId,
              nodeName,
              paramPath,
              originalPath: str,
            });
          }
        }
      });
    }
  }

  return {
    workflowName,
    n8nVersionHint,
    credentials: Array.from(credentialMap.values()),
    envVars: Array.from(envVarSet).sort(),
    communityNodes: Array.from(communityNodeMap.values()),
    subWorkflowIds: Array.from(subWorkflowIdSet),
    localFiles,
    warnings: lintPortability(workflowJson),
  };
}

/**
 * Purely clones `workflowJson` and ensures every `node.credentials.<type>`
 * entry has a deterministic non-empty `id` (`flow_cred_<index>` when missing)
 * matching `inspectWorkflow()` so `credentials.json` always binds cleanly.
 */
export function ensureCredentialIds(
  workflowJson: Record<string, unknown>
): Record<string, unknown> {
  const cloned = structuredClone(workflowJson);
  const nodes = Array.isArray(cloned.nodes) ? cloned.nodes : [];
  const fallbackIdByKey = new Map<string, string>();
  let fallbackCounter = 0;

  for (const rawNode of nodes) {
    if (!isRecord(rawNode) || !isRecord(rawNode.credentials)) continue;
    for (const [credType, credValue] of Object.entries(rawNode.credentials)) {
      if (!isRecord(credValue)) continue;
      const name =
        typeof credValue.name === "string" && credValue.name.trim().length > 0
          ? credValue.name
          : credType;
      const rawId =
        credValue.id !== undefined && credValue.id !== null
          ? String(credValue.id).trim()
          : "";
      if (!rawId) {
        const fallbackKey = `${credType}::${name}`;
        const assigned =
          fallbackIdByKey.get(fallbackKey) ?? `flow_cred_${fallbackCounter++}`;
        fallbackIdByKey.set(fallbackKey, assigned);
        credValue.id = assigned;
      }
    }
  }

  return cloned;
}
