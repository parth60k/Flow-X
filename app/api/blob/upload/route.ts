import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_BLOB_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const BUNDLE_PATH_REGEX = /^bundles\/[A-Za-z0-9]{12}\.flow$/;

export async function POST(request: Request): Promise<NextResponse> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      {
        error:
          "Share links require BLOB_READ_WRITE_TOKEN to be configured in Vercel.",
      },
      { status: 503 }
    );
  }

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!BUNDLE_PATH_REGEX.test(pathname)) {
          throw new Error(
            "Invalid upload pathname: expected bundles/<12-char-id>.flow."
          );
        }
        return {
          allowedContentTypes: ["application/octet-stream"],
          maximumSizeInBytes: MAX_BLOB_SIZE_BYTES,
          addRandomSuffix: false,
        };
      },
      onUploadCompleted: async () => {
        // Stateless zero-knowledge endpoint: no plaintext or server persistence.
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to authorize encrypted blob upload.",
      },
      { status: 400 }
    );
  }
}
