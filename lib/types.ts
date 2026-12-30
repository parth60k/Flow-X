import { z } from "zod";

export const WarningSeveritySchema = z.enum(["warning", "error"]);
export const WarningCodeSchema = z.enum([
  "OAUTH2_EXPIRY",
  "LOCALHOST_URL",
  "OS_SHELL_COMMAND",
]);

export const PortabilityWarningSchema = z.object({
  severity: WarningSeveritySchema,
  code: WarningCodeSchema,
  nodeName: z.string(),
  message: z.string(),
});

export const CredentialRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
});

export const CommunityNodeRefSchema = z.object({
  nodeType: z.string(),
  packageName: z.string(),
});

export const LocalFileRefSchema = z.object({
  nodeId: z.string(),
  nodeName: z.string(),
  paramPath: z.string(),
  originalPath: z.string(),
});

export const WorkflowInspectionResultSchema = z.object({
  workflowName: z.string(),
  n8nVersionHint: z.string().nullable(),
  credentials: z.array(CredentialRefSchema),
  envVars: z.array(z.string()),
  communityNodes: z.array(CommunityNodeRefSchema),
  subWorkflowIds: z.array(z.string()),
  localFiles: z.array(LocalFileRefSchema),
  warnings: z.array(PortabilityWarningSchema),
});

export const ManifestFileEntrySchema = z.object({
  bundlePath: z.string(),
  originalPath: z.string(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/i, "Invalid SHA-256 hex digest"),
});

export const FlowManifestSchema = z.object({
  schemaVersion: z.literal(1),
  createdAt: z.string().min(1),
  workflowName: z.string().min(1),
  n8nVersion: z.string().min(1),
  nodeVersion: z.string().min(1),
  communityPackages: z.record(z.string(), z.string()),
  envKeys: z.array(z.string()),
  files: z.array(ManifestFileEntrySchema),
  warnings: z.array(PortabilityWarningSchema),
});

export type WarningSeverity = z.infer<typeof WarningSeveritySchema>;
export type WarningCode = z.infer<typeof WarningCodeSchema>;
export type PortabilityWarning = z.infer<typeof PortabilityWarningSchema>;
export type CredentialRef = z.infer<typeof CredentialRefSchema>;
export type CommunityNodeRef = z.infer<typeof CommunityNodeRefSchema>;
export type LocalFileRef = z.infer<typeof LocalFileRefSchema>;
export type WorkflowInspectionResult = z.infer<
  typeof WorkflowInspectionResultSchema
>;
export type ManifestFileEntry = z.infer<typeof ManifestFileEntrySchema>;
export type FlowManifest = z.infer<typeof FlowManifestSchema>;

export interface N8nNodeLike {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  typeVersion?: unknown;
  parameters?: unknown;
  credentials?: unknown;
  [key: string]: unknown;
}

export interface N8nWorkflowLike {
  name?: unknown;
  nodes?: unknown;
  connections?: unknown;
  settings?: unknown;
  meta?: unknown;
  versionId?: unknown;
  [key: string]: unknown;
}
