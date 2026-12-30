const PENDING_WORKFLOW_KEY = "flow_pending_workflow_json";
const PENDING_FILENAME_KEY = "flow_pending_workflow_name";

export function savePendingWorkflow(filename: string, rawJson: string): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(PENDING_FILENAME_KEY, filename);
  window.sessionStorage.setItem(PENDING_WORKFLOW_KEY, rawJson);
}

export function loadPendingWorkflow(): {
  filename: string;
  rawJson: string;
} | null {
  if (typeof window === "undefined") return null;
  const rawJson = window.sessionStorage.getItem(PENDING_WORKFLOW_KEY);
  if (!rawJson) return null;
  const filename =
    window.sessionStorage.getItem(PENDING_FILENAME_KEY) ?? "workflow.json";
  return { filename, rawJson };
}

export function clearPendingWorkflow(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(PENDING_WORKFLOW_KEY);
  window.sessionStorage.removeItem(PENDING_FILENAME_KEY);
}
