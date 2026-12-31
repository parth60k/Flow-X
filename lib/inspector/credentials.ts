import { z } from "zod";

export interface DiscoveredCredential {
  id: string;
  name: string;
  type: string;
}

export interface N8nCredentialRecord {
  id: string;
  name: string;
  type: string;
  data: Record<string, unknown>;
}

export interface CredentialFieldSpec {
  key: string;
  label: string;
  secret?: boolean;
  type?: "text" | "password" | "number" | "boolean";
  placeholder?: string;
  defaultValue?: string | number | boolean;
}

export const n8nCredentialRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.string().min(1),
  data: z.record(z.string(), z.unknown()),
});

export const n8nCredentialsArraySchema = z.array(n8nCredentialRecordSchema);

const exportedCredentialEntrySchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  name: z.string().min(1),
  type: z.string().min(1),
  data: z.record(z.string(), z.unknown()),
});

const API_KEY_TYPES = new Set([
  "openAiApi",
  "anthropicApi",
  "googlePalmApi",
  "notionApi",
  "mistralCloudApi",
  "groqApi",
  "deepseekApi",
]);

const ACCESS_TOKEN_TYPES = new Set([
  "telegramApi",
  "slackApi",
  "githubApi",
  "discordBotApi",
]);

/**
 * Returns the exact n8n credential `data` field schema for common credential
 * types, falling back to `apiKey` for unrecognized types.
 */
export function getCredentialFields(type: string): CredentialFieldSpec[] {
  if (API_KEY_TYPES.has(type)) {
    return [
      {
        key: "apiKey",
        label: "API Key",
        secret: true,
        placeholder: "sk-...",
      },
    ];
  }

  if (ACCESS_TOKEN_TYPES.has(type)) {
    return [
      {
        key: "accessToken",
        label: "Access Token",
        secret: true,
        placeholder: "Paste access token",
      },
    ];
  }

  if (type === "httpHeaderAuth") {
    return [
      {
        key: "name",
        label: "Header Name",
        placeholder: "Authorization",
      },
      {
        key: "value",
        label: "Header Value",
        secret: true,
        placeholder: "Bearer ...",
      },
    ];
  }

  if (type === "httpQueryAuth") {
    return [
      {
        key: "name",
        label: "Query Parameter Name",
        placeholder: "api_key",
      },
      {
        key: "value",
        label: "Value",
        secret: true,
        placeholder: "Secret value",
      },
    ];
  }

  if (type === "httpBasicAuth") {
    return [
      {
        key: "user",
        label: "Username",
        placeholder: "username",
      },
      {
        key: "password",
        label: "Password",
        secret: true,
        placeholder: "password",
      },
    ];
  }

  if (type === "httpBearerAuth" || type === "bearerAuth") {
    return [
      {
        key: "token",
        label: "Bearer Token",
        secret: true,
        placeholder: "Bearer token value",
      },
    ];
  }

  if (type === "smtp") {
    return [
      {
        key: "user",
        label: "Email / Username",
        type: "text",
        placeholder: "you@gmail.com",
      },
      {
        key: "password",
        label: "Password / App Password",
        type: "password",
        secret: true,
        placeholder: "16-character App Password",
      },
      {
        key: "host",
        label: "SMTP Host",
        type: "text",
        placeholder: "smtp.gmail.com",
        defaultValue: "smtp.gmail.com",
      },
      {
        key: "port",
        label: "Port",
        type: "number",
        placeholder: "465",
        defaultValue: 465,
      },
      {
        key: "secure",
        label: "Use SSL/TLS",
        type: "boolean",
        defaultValue: true,
      },
    ];
  }

  return [
    {
      key: "apiKey",
      label: "API Key / Secret",
      secret: true,
      placeholder: "Paste API key or switch to Raw JSON",
    },
  ];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parses an exported n8n credentials JSON payload (either a raw array or
 * `{ credentials: [...] }` as produced by `n8n export:credentials --decrypted`).
 */
export function parseExportedCredentialsFile(
  rawJson: unknown
): N8nCredentialRecord[] {
  let rawEntries: unknown;
  if (Array.isArray(rawJson)) {
    rawEntries = rawJson;
  } else if (isPlainObject(rawJson) && Array.isArray(rawJson.credentials)) {
    rawEntries = rawJson.credentials;
  } else {
    throw new Error(
      "Invalid credentials JSON: expected an array or { credentials: [...] }."
    );
  }

  const parsed = z.array(exportedCredentialEntrySchema).safeParse(rawEntries);
  if (!parsed.success) {
    throw new Error(
      `Invalid credentials.json format: ${parsed.error.issues[0]?.message ?? "entries must include name, type, and data object."}`
    );
  }

  return parsed.data.map((entry, index) => ({
    id:
      entry.id !== undefined && String(entry.id).trim().length > 0
        ? String(entry.id).trim()
        : `imported_cred_${index}`,
    name: entry.name,
    type: entry.type,
    data: entry.data,
  }));
}

function stripEmptyStrings(
  record: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value === "string" && value.trim() === "") {
      continue;
    }
    out[key] = value;
  }
  return out;
}

