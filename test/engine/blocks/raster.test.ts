// The size of a JPEG as its header gives it: the walk through its segments finds the frame that a
// decoder finds, in the files cameras and image programs write, and refuses a file that could show
// the two of them different frames.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { rasterSize } from "../../../src/engine/blocks/image/raster.ts";
import { fails } from "./helpers.ts";

const START = [0xff, 0xd8];

/** A segment of `marker` with `body`, its length in front. */
const segment = (marker: number, body: readonly number[]) => {
  const length = body.length + 2;
  return [0xff, marker, length >> 8, length & 255, ...body];
};

/** A start of frame of 640 by 480 pixels, or of other sizes. */
const frame = (marker = 0xc0, width = 640, height = 480) =>
  segment(marker, [
    ...[8, height >> 8, height & 255, width >> 8, width & 255],
    ...[3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
  ]);

const JFIF = segment(0xe0, [...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
/** EXIF with a small picture of its own, as a camera writes it. */
const EXIF = segment(0xe1, [...Buffer.from("Exif\0\0"), ...START, ...frame(0xc0, 160, 120)]);
const PROFILE = segment(0xe2, [...Buffer.from("ICC_PROFILE\0"), 1, 1, 0xff, 0x00]);
const ADOBE = segment(0xee, [...Buffer.from("Adobe"), 0, 100, 0, 0, 0, 0, 1]);
const COMMENT = segment(0xfe, [...Buffer.from("made by hand")]);
const TABLES = [
  ...segment(0xdb, [0, ...Array<number>(64).fill(1)]),
  ...segment(0xc4, [0, 1, ...Array<number>(15).fill(0), 5]),
  ...segment(0xdd, [0, 8]),
];

const sizeOf = (...parts: readonly (readonly number[])[]) =>
  rasterSize(Buffer.from([...START, ...parts.flat(), 0xff, 0xd9]), "image/jpeg", 25_000_000);

suite("the size of a JPEG", () => {
  const files: Record<string, readonly (readonly number[])[]> = {
    "with JFIF": [JFIF, TABLES, frame()],
    "of a camera, with EXIF and a small picture in it": [EXIF, TABLES, frame()],
    "with several application segments and a comment": [
      ...[JFIF, EXIF, PROFILE, PROFILE, ADOBE, COMMENT],
      ...[TABLES, frame()],
    ],
    "in progressive form": [JFIF, TABLES, frame(0xc2)],
    "with arithmetic coding": [JFIF, segment(0xcc, [0, 0x10]), frame(0xc9)],
    "with fill bytes before its markers": [[0xff], JFIF, [0xff, 0xff, 0xff], frame()],
    "with markers that stand alone": [[0xff, 0x01], JFIF, [0xff, 0xd0, 0xff, 0xd7], frame()],
  };
  for (const [name, parts] of Object.entries(files)) {
    test(`${name} is its frame's`, () => {
      assert.deepEqual(sizeOf(...parts), { width: 640, height: 480 });
    });
  }

  test("is the first frame's: a decoder fails at a second one", () => {
    assert.deepEqual(sizeOf(frame(), frame(0xc0, 20_000, 20_000)), { width: 640, height: 480 });
  });
});

suite("a JPEG whose frame a decoder could find elsewhere", () => {
  const small = frame(0xc0, 1, 1);
  const files: Record<string, readonly (readonly number[])[]> = {
    // a decoder drops FF 00 and what follows, up to the next marker
    "a zero after FF, read as a segment": [segment(0x00, frame()), small],
    "a zero after fill bytes": [[0xff, 0xff], segment(0x00, frame()), small],
    "bytes between two segments": [JFIF, [0x00, 0x00], small],
    "a second start of image": [START, small],
    "a reserved marker": [segment(0x02, frame()), small],
    "a marker of the JPEG extensions": [segment(0xf0, frame()), small],
    "a marker of the hierarchical mode": [segment(0xde, frame()), small],
  };
  for (const [name, parts] of Object.entries(files)) {
    test(`is refused: ${name}`, () => {
      fails(() => sizeOf(...parts), "block-image", "/content");
    });
  }
});
