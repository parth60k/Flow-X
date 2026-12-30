import type { N8nNodeLike, PortabilityWarning } from "@/lib/types";

const LOCALHOST_URL_REGEX = /https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectStrings(
  value: unknown,
  visitor: (str: string, path: string) => void,
  path = "parameters"
): void {
  if (typeof value === "string") {
    visitor(value, path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectStrings(item, visitor, `${path}[${index}]`);
    });
    return;
  }
  if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      collectStrings(entry, visitor, `${path}.${key}`);
    }
  }
}

export function lintPortability(workflowJson: unknown): PortabilityWarning[] {
  if (!isRecord(workflowJson) || !Array.isArray(workflowJson.nodes)) {
    return [];
  }

  const warnings: PortabilityWarning[] = [];
  const seen = new Set<string>();

  const pushUnique = (warning: PortabilityWarning) => {
    const key = `${warning.code}::${warning.nodeName}::${warning.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      warnings.push(warning);
    }
  };

  for (const rawNode of workflowJson.nodes) {
    if (!isRecord(rawNode)) continue;
    const node = rawNode as N8nNodeLike;
    const nodeName =
      typeof node.name === "string" && node.name.trim().length > 0
        ? node.name
        : typeof node.id === "string"
          ? node.id
          : "Unnamed Node";
    const nodeType = typeof node.type === "string" ? node.type : "";

    // 1. OS_SHELL_COMMAND
    if (nodeType === "n8n-nodes-base.executeCommand") {
      pushUnique({
        severity: "warning",
        code: "OS_SHELL_COMMAND",
        nodeName,
        message:
          "Uses Execute Command node. Shell commands may fail or behave differently across macOS, Linux, and Windows.",
      });
    }

    // 2. OAUTH2_EXPIRY
    if (isRecord(node.credentials)) {
      for (const credType of Object.keys(node.credentials)) {
        if (credType.toLowerCase().includes("oauth2")) {
          pushUnique({
            severity: "warning",
            code: "OAUTH2_EXPIRY",
            nodeName,
            message: `Uses OAuth2 credential (${credType}). Access/refresh tokens may expire and require re-authorization on the target machine.`,
          });
        }
      }
    }

    // 3. LOCALHOST_URL
    if (node.parameters !== undefined) {
      collectStrings(node.parameters, (str, paramPath) => {
        const match = str.match(LOCALHOST_URL_REGEX);
        if (match) {
          pushUnique({
            severity: "warning",
            code: "LOCALHOST_URL",
            nodeName,
            message: `Parameter "${paramPath}" references ${match[0]}. Verify this local service is reachable on the target machine.`,
          });
        }
      });
    }
  }

  return warnings;
}
