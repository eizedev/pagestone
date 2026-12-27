// Parses an HTML fragment within bounds that hold while the tree is built. A parser repeats
// formatting elements left open in every later paragraph, so a source within its limit can become
// a tree of millions of elements: a check of the finished tree would come after the memory is gone.
import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes } from "parse5";
import { TextLimitError, type TextLimits } from "./limits.ts";

type Adapter = typeof defaultTreeAdapter;
type Attributes = DefaultTreeAdapterTypes.Element["attrs"];

/**
 * The most attributes one element may have, and the most elements of SLOW a text may have. No
 * printed text needs either, and jsdom's time grows with the square of both. A bound against
 * hostile input, so it is no setting.
 */
const MOST_PARTS = 1000;

/** Elements jsdom compares with all others of their kind each time it adds or removes one. */
const SLOW: ReadonlySet<string> = new Set(["option", "slot"]);

/**
 * How many elements the parser may hold open for each level of nesting. In a broken table it puts
 * an element before the table, so a level of the tree can hold `table`, `tbody`, `tr` and the
 * element open.
 */
const OPEN_PER_LEVEL = 4;

/** The least bytes of HTML an element with these attributes becomes: its start tag. */
const leastBytes = (tagName: string, attributes: Attributes): number =>
  attributes.reduce((sum, { name, value }) => sum + name.length + value.length, tagName.length + 2);

/** parse5's own tree adapter, which throws a TextLimitError once the tree is over a bound. */
function boundedAdapter({ nestingDepth, outputBytes }: Bounds): Adapter {
  let bytes = 0;
  let open = 0;
  let slow = 0;
  const checkParts = (count: number) => {
    if (count > MOST_PARTS) throw new TextLimitError("text-too-complex", MOST_PARTS);
  };
  const adapter = {
    ...defaultTreeAdapter,
    createElement: (...[tagName, namespace, attributes]: Parameters<Adapter["createElement"]>) => {
      checkParts(attributes.length);
      if (SLOW.has(tagName)) checkParts((slow += 1));
      bytes += leastBytes(tagName, attributes);
      if (bytes > outputBytes) throw new TextLimitError("text-output-too-large", outputBytes);
      return defaultTreeAdapter.createElement(tagName, namespace, attributes);
    },
    // a second `html` or `body` gives its attributes to the first
    adoptAttributes: (recipient: DefaultTreeAdapterTypes.Element, attributes: Attributes) => {
      defaultTreeAdapter.adoptAttributes(recipient, attributes);
      checkParts(recipient.attrs.length);
    },
    onItemPush: () => {
      open += 1;
      if (open > (nestingDepth + 2) * OPEN_PER_LEVEL) {
        throw new TextLimitError("text-nesting-too-deep", nestingDepth);
      }
    },
    onItemPop: () => {
      open -= 1;
    },
  };
  return adapter;
}

type Bounds = Pick<TextLimits, "nestingDepth" | "outputBytes">;

/**
 * The document parse5 makes of an HTML fragment, as DOMPurify's parser does: a whole document with
 * scripting off, so `noscript` content counts as elements. Throws a TextLimitError as soon as the
 * tree is certain to be over `limits` or an element has too many attributes. A tree it returns may
 * still be over a limit: the caller checks it exactly.
 */
export const parseWithin = (html: string, limits: Bounds): DefaultTreeAdapterTypes.Document =>
  parse(html, { scriptingEnabled: false, treeAdapter: boundedAdapter(limits) });