function coerceManualCredentialData(
  credType: string,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const specs = getCredentialFields(credType);
  const out: Record<string, unknown> = { ...raw };

  for (const spec of specs) {
    let val = out[spec.key];
    const isEmpty =
      val === undefined ||
      val === null ||
      (typeof val === "string" && val.trim() === "");

    if (isEmpty && spec.defaultValue !== undefined) {
      val = spec.defaultValue;
    }

    if (val === undefined || val === null) {
      continue;
    }

    if (spec.type === "number") {
      if (typeof val === "number" && Number.isFinite(val)) {
        out[spec.key] = val;
      } else if (typeof val === "string" && val.trim() !== "") {
        const parsed = Number(val.trim());
        if (Number.isFinite(parsed)) {
          out[spec.key] = parsed;
        }
      }
    } else if (spec.type === "boolean") {
      if (typeof val === "boolean") {
        out[spec.key] = val;
      } else if (typeof val === "string") {
        const normalized = val.trim().toLowerCase();
        if (normalized === "true" || normalized === "1") {
          out[spec.key] = true;
        } else if (normalized === "false" || normalized === "0") {
          out[spec.key] = false;
        }
      }
    } else if (spec.defaultValue !== undefined && isEmpty) {
      out[spec.key] = val;
    }
  }

  return out;
}

/**
 * Builds a schema-validated n8n `credentials.json` import array whose `id` and
 * `name` fields strictly match the workflow node bindings.
 */
export function buildN8nCredentialsArray(
  discovered: DiscoveredCredential[],
  manualInputs: Record<string, Record<string, unknown>>,
  imported?: N8nCredentialRecord[]
): N8nCredentialRecord[] {
  const records: N8nCredentialRecord[] = [];

  for (const cred of discovered) {
    let resolvedData: Record<string, unknown> | undefined;

    if (imported && imported.length > 0) {
      const match =
        imported.find((entry) => entry.id === cred.id) ??
        imported.find(
          (entry) => entry.type === cred.type && entry.name === cred.name
        );
      if (match) {
        resolvedData = match.data;
      }
    }

    if (!resolvedData) {
      const manual =
        manualInputs[cred.id] ?? manualInputs[`${cred.type}:${cred.name}`];
      if (manual) {
        resolvedData = coerceManualCredentialData(cred.type, manual);
      }
    }

    const cleaned = resolvedData ? stripEmptyStrings(resolvedData) : {};
    if (Object.keys(cleaned).length === 0) {
      throw new Error(
        `Missing required credential data for "${cred.name}" (${cred.type}).`
      );
    }

    records.push({
      id: cred.id,
      name: cred.name,
      type: cred.type,
      data: cleaned,
    });
  }

  return n8nCredentialsArraySchema.parse(records);
}
