// Every object of a PDF as pdf-lib holds it, for the check and the metadata: the trailer and each
// indirect object, also those nothing refers to, since the writer writes them all.
import { PDFArray, PDFDict, PDFName, PDFObject, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";

/** A dictionary of the PDF and the indirect object it stands in. */
export interface Place {
  dict: PDFDict;
  /** The number of the indirect object, or undefined in the trailer. */
  object: number | undefined;
}

/** The values of the trailer and every indirect object, with their object numbers. */
function roots(context: PDFContext): [PDFObject, number | undefined][] {
  // pdf-lib sets a missing entry, such as Encrypt, to undefined
  const trailer = Object.values(context.trailerInfo).filter((value) => value instanceof PDFObject);
  return [
    ...trailer.map((value): [PDFObject, undefined] => [value, undefined]),
    ...context
      .enumerateIndirectObjects()
      .map(([ref, value]): [PDFObject, number] => [value, ref.objectNumber]),
  ];
}

/**
 * Every dictionary of the PDF, stream dictionaries included, with the ones inside arrays and
 * other dictionaries. A reference is not followed: the object it names is visited as an indirect
 * object. The walk keeps its own stack, so deep nesting cannot overflow the call stack.
 */
export function* dictionaries(context: PDFContext): Generator<Place> {
  for (const [value, object] of values(context)) {
    if (value instanceof PDFDict) yield { dict: value, object };
  }
}

/** Every reference the PDF holds, in its trailer and its objects. */
export function* references(context: PDFContext): Generator<PDFRef> {
  for (const [value] of values(context)) if (value instanceof PDFRef) yield value;
}

/** Every value of the PDF, nested ones included, with the number of the object it stands in. */
function* values(context: PDFContext): Generator<[PDFObject, number | undefined]> {
  const seen = new Set<PDFObject>();
  for (const [root, object] of roots(context)) {
    const stack: PDFObject[] = [root];
    for (let value = stack.pop(); value !== undefined; value = stack.pop()) {
      if (seen.has(value)) continue;
      seen.add(value);
      // one push per item: spreading a long array, such as a page tree's /Kids, overflows
      if (value instanceof PDFStream) stack.push(value.dict);
      else if (value instanceof PDFArray) for (const item of value.asArray()) stack.push(item);
      else if (value instanceof PDFDict) {
        for (const [, entry] of value.entries()) stack.push(entry);
      }
      yield [value, object];
    }
  }
}

/** The object `value` stands for: a reference is looked up, anything else is itself. */
export function resolve(context: PDFContext, value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFRef ? context.lookup(value) : value;
}

/** The name a dictionary holds under `key`, without the slash, or undefined. */
export function nameOf(context: PDFContext, dict: PDFDict, key: string): string | undefined {
  const value = resolve(context, dict.get(PDFName.of(key)));
  return value instanceof PDFName ? value.decodeText() : undefined;
}
