import { describe, expect, it } from "vitest";
import { inspectWorkflow } from "@/lib/inspector/parseWorkflow";

const REALISTIC_WORKFLOW = {
  name: "Lead Sync & Report",
  meta: { n8nVersion: "1.82.1" },
  nodes: [
    {
      id: "node-1",
      name: "Read Customer CSV",
      type: "n8n-nodes-base.readBinaryFile",
      parameters: {
        filePath: "/Users/alice/Documents/leads.csv",
      },
    },
    {
      id: "node-2",
      name: "Fetch CRM API",
      type: "n8n-nodes-base.httpRequest",
      credentials: {
        httpHeaderAuth: { id: "cred-api-1", name: "CRM API Key" },
      },
      parameters: {
        url: "http://localhost:5432/api/leads",
        headerParameters: {
          parameters: [
            { name: "Authorization", value: "={{$env.CRM_API_TOKEN}}" },
            { name: "X-Workspace", value: "={{$env['CRM_WORKSPACE_ID']}}" },
          ],
        },
      },
    },
    {
      id: "node-3",
      name: "Send Gmail Summary",
      type: "n8n-nodes-base.gmail",
      credentials: {
        gmailOAuth2: { id: "cred-oauth-1", name: "Alice Gmail" },
      },
      parameters: {},
    },
    {
      id: "node-4",
      name: "Custom Slack Helper",
      type: "n8n-nodes-custom-slack.slackHelper",
      parameters: {},
    },
    {
      id: "node-5",
      name: "Run Enrichment Sub-Workflow",
      type: "n8n-nodes-base.executeWorkflow",
      parameters: {
        workflowId: { value: "wf-enrich-999" },
      },
    },
    {
      id: "node-6",
      name: "Archive via Shell",
      type: "n8n-nodes-base.executeCommand",
      parameters: {
        command: "tar -czf archive.tar.gz ./out",
      },
    },
  ],
};

describe("inspectWorkflow & lintPortability", () => {
  it("extracts credentials, env vars, community nodes, sub-workflows, and local files accurately", () => {
    const result = inspectWorkflow(REALISTIC_WORKFLOW);

    expect(result.workflowName).toBe("Lead Sync & Report");
    expect(result.n8nVersionHint).toBe("1.82.1");

    expect(result.credentials).toEqual([
      { id: "cred-api-1", name: "CRM API Key", type: "httpHeaderAuth" },
      { id: "cred-oauth-1", name: "Alice Gmail", type: "gmailOAuth2" },
    ]);

    expect(result.envVars).toEqual(["CRM_API_TOKEN", "CRM_WORKSPACE_ID"]);

    expect(result.communityNodes).toEqual([
      {
        nodeType: "n8n-nodes-custom-slack.slackHelper",
        packageName: "n8n-nodes-custom-slack",
      },
    ]);

    expect(result.subWorkflowIds).toEqual(["wf-enrich-999"]);

    expect(result.localFiles).toEqual([
      {
        nodeId: "node-1",
        nodeName: "Read Customer CSV",
        paramPath: "parameters.filePath",
        originalPath: "/Users/alice/Documents/leads.csv",
      },
    ]);
  });

  it("emits OAUTH2_EXPIRY, LOCALHOST_URL, and OS_SHELL_COMMAND warnings", () => {
    const result = inspectWorkflow(REALISTIC_WORKFLOW);
    const codes = result.warnings.map((w) => w.code);

    expect(codes).toContain("OAUTH2_EXPIRY");
    expect(codes).toContain("LOCALHOST_URL");
    expect(codes).toContain("OS_SHELL_COMMAND");
  });
});
