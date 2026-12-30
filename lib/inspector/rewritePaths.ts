function deepCloneAndReplace(
  value: unknown,
  fileMap: Record<string, string>
): unknown {
  if (typeof value === "string") {
    if (Object.prototype.hasOwnProperty.call(fileMap, value)) {
      return `={{$env.FLOW_FILES_DIR}}/${fileMap[value]}`;
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => deepCloneAndReplace(item, fileMap));
  }

  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = deepCloneAndReplace(entry, fileMap);
    }
    return out;
  }

  return value;
}

/**
 * Purely deep-clones `workflowJson` and replaces any string matching a key in
 * `fileMap` (originalPath -> bundleFileName) with:
 *   `={{$env.FLOW_FILES_DIR}}/<bundleFileName>`
 *
 * Does not mutate `workflowJson`.
 */
export function rewriteWorkflowPaths(
  workflowJson: Record<string, unknown>,
  fileMap: Record<string, string>
): Record<string, unknown> {
  return deepCloneAndReplace(workflowJson, fileMap) as Record<string, unknown>;
}
