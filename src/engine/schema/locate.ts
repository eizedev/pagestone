// Finds what a validator's location names: the schema object behind a keyword location, through
// each `$ref` into the file it names, and the value at a place in the document. The validator
// writes locations as URI fragments of JSON Pointers (`#/a/b%20c`).

export type Node = Record<string, unknown>;

/** A key of an object, or nothing; never a key the object inherits. */
export function child(node: unknown, key: string): unknown {
  return typeof node === "object" && node !== null && Object.hasOwn(node, key)
    ? (node as Node)[key]
    : undefined;
}

function unescape(segment: string): string {
  return segment.replaceAll("~1", "/").replaceAll("~0", "~");
}

/** A name as a segment of a JSON Pointer. */
export function escape(segment: string): string {
  return segment.replaceAll("~", "~0").replaceAll("/", "~1");
}

/** The segments of a location: `#/a/b%20c` is `a`, `b c`. */
function segments(location: string): string[] {
  return location
    .replace(/^#\/?/, "")
    .split("/")
    .filter((part) => part !== "")
    .map((part) => unescape(decodeURIComponent(part)));
}

/** A location as a JSON Pointer (RFC 6901): `#/a/b%20c` is `/a/b c`. */
export function pointer(location: string): string {
  return decodeURIComponent(location.replace(/^#/, ""));
}

/** The value at a place in the document. */
export function instanceAt(document: unknown, location: string): unknown {
  return segments(location).reduce(child, document);
}

export interface Place {
  /** The schema object that holds the keyword. */
  node: Node;
  keyword: string;
  /** Where the keyword is, as `<file>#<pointer>`. */
  schemaPath: string;
}

/**
 * The schema object behind a keyword location, starting in the schema `root` names. The schemas
 * refer to each other by file name and to their own definitions by fragment.
 */
export function locate(
  schemas: Readonly<Record<string, object>>,
  root: string,
  location: string,
): Place {
  const parts = segments(location);
  const keyword = parts.pop() ?? "";
  let file = root;
  let path: string[] = [];
  let node: unknown = schemas[file];
  for (const part of parts) {
    if (part === "$ref") {
      const [target = "", fragment = ""] = String(child(node, "$ref")).split("#");
      if (target !== "") file = target;
      path = segments(fragment);
      node = path.reduce(child, schemas[file]);
    } else {
      node = child(node, part);
      path.push(part);
    }
  }
  const schemaPath = `${file}#/${[...path, keyword].map(escape).join("/")}`;
  return { node: (node ?? {}) as Node, keyword, schemaPath };
}
