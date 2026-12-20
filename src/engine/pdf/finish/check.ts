// The check of a finished PDF. It reads every object the PDF holds, also objects nothing refers
// to, and refuses what a report never needs and a viewer might run, open or send: JavaScript, open
// and automatic actions, attachments, forms, and links to anything but https, mailto or a place in
// the document. Where the format is open-ended it allows a list rather than refusing one:
// annotations are links, and actions go to a web address or a place in the document.
// docs/concepts/printing.md lists what it refuses.
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  PDFString,
} from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { onlyMailtoFields } from "../mailto.ts";
import { PdfEngineError } from "../pdf-engine.ts";
import { dictionaries, nameOf, references, resolve, type Place } from "./objects.ts";

/** Keys that never belong in a report, wherever they stand, with what they hold. */
const FORBIDDEN_KEYS: ReadonlyMap<string, string> = new Map([
  ["JS", "JavaScript"],
  ["JavaScript", "JavaScript"],
  ["OpenAction", "an open action"],
  ["AA", "an automatic action"],
  ["AcroForm", "a form"],
  ["XFA", "a form"],
  ["NeedsRendering", "a form"],
  ["EmbeddedFiles", "an attachment"],
  ["EF", "an attachment"],
  ["AF", "an attachment"],
  ["Collection", "an attachment"],
  // a requirement of the document, whose handler may be a script
  ["Requirements", "a requirement with a handler"],
  ["RH", "a requirement with a handler"],
  ["Script", "JavaScript"],
]);

/** Keys of a stream dictionary that take its data from an external file. */
const EXTERNAL_STREAM_KEYS = ["F", "FFilter", "FDecodeParms"];

/** Values of `/Type` that never belong in a report. */
const FORBIDDEN_TYPES: ReadonlyMap<string, string> = new Map([
  ["Filespec", "an attachment"],
  ["EmbeddedFile", "an attachment"],
]);

const O = PDFName.of("O");
const S = PDFName.of("S");

/** The one annotation a report has: a link. */
const LINK = "Link";

/** Actions a link may have: a web or mail address, or a place in the same document. */
const ALLOWED_ACTIONS = new Set(["URI", "GoTo"]);

/**
 * Link targets the print page lets through, as in limitLinks: https and mailto, in printable
 * ASCII, which is how Chromium writes every address. A place in the document is a /GoTo action or
 * a /Dest, not a URI.
 */
const ALLOWED_URI = /^(?:https:|mailto:)[\x21-\x7e]*$/i;

/** The job's error for something the check refuses, with where it stands. */
function refused(what: string, object: number | undefined): PdfEngineError {
  const where = object === undefined ? "in its trailer" : `in object ${String(object)}`;
  return new PdfEngineError("pdf-refused", `The finished PDF holds ${what} (${where}).`);
}

/** The objects a key holds: one, or each of an array, resolved. */
function each(context: PDFContext, value: PDFObject | undefined): (PDFObject | undefined)[] {
  const resolved = resolve(context, value);
  if (resolved instanceof PDFArray) return resolved.asArray().map((item) => resolve(context, item));
  return resolved === undefined ? [] : [resolved];
}

/** Whether a URI action's address is one the check allows. */
function allowedUri(context: PDFContext, action: PDFDict): boolean {
  const uri = resolve(context, action.get(PDFName.of("URI")));
  if (!(uri instanceof PDFString || uri instanceof PDFHexString)) return false;
  const address = Buffer.from(uri.asBytes()).toString("latin1");
  if (!ALLOWED_URI.test(address)) return false;
  return !/^mailto:/i.test(address) || onlyMailtoFields(address);
}

/** Refuses an action other than a link to an allowed address or a place in the document. */
function checkAction(context: PDFContext, action: PDFObject | undefined, object?: number): PDFDict {
  if (!(action instanceof PDFDict)) throw refused("an action that is not a dictionary", object);
  const kind = nameOf(context, action, "S") ?? "";
  if (!ALLOWED_ACTIONS.has(kind)) throw refused(`an action of type ${kind || "none"}`, object);
  if (kind === "URI" && !allowedUri(context, action)) {
    throw refused(
      "a link to a target other than https, mailto with a subject, body or copies, or a place in the document",
      object,
    );
  }
  return action;
}

/**
 * Checks an action and every action that follows it (/Next, one or an array). Only an action's
 * /Next is a chain of actions: an outline item's /Next is its next sibling.
 */
function checkActions(context: PDFContext, first: PDFObject | undefined, object?: number): void {
  const queue = [first];
  const seen = new Set<PDFObject>();
  for (let index = 0; index < queue.length; index += 1) {
    const value = queue[index];
    if (value !== undefined && seen.has(value)) continue;
    if (value !== undefined) seen.add(value);
    const action = checkAction(context, value, object);
    for (const next of each(context, action.get(PDFName.of("Next")))) queue.push(next);
  }
}

/** Whether a dictionary is a structure element of a tagged PDF, whose /A holds attributes. */
function isStructureElement(context: PDFContext, dict: PDFDict): boolean {
  if (nameOf(context, dict, "Type") === "StructElem") return true;
  return dict.has(S) && dict.has(PDFName.of("P")) && !dict.has(PDFName.of("Subtype"));
}

/**
 * Whether an /A entry holds the attributes of a structure element: one dictionary or an array of
 * them with revision numbers, each with an owner (/O) and no type of action (/S).
 */
