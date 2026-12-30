import { list } from "@vercel/blob";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const VALID_ID_REGEX = /^[A-Za-z0-9_-]{6,64}$/;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      {
        error:
          "Share links require BLOB_READ_WRITE_TOKEN to be configured in Vercel.",
      },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  if (!id || !VALID_ID_REGEX.test(id)) {
    return NextResponse.json(
      { error: "Invalid bundle identifier." },
      { status: 400 }
    );
  }

  const expectedPathname = `bundles/${id}.flow`;

  try {
    const { blobs } = await list({ prefix: expectedPathname, limit: 1 });
    const match = blobs.find((blob) => blob.pathname === expectedPathname);
    if (!match) {
      return NextResponse.json(
        { error: "Encrypted bundle not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      url: match.url,
      size: match.size,
      uploadedAt: match.uploadedAt.toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to look up encrypted bundle.",
      },
      { status: 500 }
    );
  }
}
