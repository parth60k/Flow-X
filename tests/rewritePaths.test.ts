import { describe, expect, it } from "vitest";
import { rewriteWorkflowPaths } from "@/lib/inspector/rewritePaths";

describe("rewriteWorkflowPaths", () => {
  it("replaces hardcoded paths with FLOW_FILES_DIR expression without mutating input", () => {
    const original = {
      name: "Path Rewrite Fixture",
      nodes: [
        {
          id: "n1",
          type: "n8n-nodes-base.readBinaryFile",
          parameters: {
            filePath: "/Users/alice/data/report.pdf",
          },
        },
        {
          id: "n2",
          type: "n8n-nodes-base.set",
          parameters: {
            note: "Keep unchanged",
            nested: ["/Users/alice/data/report.pdf", "other.txt"],
          },
        },
      ],
    };

    const snapshot = structuredClone(original);
    const rewritten = rewriteWorkflowPaths(original, {
      "/Users/alice/data/report.pdf": "a1b2c3d4_report.pdf",
    });

    // Original object must remain untouched
    expect(original).toEqual(snapshot);

    // Rewritten object must have portable expressions
    const nodes = rewritten.nodes as Array<{
      parameters: { filePath?: string; note?: string; nested?: string[] };
    }>;
    expect(nodes[0].parameters.filePath).toBe(
      "={{$env.FLOW_FILES_DIR}}/a1b2c3d4_report.pdf"
    );
    expect(nodes[1].parameters.note).toBe("Keep unchanged");
    expect(nodes[1].parameters.nested).toEqual([
      "={{$env.FLOW_FILES_DIR}}/a1b2c3d4_report.pdf",
      "other.txt",
    ]);
  });
});