function isAttributes(context: PDFContext, value: PDFObject): boolean {
  const items = value instanceof PDFArray ? value.asArray() : [value];
  return items.every((item) => {
    const resolved = resolve(context, item);
    if (resolved instanceof PDFNumber) return value instanceof PDFArray;
    return resolved instanceof PDFDict && resolved.has(O) && !resolved.has(S);
  });
}

/**
 * The actions a dictionary starts: its action (/A) and a link's action for its parent (/PA). An
 * entry whose reference names no object is kept as undefined, and refused: a viewer that ignores
 * generations could find an object the check did not read as an action.
 */
function actionsOf(context: PDFContext, dict: PDFDict): (PDFObject | undefined)[] {
  const actions: (PDFObject | undefined)[] = [];
  for (const key of ["A", "PA"]) {
    if (!dict.has(PDFName.of(key))) continue;
    const action = resolve(context, dict.get(PDFName.of(key)));
    const attributes = key === "A" && action !== undefined && isStructureElement(context, dict);
    if (!(attributes && isAttributes(context, action))) actions.push(action);
  }
  return actions;
}

/** Refuses an annotation other than a link. */
function checkAnnotation(context: PDFContext, annotation: PDFObject | undefined, object?: number) {
  const subtype =
    annotation instanceof PDFDict ? nameOf(context, annotation, "Subtype") : undefined;
  if (subtype !== LINK) throw refused(`an annotation of type ${subtype ?? "none"}`, object);
}

/** The checks every dictionary passes, wherever it stands. */
function checkDictionary(context: PDFContext, { dict, object }: Place): void {
  for (const key of dict.keys()) {
    const what = FORBIDDEN_KEYS.get(key.decodeText());
    if (what !== undefined) throw refused(what, object);
  }
  const type = nameOf(context, dict, "Type");
  const what = type === undefined ? undefined : FORBIDDEN_TYPES.get(type);
  if (what !== undefined) throw refused(what, object);
  if (type === "Action") checkActions(context, dict, object);
  if (type === "Annot") checkAnnotation(context, dict, object);
  for (const action of actionsOf(context, dict)) checkActions(context, action, object);
  for (const annotation of each(context, dict.get(PDFName.of("Annots")))) {
    checkAnnotation(context, annotation, object);
  }
}

/** The document catalogue's own entries: no base address for links, and only named places. */
function checkCatalog(context: PDFContext): void {
  const root = context.trailerInfo.Root;
  const catalog = resolve(context, root);
  const object = root instanceof PDFRef ? root.objectNumber : undefined;
  if (!(catalog instanceof PDFDict) || nameOf(context, catalog, "Type") !== "Catalog") {
    throw new PdfEngineError("pdf-unreadable", "The finished PDF has no document catalogue.");
  }
  if (catalog.has(PDFName.of("URI"))) throw refused("a base address for links", object);
  const names = resolve(context, catalog.get(PDFName.of("Names")));
  if (names === undefined) return;
  if (!(names instanceof PDFDict)) throw refused("a names entry that is no dictionary", object);
  for (const key of names.keys()) {
    if (key.decodeText() !== "Dests") throw refused(`a name tree of ${key.decodeText()}`, object);
  }
}

/**
 * Refuses an object pdf-lib could not read, which loading with throwOnInvalidObject leaves none
 * of, and an object of a generation other than 0. pdf-lib keeps two objects with the same number
 * and different generations apart and writes both, but a viewer that ignores generations may take
 * the one the check did not follow. Chromium writes every object in generation 0.
 */
function checkReadable(context: PDFContext): void {
  for (const [ref, value] of context.enumerateIndirectObjects()) {
    const number = String(ref.objectNumber);
    if (value instanceof PDFInvalidObject) {
      throw new PdfEngineError(
        "pdf-unreadable",
        `The finished PDF holds an object that cannot be read (object ${number}).`,
      );
    }
    if (ref.generationNumber !== 0) {
      throw new PdfEngineError(
        "pdf-unreadable",
        `The finished PDF holds an object of a later generation (object ${number}).`,
      );
    }
  }
}

/**
 * Refuses a reference that names no object, such as one of a later generation: the check could not
 * follow it, and a viewer that ignores generations would.
 */
function checkReferences(context: PDFContext): void {
  for (const reference of references(context)) {
    if (reference.generationNumber !== 0 || context.lookup(reference) === undefined) {
      throw new PdfEngineError(
        "pdf-unreadable",
        `The finished PDF holds a reference to no object (${reference.toString()}).`,
      );
    }
  }
}

/** Refuses a stream that takes its data from an external file; streams are always indirect. */
function checkStreams(context: PDFContext): void {
  for (const [ref, value] of context.enumerateIndirectObjects()) {
    if (!(value instanceof PDFStream)) continue;
    if (EXTERNAL_STREAM_KEYS.some((key) => value.dict.has(PDFName.of(key)))) {
      throw refused("a stream from an external file", ref.objectNumber);
    }
  }
}

/**
 * Checks every object of a PDF and throws a PdfEngineError "pdf-refused" at the first thing it refuses,
 * or "pdf-unreadable" when the PDF has no catalogue.
 */
export function checkPdf(context: PDFContext): void {
  checkReadable(context);
  checkReferences(context);
  checkStreams(context);
  checkCatalog(context);
  for (const place of dictionaries(context)) checkDictionary(context, place);
}
