import type { MessengerSenderOptions } from "./sender";

// Messenger's User Profile API: a Page may look up the name and profile picture of a person who
// messaged it (GET /{PSID}?fields=...), with the Page token. Needs the pages_messaging permission;
// without it Meta answers with an error, which the caller records and simply waits out.
// (WhatsApp's Cloud API has nothing like this: no customer profile pictures there.)

export interface MessengerProfile {
  name: string | null;
  pictureUrl: string | null;
}

export class MessengerProfileError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MessengerProfileError";
  }
}

const TIMEOUT_MS = 15_000;

export async function fetchMessengerProfile(input: { psid: string; accessToken: string }, opts: MessengerSenderOptions = {}): Promise<MessengerProfile> {
  const version = opts.graphVersion ?? process.env.META_GRAPH_VERSION ?? "v23.0";
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(input.psid)}?fields=first_name,last_name,name,profile_pic`;
  // The token goes in the header, never the URL (it must not reach logs or error messages).
  const res = await (opts.fetchImpl ?? fetch)(url, { headers: { Authorization: `Bearer ${input.accessToken}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = ((await res.json().catch(() => undefined)) ?? {}) as Record<string, unknown> & { error?: { message?: string } };
  if (!res.ok) throw new MessengerProfileError(body.error?.message ?? `Messenger profile lookup failed with HTTP ${res.status}`, res.status);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const name = str(body.name) ?? ([str(body.first_name), str(body.last_name)].filter(Boolean).join(" ") || null);
  const pic = str(body.profile_pic);
  return { name: name ? name.slice(0, 120) : null, pictureUrl: pic && /^https:\/\//.test(pic) ? pic : null };
}
