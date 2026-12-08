import { eq } from "drizzle-orm";
import { z } from "zod";
import { getCurrentUser } from "@/core/auth/session";
import { readMedia } from "@/core/media/storage";
import { db } from "@/db";
import { contactIdentities } from "@/db/schema";

const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

// A customer's stored profile picture (Messenger), by contact identity id. Signed-in staff only.
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Unauthorized", { status: 401 });

  const id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success) return new Response("Not found", { status: 404 });
  const [row] = await db.select({ key: contactIdentities.avatarKey }).from(contactIdentities).where(eq(contactIdentities.id, id.data)).limit(1);
  const mime = row?.key ? MIME[row.key.split(".").pop() ?? ""] : undefined;
  const bytes = row?.key && mime ? await readMedia(row.key) : null;
  if (!bytes || !mime) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(bytes.length),
      "X-Content-Type-Options": "nosniff",
      // The key changes when the picture does (new file), so the browser may keep it for a day.
      "Cache-Control": "private, max-age=86400",
      ETag: `"${row!.key}"`,
    },
  });
}
