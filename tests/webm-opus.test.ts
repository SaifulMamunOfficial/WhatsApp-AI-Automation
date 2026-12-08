import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WebmOpusError, demuxWebmOpus, muxOggOpus, opusPacketSamples, webmOpusToOgg } from "@/core/media/webm-opus";

// 1 s, 440 Hz, mono Opus made by ffmpeg in live mode: the Segment has an "unknown" size, as in a
// browser's MediaRecorder recording.
const webm = new Uint8Array(readFileSync(join(__dirname, "fixtures", "audio", "tone-1s.webm")));

/** Splits an Ogg file into its pages and checks each page's CRC. */
function oggPages(b: Uint8Array) {
  const pages: { flags: number; granule: bigint; seq: number; body: Uint8Array }[] = [];
  let pos = 0;
  while (pos < b.length) {
    expect(new TextDecoder().decode(b.subarray(pos, pos + 4))).toBe("OggS");
    const v = new DataView(b.buffer, b.byteOffset + pos);
    const nseg = b[pos + 26];
    const lacing = b.subarray(pos + 27, pos + 27 + nseg);
    const bodyLen = lacing.reduce((s, x) => s + x, 0);
    const end = pos + 27 + nseg + bodyLen;
    const page = b.slice(pos, end);
    const crc = new DataView(page.buffer).getUint32(22, true);
    page.fill(0, 22, 26);
    expect(crc32(page)).toBe(crc);
    pages.push({ flags: b[pos + 5], granule: v.getBigUint64(6, true), seq: v.getUint32(18, true), body: b.subarray(pos + 27 + nseg, end) });
    pos = end;
  }
  return pages;
}

function crc32(d: Uint8Array) {
  let c = 0;
  for (const x of d) {
    c ^= x << 24;
    for (let j = 0; j < 8; j++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    c >>>= 0;
  }
  return c;
}

describe("WebM/Opus to Ogg/Opus (voice messages)", () => {
  it("reads the Opus header and packets from an unknown-size (live) WebM", () => {
    const { head, packets } = demuxWebmOpus(webm);
    expect(new TextDecoder().decode(head.subarray(0, 8))).toBe("OpusHead");
    expect(head[9]).toBe(1); // mono
    const samples = packets.reduce((s, p) => s + opusPacketSamples(p), 0);
    expect(samples / 48000).toBeGreaterThan(0.95);
    expect(samples / 48000).toBeLessThan(1.2);
  });

  it("writes a valid Ogg Opus file: head page, tags page, audio pages, EOS and growing granule", () => {
    const pages = oggPages(webmOpusToOgg(webm));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    expect(pages[0].flags).toBe(0x02); // beginning of stream
    expect(new TextDecoder().decode(pages[0].body.subarray(0, 8))).toBe("OpusHead");
    expect(new TextDecoder().decode(pages[1].body.subarray(0, 8))).toBe("OpusTags");
    expect(pages.map((p) => p.seq)).toEqual(pages.map((_, i) => i));
    expect(pages.at(-1)!.flags & 0x04).toBe(0x04); // end of stream
    const granules = pages.slice(2).map((p) => Number(p.granule));
    expect([...granules].sort((a, b) => a - b)).toEqual(granules);
    expect(granules.at(-1)! / 48000).toBeGreaterThan(0.95);
  });

  it("converts a real Chrome MediaRecorder recording (1.2 s, unknown-size clusters)", () => {
    const chrome = new Uint8Array(readFileSync(join(__dirname, "fixtures", "audio", "chrome-recorder.webm")));
    const pages = oggPages(webmOpusToOgg(chrome));
    expect(pages[0].flags).toBe(0x02);
    expect(pages.at(-1)!.flags & 0x04).toBe(0x04);
    expect(Number(pages.at(-1)!.granule) / 48000).toBeCloseTo(1.2, 1);
  });

  it("splits long recordings across several pages", () => {
    const head = demuxWebmOpus(webm).head;
    const packet = new Uint8Array(300).fill(1);
    packet[0] = 9 << 3; // SILK wideband 20 ms, one frame
    const pages = oggPages(muxOggOpus(head, Array.from({ length: 100 }, () => packet)));
    expect(pages.length).toBeGreaterThan(5);
    expect(Number(pages.at(-1)!.granule)).toBe(100 * 960);
  });

  it("counts Opus samples from the TOC byte", () => {
    expect(opusPacketSamples(Uint8Array.of(9 << 3))).toBe(960); // SILK wideband 20 ms
    expect(opusPacketSamples(Uint8Array.of((31 << 3) | 1))).toBe(1920); // CELT 20 ms, two frames
    expect(opusPacketSamples(Uint8Array.of((31 << 3) | 3, 3))).toBe(2880); // CELT 20 ms, code 3 x3
  });

  it("refuses files that are not WebM Opus", () => {
    expect(() => webmOpusToOgg(new TextEncoder().encode("not a webm"))).toThrow(WebmOpusError);
    expect(() => webmOpusToOgg(webm.subarray(0, 40))).toThrow(WebmOpusError);
  });
});
