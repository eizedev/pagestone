// The size limits of the documents a caller sends: every list, text and nesting that grows with the
// input has one, and so has every length and number token. The JSON Schemas are built from this
// table, so a published schema states the same limits that validation checks.
// docs/reference/schemas.md lists them for callers.
//
// These limits bound what one document may hold. The limits an operator sets, such as the size of
// a request and the pages of a report, are the operator's settings (settings/settings.ts); the size, rows
// and columns of a data set are the data readers' (data/limits.ts), also for content inline. So
// is the size of an image or a drawing (limits.block.imageBytes and svgBytes, which a template may
// set too): the renderer checks it, and the schemas leave it to the size of a request, as a data
// set's content. Where a schema states a limit the operator sets, such as the source of a text
// block, it states the setting's ceiling (settings/ceilings.ts), and the renderer checks the
// setting.

import { LOCALE_LIMITS } from "../locale/resolve.ts";
import { CEILINGS } from "../settings/ceilings.ts";

export const LIMITS = Object.freeze({
  /** Nesting of any document, checked before the schema: the schemas need about 15 levels. */
  depth: 64,
  /**
   * Values in one document (objects, lists, texts, numbers), counted before the schema, so the
   * cost of checking a document stays bounded; the length of its texts is bounded by the size of
   * a request (REQUEST_BYTES). A report of a hundred pages holds a few thousand values; a data set's content
   * is one text here, read and limited by the data readers.
   */
  values: 30_000,
  /** Errors reported for one document; the rest are counted, so a broken file stays readable. */
  errors: 200,
  /** Sections of a report. Each starts a new part of the PDF; a long report has a few dozen. */
  sections: 500,
  /** Blocks in one section. A large table is one block, so this is room, not a page count. */
  blocks: 1000,
  /**
   * Columns a table names or adds up, or a data set declares types for: as many as a data set may
   * have by default (limits.data.columns). A data set the operator lets have more still has a
   * table name at most these, since a page holds far fewer; a table that names none shows every
   * column, as many as the print budget prints.
   */
  columns: 200,
  /**
   * Data sets in one request. A report shows a few; each is held to the data limits on its own,
   * and the size of a request bounds them together (REQUEST_BYTES).
   */
  dataSets: 50,
  /** Columns a table sorts by. A reader follows two or three; more is room. */
  sortKeys: 10,
  /** Lines of an address block. A postal address has up to six; more is room. */
  addressLines: 10,
  /** Pairs of a key-value block, such as an invoice's number and date: a few dozen at most. */
  keyValues: 100,
  /**
   * Lines of a line items block. An invoice has a few dozen; a list of thousands of usage lines is a
   * table of a data set. Its cells count against the print budget like a table's.
   */
  lineItems: 1000,
  /** Columns of a columns block, side by side on a page. On an A4 page, a fifth is too narrow. */
  layoutColumns: 4,
  /** A title, a heading, a label or a column name, in characters: a line, not a paragraph. */
  title: 500,
  /**
   * One text block, in characters: the ceiling of the byte limit of a text block's source
   * (limits.text.sourceBytes), so the schema refuses no text a render may read. The renderer
   * checks the bytes against the operator's limit.
   */
  text: CEILINGS["limits.text.sourceBytes"].max,
  /** A language tag of the locale settings, in characters: the bound the locale check keeps. */
  languageTag: LOCALE_LIMITS.tag,
  /** A time zone of the locale settings, in characters: the bound the locale check keeps. */
  timeZone: LOCALE_LIMITS.timeZone,
  /**
   * A diagram block's source, in characters: the ceiling of its byte limit
   * (limits.diagram.sourceBytes), so the schema refuses no source a render may read. The renderer
   * checks the bytes against the operator's limit.
   */
  diagram: CEILINGS["limits.diagram.sourceBytes"].max,
  /** The name of a template a request picks, in characters. */
  template: 64,
  /** The name of a report on the server, in characters: its area's and its own, 64 each, and the slash. */
  reportName: 129,
  /** The `$schema` address of a document, in characters. */
  address: 2000,
  /** Group levels of a design token tree. The default design uses three. */
  tokenDepth: 8,
  /** Fields of one group: its tokens and groups, and its `$` fields such as `$type`. */
  tokensPerGroup: 200,
  /** Tokens in one design. The default design has about 70. */
  tokens: 2000,
  /**
   * A token or group name, in characters: it becomes part of a CSS custom property name. Also the
   * name of a data set or a named value.
   */
  name: 64,
  /** Values a report declares and a request gives. A report prints a few dozen at most. */
  namedValues: 100,
  /** One named value a request gives, in characters: a paragraph or two; longer text is a block. */
  namedValue: 10_000,
  /** Texts a text block chooses from by a named value: a status has a handful. */
  textChoices: 50,
  /** Font names in one fontFamily token: the first choice and its fallbacks. */
  fontNames: 10,
  /** One font name, in characters. */
  fontName: 100,
  /** A `$description` of a token or group, or the description of a named value, in characters. */
  description: 1000,
  /**
   * A length either way, in pt: 200 inches, the largest page side in the implementation limits
   * of PDF (ISO 32000-1, annex C). No page, margin or type size is larger; values.ts converts it to the
   * other units. Negative, because a design tool exports a letter spacing so.
   */
  dimension: 14400,
  /**
   * A `number` token either way: a factor or a count on a page, such as a line height; 1000 times
   * the smallest type is taller than A0. Never below the largest font weight (a test says why).
   */
  number: 1000,
});
