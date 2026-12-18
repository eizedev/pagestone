// Hostile and harmless PDFs for the check, written byte by byte here rather than downloaded: each
// holds exactly what its test names. Object 1 is the catalogue, object 2 the page tree and object
// 3 the one page, unless a test replaces them. The metadata of a finished test PDF and the check of
// the check's error are here too, for the tests of the check.
import { deflateSync, inflateSync } from "node:zlib";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFObject,
  PDFString,
} from "@cantoo/pdf-lib";
import { PdfEngineError } from "../../../src/engine/index.ts";

/** The metadata the tests give a finished PDF. */
export const METADATA = {
  title: "Quarterly report",
  producer: "Pagestone",
  date: new Date(Date.UTC(2026, 0, 2, 3, 4, 5)),
};

/** For assert.rejects: whether an error is a PdfEngineError of `code`. */
export const failsWith = (code: string) => (error: unknown) =>
  error instanceof PdfEngineError && error.code === code;

export interface FixtureOptions {
  /** Numbers of the objects to pack into one compressed object stream. */
  packed?: number[];
  /** More entries for the trailer, such as `/Info 4 0 R`. */
  trailer?: string;
  /** Spaces after the packed objects, so the object stream inflates to that many bytes more. */
  padding?: number;
  /** The object stream's filter in place of `/FlateDecode`; its content stays deflated. */
  filter?: string;
}

/** The catalogue, page tree and page of a one-page PDF, with extra entries in each. */
export function basics(catalog = "", page = ""): string[] {
  return [
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] ${page} >>`,
  ];
}

/** Packs objects into one object stream, whose own number follows the last object. */
function objectStream(objects: string[], packed: number[], options: FixtureOptions): string {
  let offsets = "";
  let bodies = "";
  for (const number of packed) {
    offsets += `${String(number)} ${String(bodies.length)} `;
    bodies += `${objects[number - 1] ?? "null"}\n`;
  }
  const content = Buffer.concat([
    Buffer.from(offsets + bodies, "latin1"),
    Buffer.alloc(options.padding ?? 0, 0x20),
  ]);
  const data = deflateSync(content).toString("latin1");
  const dict = `/Type /ObjStm /N ${String(packed.length)} /First ${String(offsets.length)}`;
  const filter = options.filter ?? "/FlateDecode";
  return `<< ${dict} /Filter ${filter} /Length ${String(data.length)} >>\nstream\n${data}\nendstream`;
}

/** A cross-reference stream for the entries, written unpacked: type, 4 bytes, 2 bytes. */
function xrefStream(entries: [number, number, number][], trailer: string): string {
  const rows = Buffer.alloc(entries.length * 7);
  entries.forEach(([type, field, index], row) => {
    rows.writeUInt8(type, row * 7);
    rows.writeUInt32BE(field, row * 7 + 1);
    rows.writeUInt16BE(index, row * 7 + 5);
  });
  const dict = `/Type /XRef /Size ${String(entries.length)} /W [1 4 2] /Root 1 0 R ${trailer}`;
  return `<< ${dict} /Length ${String(rows.length)} >>\nstream\n${rows.toString("latin1")}\nendstream`;
}

/** A whole PDF from object bodies, object n being objects[n - 1], with a valid cross-reference. */
export function buildPdf(objects: string[], options: FixtureOptions = {}): Uint8Array {
  const packed = options.packed ?? [];
  const trailer = options.trailer ?? "";
  let file = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
  const entries: [number, number, number][] = [[0, 0, 65535]];
  const stream = objects.length + 1;
  objects.forEach((body, index) => {
    const number = index + 1;
    const at = packed.indexOf(number);
    if (at >= 0) {
      entries.push([2, stream, at]);
      return;
    }
    entries.push([1, file.length, 0]);
    file += `${String(number)} 0 obj\n${body}\nendobj\n`;
  });
  if (packed.length > 0) {
    entries.push([1, file.length, 0]);
    file += `${String(stream)} 0 obj\n${objectStream(objects, packed, options)}\nendobj\n`;
    const xref = entries.length;
    entries.push([1, file.length, 0]);
    file += `${String(xref)} 0 obj\n${xrefStream(entries, trailer)}\nendobj\n`;
    file += `startxref\n${String(entries[xref]?.[1] ?? 0)}\n%%EOF\n`;
    return Buffer.from(file, "latin1");
  }
  const start = file.length;
  file += `xref\n0 ${String(entries.length)}\n`;
  for (const [type, offset] of entries) {
    file += `${String(offset).padStart(10, "0")} ${type === 0 ? "65535 f" : "00000 n"}\r\n`;
  }
  file += `trailer\n<< /Size ${String(entries.length)} /Root 1 0 R ${trailer} >>\n`;
  file += `startxref\n${String(start)}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}

/**
 * Every text a PDF holds, as Latin-1: its bytes, the content of every stream, inflated where it is
 * compressed, and every string and name decoded, since a hex string hides its text from the bytes.
 * A marker in UTF-16 shows up in it through `utf16`.
 */
export async function allText(pdf: Uint8Array): Promise<string> {
  const { context } = await PDFDocument.load(pdf, { updateMetadata: false });
  const texts = [Buffer.from(pdf).toString("latin1")];
  const stack: PDFObject[] = context.enumerateIndirectObjects().map(([, value]) => value);
  stack.push(...Object.values(context.trailerInfo).filter((value) => value instanceof PDFObject));
  for (let value = stack.pop(); value !== undefined; value = stack.pop()) {
    if (value instanceof PDFRawStream) {
      const flate = value.dict.get(PDFName.of("Filter")) === PDFName.of("FlateDecode");
      texts.push(
        Buffer.from(flate ? inflateSync(value.contents) : value.contents).toString("latin1"),
      );
      stack.push(value.dict);
    } else if (value instanceof PDFDict) {
      for (const [key, entry] of value.entries()) {
        texts.push(key.decodeText());
        stack.push(entry);
      }
    } else if (value instanceof PDFArray) stack.push(...value.asArray());
    else if (value instanceof PDFString || value instanceof PDFHexString) {
      texts.push(value.decodeText(), Buffer.from(value.asBytes()).toString("latin1"));
    } else if (value instanceof PDFName) texts.push(value.decodeText());
  }
  return texts.join("\n");
}

/** `text` as UTF-16BE, read as Latin-1: how a PDF text string holds it. */
export const utf16 = (text: string) => Buffer.from(text, "utf16le").swap16().toString("latin1");
