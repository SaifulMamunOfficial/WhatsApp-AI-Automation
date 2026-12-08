import { looksLike } from "@/core/media/download";
import { saveMedia } from "@/core/media/storage";
import type { KeywordMedia } from "./config";

// A picture or video an admin attaches to a keyword reply. Checked here (type by content, size
// within WhatsApp's limits), then kept in MEDIA_DIR; the rule stores only the key.

export const MAX_KEYWORD_IMAGE_BYTES = 5 * 1024 * 1024; // WhatsApp: images up to 5 MB
export const MAX_KEYWORD_VIDEO_BYTES = 16 * 1024 * 1024; // WhatsApp: video up to 16 MB

const EXT = { "image/jpeg": "jpg", "image/png": "png", "video/mp4": "mp4" } as const;
type Mime = keyof typeof EXT;

export interface UploadedFile {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}

const PROBLEMS = {
  type: "শুধু JPEG/PNG ছবি বা MP4 ভিডিও দেওয়া যায়।",
  empty: "ফাইল খালি।",
  video: "ভিডিও ১৬ MB-এর বেশি হতে পারবে না।",
  image: "ছবি ৫ MB-এর বেশি হতে পারবে না।",
  mismatch: "ফাইলটা আসলে ছবি/ভিডিও নয় বা ধরন মিলছে না।",
} as const;

/** Messages the automation page may show from its URL (anything else there is ignored). */
export const KEYWORD_FORM_ERRORS: string[] = [...Object.values(PROBLEMS), "কমপক্ষে একটি keyword ও একটি উত্তর দিন (উত্তর সর্বোচ্চ ১০০০ অক্ষর)।", "নিয়ম পাওয়া যায়নি।"];

/** What is wrong with the file, or null. */
export function keywordFileProblem(file: UploadedFile): string | null {
  if (!(file.mimeType in EXT)) return PROBLEMS.type;
  if (file.bytes.byteLength === 0) return PROBLEMS.empty;
  const video = file.mimeType === "video/mp4";
  if (file.bytes.byteLength > (video ? MAX_KEYWORD_VIDEO_BYTES : MAX_KEYWORD_IMAGE_BYTES)) return video ? PROBLEMS.video : PROBLEMS.image;
  if (!looksLike(file.mimeType, file.bytes)) return PROBLEMS.mismatch;
  return null;
}

export async function storeKeywordFile(file: UploadedFile, dir?: string): Promise<{ ok: true; media: KeywordMedia } | { ok: false; error: string }> {
  const problem = keywordFileProblem(file);
  if (problem) return { ok: false, error: problem };
  const mimeType = file.mimeType as Mime;
  const storageKey = await saveMedia(file.bytes, EXT[mimeType], dir);
  const fileName = (file.fileName || `file.${EXT[mimeType]}`).replace(/[^\w.\- ]+/g, "_").slice(0, 120) || `file.${EXT[mimeType]}`;
  return { ok: true, media: { storageKey, mimeType, fileName, sizeBytes: file.bytes.byteLength } };
}
