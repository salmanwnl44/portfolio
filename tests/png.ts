import { deflateSync } from 'node:zlib';

/**
 * A minimal solid-colour PNG encoder, so a test can serve a stand-in image
 * with a *chosen intrinsic size*.
 *
 * Needed because the GitHub repo-preview banners are fetched from
 * opengraph.githubassets.com, which the suite blocks (see tests/fixtures.ts).
 * A 1x1 placeholder would not do: layout shift depends on the intrinsic
 * aspect ratio of the image that lands, so reproducing CLS honestly means
 * serving something that really is 1280x640, which is what GitHub's OG
 * endpoint returns.
 *
 * 8-bit greyscale (colour type 0), one IDAT, no interlacing. No dependency,
 * and deterministic, which matters for a measurement.
 */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = -1;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed), 0);
  return Buffer.concat([length, typed, crc]);
}

export function solidPng(width: number, height: number, grey = 0x44): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // colour type: greyscale
  // 10..12 stay 0: deflate, adaptive filtering, no interlace.

  // One filter byte (0 = None) per scanline, then `width` sample bytes.
  const raw = Buffer.alloc((width + 1) * height, grey);
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
