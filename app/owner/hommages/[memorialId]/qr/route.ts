import { tributeQrSvg } from "@/lib/memorial/sharing/tribute-qr";
import { tributeQrPng } from "@/lib/memorial/sharing/tribute-qr-png";
import { loadFamilySpace } from "@/lib/owner/load-family-space";
import { qrFileName } from "@/lib/owner/sharing-paths";

/**
 * 09-Q — the QR code files of a published tribute, for its own family.
 *
 * The server decides alone: the session, the ownership, then the access level
 * read in the database for this very request — hiding a button protects
 * nothing. Everything refused gives the same answer. No limit on downloads.
 */
export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const refused = () => new Response(null, { status: 404, headers: PRIVATE });

export async function GET(request: Request, { params }: { params: Promise<{ memorialId: string }> }) {
  const format = new URL(request.url).searchParams.get("format");
  if (format !== "png" && format !== "svg") return refused();

  const { memorialId } = await params;
  const space = await loadFamilySpace();
  const sharing = space.status === "ready" ? space.tributes.find((tribute) => tribute.id === memorialId)?.sharing : undefined;
  if (sharing === undefined || (format === "svg" && !sharing.premium)) return refused();

  const body = format === "svg" ? tributeQrSvg(sharing.publicSlug) : new Uint8Array(await tributeQrPng(sharing.publicSlug));
  return new Response(body, {
    headers: {
      ...PRIVATE,
      "Content-Type": format === "svg" ? "image/svg+xml" : "image/png",
      "Content-Disposition": `attachment; filename="${qrFileName(sharing.publicSlug, format)}"`,
    },
  });
}
