// The image requests the capacity measurement sends (scripts/capacity.ts, #181): reports of PNG
// pictures that cost memory either by their pixels or by their bytes, to measure the image pixel
// and image byte budgets in the container. Each picture differs from the others, so nothing in
// Chromium can share their decoded pixels.
import { crc32, deflateSync } from "node:zlib";

/** A PNG chunk: length, type, data and the CRC of type and data. */
function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** An RGB PNG of `side` by `side` pixels whose bytes `pixel` gives, row by row. */
function png(side: number, pixel: (offset: number) => number, level: number): Buffer {
  const row = 1 + side * 3;
  const raw = Buffer.alloc(row * side);
  for (let y = 0; y < side; y += 1) {
    // each row starts with filter type 0, none
    for (let x = 1; x < row; x += 1) raw[y * row + x] = pixel(y * side * 3 + x - 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * A picture of `side` by `side` pixels that compresses well: a colour ramp, shifted by `index`, so
 * its file is small and only its pixels cost memory.
 */
export function rampPicture(side: number, index: number): Buffer {
  return png(side, (offset) => (Math.floor(offset / 3 / side) + offset * (index + 1)) & 0xff, 6);
}

/**
 * A picture of `side` by `side` pixels of noise that does not compress, seeded by `index`, so its
 * file is about three bytes per pixel and its bytes cost memory of their own.
 */
export function noisePicture(side: number, index: number): Buffer {
  let state = (index + 1) * 0x9e3779b1;
  return png(
    side,
    () => {
      // xorshift32: the same noise on every run, different for each picture
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return state & 0xff;
    },
    0,
  );
}

/** A render request that places `pictures` as image blocks, one after the other. */
export function picturesRequest(pictures: Buffer[]): object {
  return {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Capacity measurement",
      sections: [
        {
          blocks: pictures.map((picture, index) => ({
            type: "image",
            mediaType: "image/png",
            content: picture.toString("base64"),
            alt: `Picture ${String(index + 1)}`,
          })),
        },
      ],
    },
  };
}

/** A render request of `count` pictures of 25 million pixels each, the limit of one image. */
export function pixelsRequest(count: number): object {
  return picturesRequest(Array.from({ length: count }, (_, index) => rampPicture(5000, index)));
}

/** A render request of `count` pictures of noise of about 2 MiB each, under a million pixels. */
export function bytesRequest(count: number): object {
  return picturesRequest(Array.from({ length: count }, (_, index) => noisePicture(830, index)));
}
