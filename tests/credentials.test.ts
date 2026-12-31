import { describe, expect, it } from "vitest";
import {
  buildN8nCredentialsArray,
  getCredentialFields,
  parseExportedCredentialsFile,
} from "@/lib/inspector/credentials";
import {
  ensureCredentialIds,
  inspectWorkflow,
} from "@/lib/inspector/parseWorkflow";

describe("n8n credential portability helpers", () => {
  it("maps common credential types to exact n8n data field keys", () => {
    expect(getCredentialFields("openAiApi").map((f) => f.key)).toEqual([
      "apiKey",
    ]);
    expect(getCredentialFields("httpHeaderAuth").map((f) => f.key)).toEqual([
      "name",
      "value",
    ]);
    expect(getCredentialFields("httpBasicAuth").map((f) => f.key)).toEqual([
      "user",
      "password",
    ]);
    expect(getCredentialFields("httpBearerAuth").map((f) => f.key)).toEqual([
      "token",
    ]);
    expect(getCredentialFields("telegramApi").map((f) => f.key)).toEqual([
      "accessToken",
    ]);
    expect(
      getCredentialFields("someCustomUnknownApi").map((f) => f.key)
    ).toEqual(["apiKey"]);
  });

  it("parses raw arrays and { credentials: [...] } and rejects malformed input", () => {
    const sample = [
      {
        id: "abc123",
        name: "My OpenAI",
        type: "openAiApi",
        data: { apiKey: "sk-test" },
      },
    ];
    expect(parseExportedCredentialsFile(sample)).toEqual(sample);
    expect(parseExportedCredentialsFile({ credentials: sample })).toEqual(
      sample
    );
    expect(() => parseExportedCredentialsFile("not-json")).toThrow();
    expect(() =>
      parseExportedCredentialsFile([{ name: "Missing Data" }])
    ).toThrow();
  });

  it("builds exact n8n import arrays and forces matching workflow node IDs", () => {
    const discovered = [
      { id: "wf-openai-1", name: "OpenAI Prod", type: "openAiApi" },
      { id: "wf-hdr-2", name: "Internal Header", type: "httpHeaderAuth" },
    ];

    // Imported credential has a different ID, but matches type + name
    const imported = parseExportedCredentialsFile([
      {
        id: "old-machine-id-999",
        name: "OpenAI Prod",
        type: "openAiApi",
        data: { apiKey: "sk-from-export" },
      },
    ]);

    const result = buildN8nCredentialsArray(
      discovered,
      {
        "wf-hdr-2": { name: "X-API-Key", value: "header-secret", unused: "  " },
      },
      imported
    );

    expect(result).toEqual([
      {
        id: "wf-openai-1", // forced to match workflow node binding
        name: "OpenAI Prod",
        type: "openAiApi",
        data: { apiKey: "sk-from-export" },
      },
      {
        id: "wf-hdr-2",
        name: "Internal Header",
        type: "httpHeaderAuth",
        data: { name: "X-API-Key", value: "header-secret" },
      },
    ]);

    expect(() => buildN8nCredentialsArray(discovered, {})).toThrow(
      /Missing required credential data/
    );
  });

  it("assigns deterministic fallback credential IDs matching workflow nodes", () => {
    const workflow = {
      name: "Missing ID Workflow",
      nodes: [
        {
          id: "n1",
          name: "OpenAI Node",
          type: "n8n-nodes-base.openAi",
          credentials: {
            openAiApi: { name: "Shared OpenAI Key" },
          },
        },
        {
          id: "n2",
          name: "Second OpenAI Node",
          type: "n8n-nodes-base.openAi",
          credentials: {
            openAiApi: { name: "Shared OpenAI Key" },
          },
        },
      ],
    };

    const inspected = inspectWorkflow(workflow);
    expect(inspected.credentials).toEqual([
      { id: "flow_cred_0", name: "Shared OpenAI Key", type: "openAiApi" },
    ]);

    const rewritten = ensureCredentialIds(workflow);
    const nodes = rewritten.nodes as Array<{
      credentials: { openAiApi: { id?: string } };
    }>;
    expect(nodes[0].credentials.openAiApi.id).toBe("flow_cred_0");
    expect(nodes[1].credentials.openAiApi.id).toBe("flow_cred_0");
    // Original object remains unmutated
    expect(
      (workflow.nodes[0].credentials.openAiApi as { id?: string }).id
    ).toBeUndefined();
  });

  it("supports first-class smtp credentials with typed number/boolean coercion and defaults", () => {
    const fields = getCredentialFields("smtp");
    expect(fields.map((f) => f.key)).toEqual([
      "user",
      "password",
      "host",
      "port",
      "secure",
    ]);
    expect(fields.find((f) => f.key === "host")?.defaultValue).toBe(
      "smtp.gmail.com"
    );
    expect(fields.find((f) => f.key === "port")?.defaultValue).toBe(465);
    expect(fields.find((f) => f.key === "port")?.type).toBe("number");
    expect(fields.find((f) => f.key === "secure")?.defaultValue).toBe(true);
    expect(fields.find((f) => f.key === "secure")?.type).toBe("boolean");

    const discovered = [{ id: "smtp-1", name: "Gmail SMTP", type: "smtp" }];

    // Defaults applied and string inputs coerced to number/boolean
    const withDefaults = buildN8nCredentialsArray(discovered, {
      "smtp-1": {
        user: "you@gmail.com",
        password: "abcd efgh ijkl mnop",
        port: "465",
        secure: "true",
      },
    });
    expect(withDefaults).toEqual([
      {
        id: "smtp-1",
        name: "Gmail SMTP",
        type: "smtp",
        data: {
          user: "you@gmail.com",
          password: "abcd efgh ijkl mnop",
          host: "smtp.gmail.com",
          port: 465,
          secure: true,
        },
      },
    ]);

    // Explicitly toggling secure off preserves boolean false
    const insecure = buildN8nCredentialsArray(discovered, {
      "smtp-1": {
        user: "you@example.com",
        password: "secret",
        host: "smtp.example.com",
        port: "587",
        secure: "false",
      },
    });
    expect(insecure[0].data).toEqual({
      user: "you@example.com",
      password: "secret",
      host: "smtp.example.com",
      port: 587,
      secure: false,
    });
  });
});
