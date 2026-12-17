// What an inflated object or cross-reference stream declares, checked against what it holds before
// its content is read (read.ts). Both declare counts the reading follows one by one: the objects of
// an object stream with their offsets, the entries of a cross-reference stream. So each count must
// fit the stream's own bytes, and an object is read from its own part of the stream alone: reading
// costs no more than the stream's size, which inflate.ts bounds.
import {
  PDFArray,
  PDFName,
  PDFNumber,
  PDFObjectParser,
  PDFRawStream,
  PDFRef,
} from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { StreamRefusal } from "./inflate.ts";

/** The whole number `value` is, if it is one of at least 0, else undefined. */
const count = (value: unknown): number | undefined =>
  value instanceof PDFNumber && Number.isSafeInteger(value.asNumber()) && value.asNumber() >= 0
    ? value.asNumber()
    : undefined;

/** The sum of `values`, undefined when one of them is. */
const sum = (values: (number | undefined)[]): number | undefined =>
  values.reduce<number | undefined>(
    (total, one) => (total === undefined || one === undefined ? undefined : total + one),
    0,
  );

/**
 * The number of entries an inflated cross-reference stream declares. Throws a StreamRefusal when
 * they are more than `room`, or more than its content holds.
 */
export function xrefEntries(stream: PDFRawStream, room: number): number {
  const { dict } = stream;
  const wholeNumbers = (array: PDFArray) =>
    array.asArray().map((entry) => count(dict.context.lookup(entry)));
  const index = dict.lookup(PDFName.of("Index"));
  const widths = dict.lookup(PDFName.of("W"));
  const entries = sum(
    index instanceof PDFArray
      ? wholeNumbers(index).filter((_, at) => at % 2 === 1)
      : [count(dict.lookup(PDFName.of("Size")))],
  );
  const width = widths instanceof PDFArray ? sum(wholeNumbers(widths)) : undefined;
  if (entries === undefined || width === undefined) {
    throw new StreamRefusal("a cross-reference stream without whole numbers for its entries");
  }
  if (entries > room) {
    throw new StreamRefusal("cross-reference streams of more entries than the object limit allows");
  }
  if (entries > 0 && (width === 0 || entries * width > stream.contents.byteLength)) {
    throw new StreamRefusal("a cross-reference stream that declares more entries than it holds");
  }
  return entries;
}

const MISMATCH = "an object stream whose table of objects does not match its content";

/**
 * The numbers and offsets of an inflated object stream's objects, from its table. Throws a
 * StreamRefusal unless the table holds every object it declares, with offsets that rise and point
 * into the content.
 */
function objectTable(stream: PDFRawStream): [number, number][] {
  const objects = count(stream.dict.lookup(PDFName.of("N")));
  const first = count(stream.dict.lookup(PDFName.of("First")));
  const bytes = stream.contents;
  if (objects === undefined || first === undefined || first > bytes.byteLength) {
    throw new StreamRefusal(MISMATCH);
  }
  const words = /\S+/g;
  const table = Buffer.from(bytes.buffer, bytes.byteOffset, first).toString("latin1");
  const entries: [number, number][] = [];
  for (let at = 0; at < objects; at += 1) {
    const [number, offset] = [words.exec(table)?.[0], words.exec(table)?.[0]];
    const previous = entries.at(-1)?.[1] ?? -1;
    if (!/^\d+$/.test(number ?? "") || !/^\d+$/.test(offset ?? ""))
      throw new StreamRefusal(MISMATCH);
    const entry: [number, number] = [Number(number), Number(offset)];
    if (entry[1] <= previous || first + entry[1] >= bytes.byteLength) {
      throw new StreamRefusal(MISMATCH);
    }
    entries.push(entry);
  }
  return entries;
}

/**
 * Reads the objects of an inflated object stream, each from its own part of the content up to
 * the next object's offset, and stores them with `assign`. Returns the stream without objects, so
 * nothing reads them again.
 */
export function unpackObjects(
  stream: PDFRawStream,
  assign: (ref: PDFRef, object: PDFObject) => void,
): PDFRawStream {
  const { dict } = stream;
  const first = count(dict.lookup(PDFName.of("First"))) ?? 0;
  const table = objectTable(stream);
  table.forEach(([number, offset], at) => {
    const end = at + 1 < table.length ? first + (table[at + 1]?.[1] ?? 0) : undefined;
    const part = stream.contents.subarray(first + offset, end);
    assign(PDFRef.of(number, 0), PDFObjectParser.forBytes(part, dict.context).parseObject());
  });
  const empty = dict.clone();
  empty.set(PDFName.of("N"), PDFNumber.of(0));
  empty.set(PDFName.of("First"), PDFNumber.of(0));
  return PDFRawStream.of(empty, new Uint8Array());
}
