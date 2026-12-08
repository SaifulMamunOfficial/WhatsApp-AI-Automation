// Chrome and Edge record voice as WebM/Opus (MediaRecorder), but WhatsApp only accepts voice as
// Ogg/Opus. Both are the same Opus audio in a different box, so this copies the packets from the WebM
// container into an Ogg one (RFC 7845) without decoding: fast, no native ffmpeg needed on the server.
//
// Handles what MediaRecorder writes: one Opus track, SimpleBlocks (or BlockGroups) without lacing,
// Segment/Cluster elements of unknown size. Anything else throws, and the caller reports it.

export class WebmOpusError extends Error {}

const ID = {
  Segment: 0x18538067,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  Audio: 0xe1,
  Cluster: 0x1f43b675,
  BlockGroup: 0xa0,
  TrackNumber: 0xd7,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  Channels: 0x9f,
  SimpleBlock: 0xa3,
  Block: 0xa1,
} as const;

/** Elements we step into rather than over (their size may be "unknown" in a live recording). */
const MASTERS: ReadonlySet<number> = new Set([ID.Segment, ID.Tracks, ID.TrackEntry, ID.Audio, ID.Cluster, ID.BlockGroup]);

function readVint(b: Uint8Array, pos: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } {
  const first = b[pos];
  if (first === undefined || first === 0) throw new WebmOpusError("bad EBML length");
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  if (length > 8 || pos + length > b.length) throw new WebmOpusError("bad EBML length");
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    value = value * 256 + b[pos + i];
    if (b[pos + i] !== 0xff) allOnes = false;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

interface Track {
  number?: number;
  codec?: string;
  codecPrivate?: Uint8Array;
  channels?: number;
}

/** Splits a WebM file into the Opus header and the Opus packets of its (first) Opus track. */
export function demuxWebmOpus(b: Uint8Array): { head: Uint8Array; packets: Uint8Array[] } {
  const tracks: Track[] = [];
  let track: Track | undefined;
  const frames: { track: number; data: Uint8Array }[] = [];

  let pos = 0;
  while (pos < b.length) {
    const id = readVint(b, pos, true);
    const size = readVint(b, pos + id.length, false);
    const start = pos + id.length + size.length;
    if (MASTERS.has(id.value)) {
      if (id.value === ID.TrackEntry) tracks.push((track = {}));
      pos = start; // step inside; works for known and unknown sizes alike
      continue;
    }
    if (size.unknown) throw new WebmOpusError("unknown-size element");
    const end = start + size.value;
    if (end > b.length) break; // truncated tail (a recording cut short): keep what we have
    const data = b.subarray(start, end);

    if (track && id.value === ID.TrackNumber) track.number = uint(data);
    else if (track && id.value === ID.CodecID) track.codec = new TextDecoder().decode(data);
    else if (track && id.value === ID.CodecPrivate) track.codecPrivate = data;
    else if (track && id.value === ID.Channels) track.channels = uint(data);
    else if (id.value === ID.SimpleBlock || id.value === ID.Block) {
      const tn = readVint(data, 0, false);
      const flags = data[tn.length + 2];
      if ((flags >> 1) & 3) throw new WebmOpusError("laced blocks are not supported");
      frames.push({ track: tn.value, data: data.subarray(tn.length + 3) });
    }
    pos = end;
  }

  const opus = tracks.find((t) => t.codec === "A_OPUS");
  if (!opus || opus.number === undefined) throw new WebmOpusError("no Opus audio track");
  const packets = frames.filter((f) => f.track === opus.number && f.data.length > 0).map((f) => f.data);
  if (packets.length === 0) throw new WebmOpusError("no audio");
  const head = isOpusHead(opus.codecPrivate) ? opus.codecPrivate : defaultOpusHead(opus.channels ?? 1);
  return { head, packets };
}

function uint(d: Uint8Array): number {
  let v = 0;
  for (const x of d) v = v * 256 + x;
  return v;
}

const ascii = (s: string) => new TextEncoder().encode(s);
const isOpusHead = (d?: Uint8Array): d is Uint8Array => !!d && d.length >= 19 && new TextDecoder().decode(d.subarray(0, 8)) === "OpusHead";

function defaultOpusHead(channels: number): Uint8Array {
  const h = new Uint8Array(19);
  h.set(ascii("OpusHead"));
  const v = new DataView(h.buffer);
  h[8] = 1; // version
  h[9] = channels;
  v.setUint16(10, 3840, true); // pre-skip (libopus default, 80 ms)
  v.setUint32(12, 48000, true); // original input rate (informational)
  return h;
}

/** Number of 48 kHz samples in an Opus packet (RFC 6716 §3.1). */
export function opusPacketSamples(p: Uint8Array): number {
  const toc = p[0];
  const config = toc >> 3;
  const frame = config < 12 ? [480, 960, 1920, 2880][config & 3] : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3];
  const code = toc & 3;
  const count = code === 0 ? 1 : code < 3 ? 2 : (p[1] ?? 0) & 0x3f;
  return frame * count;
}

// ---- Ogg writer --------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();

function crc32(d: Uint8Array): number {
  let c = 0;
  for (const x of d) c = ((c << 8) ^ CRC_TABLE[((c >>> 24) ^ x) & 0xff]) >>> 0;
  return c;
}

function oggPage(packets: Uint8Array[], granule: number, serial: number, seq: number, flags: number): Uint8Array {
  const lacing: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n);
  }
  const bodyLen = packets.reduce((s, p) => s + p.length, 0);
  const page = new Uint8Array(27 + lacing.length + bodyLen);
  const v = new DataView(page.buffer);
  page.set(ascii("OggS"));
  page[5] = flags;
  v.setBigUint64(6, BigInt(granule), true);
  v.setUint32(14, serial, true);
  v.setUint32(18, seq, true);
  page[26] = lacing.length;
  page.set(lacing, 27);
  let off = 27 + lacing.length;
  for (const p of packets) {
    page.set(p, off);
    off += p.length;
  }
  v.setUint32(22, crc32(page), true);
  return page;
}

/** Wraps Opus packets in an Ogg Opus file. */
export function muxOggOpus(head: Uint8Array, packets: Uint8Array[], serial = 0x5a1b0c4d): Uint8Array {
  const vendor = ascii("saimum-crm");
  const tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set(ascii("OpusTags"));
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12); // then a zero comment count (already 0)

  const pages: Uint8Array[] = [oggPage([head], 0, serial, 0, 0x02), oggPage([tags], 0, serial, 1, 0)];
  let seq = 2;
  let granule = 0;
  let batch: Uint8Array[] = [];
  let segments = 0;
  let bytes = 0;
  const flush = (last: boolean) => {
    pages.push(oggPage(batch, granule, serial, seq++, last ? 0x04 : 0));
    batch = [];
    segments = 0;
    bytes = 0;
  };
  packets.forEach((p, i) => {
    const segs = Math.floor(p.length / 255) + 1;
    if (batch.length && (segments + segs > 255 || bytes + p.length > 4096)) flush(false);
    batch.push(p);
    segments += segs;
    bytes += p.length;
    granule += opusPacketSamples(p);
    if (i === packets.length - 1) flush(true);
  });

  const out = new Uint8Array(pages.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of pages) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function webmOpusToOgg(webm: Uint8Array): Uint8Array {
  const { head, packets } = demuxWebmOpus(webm);
  return muxOggOpus(head, packets);
}
