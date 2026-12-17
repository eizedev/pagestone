// What a drawing costs Chromium to draw, in the unit of DRAWING_COST. A `use`, a mask, a clip path,
// a marker, a pattern or a filter image draws its target again wherever it is referenced, so
// references to elements that reference multiply: 3 KB of nested masks kept Chromium busy for
// minutes. Every element counts once for each time it is drawn, through all references, with what
// it draws as a picture of its own: a filter, a mask, a pattern. References that loop or lead
// deeper than drawings need are refused; one to nothing draws nothing.
//
// The cost does not follow areas: each picture counts as if it covered the page. What a picture
// costs by its parameters, such as a convolution's kernel, is bounded by the render's time limit.
import { dashesOf } from "./dashes.ts";
import { COSTLY_PRIMITIVES, PRIMITIVES } from "./elements.ts";
import { strokeOf } from "./length.ts";
import { DRAWING_COST, type SvgLimits } from "./limits.ts";
import { paintsOf, type Paints } from "./paints.ts";
import { checkMarkers, ownOf, type Own } from "./references.ts";
import { SvgRefusal } from "./refusal.ts";
import { sheetCosts, type SheetCosts } from "./sheet.ts";

/**
 * What drawing an element costs, how many elements it draws, how deep its references lead, and
 * the open targets it left out: a cost that left one out holds only inside that target.
 */
interface Cost {
  drawn: number;
  elements: number;
  depth: number;
  skipped: Set<Element>;
}

const nothing = (): Cost => ({ drawn: 0, elements: 0, depth: 0, skipped: new Set() });
/**
 * The most steps of one count: a drawing at the element bound takes a few per element, one more
 * for each reference and matched rule, and the matching budget allows a million of those.
 */
const MOST_STEPS = 3_000_000;

const GRADIENTS = new Set(["linearGradient", "radialGradient"]);

/** What a filter, a mask or a pattern costs each time it applies, beside what it holds. */
function pictureCost(target: Element): number {
  if (target.localName === "mask") return DRAWING_COST.mask;
  if (target.localName === "pattern") return DRAWING_COST.pattern;
  if (target.localName !== "filter") return 0;
  let cost = 0;
  for (const primitive of target.children) {
    if (COSTLY_PRIMITIVES.has(primitive.localName)) cost += DRAWING_COST.costlyFilter;
    else if (PRIMITIVES.has(primitive.localName)) cost += DRAWING_COST.filter;
  }
  return Math.max(cost, DRAWING_COST.filter);
}

/** The cost of the drawing under one root, counted once. */
class Drawing {
  /** The elements by id, the first of each as getElementById finds it; the tree may stand alone. */
  readonly #ids = new Map<string, Element>();
  readonly #limits: SvgLimits;
  readonly #own: Map<Element, Own>;
  readonly #sheets: SheetCosts;
  readonly #fill: Map<Element, Paints>;
  readonly #stroke: Map<Element, Paints>;
  /** Each element's densest dash array, in dashes per unit of length. */
  readonly #dashes: Map<Element, number>;
  /** Each element's longest dash array, in entries. */
  readonly #dashLength: Map<Element, number>;
  /** What the dashes of each element's stroke cost, as dashCost found it. */
  readonly #dashCosts = new Map<Element, number>();
  readonly #costs = new Map<Element, Cost>();
  readonly #open = new Set<Element>();
  /** Costs that left out targets open while they were counted, by the target counted. */
  readonly #partial = new Map<Element, Cost[]>();
  /** The steps of the count so far: a cost that leaves out an open target is not kept. */
  #steps = 0;

  /**
   * Counts one step, and refuses past MOST_STEPS: paints that each reference many others are each
   * counted, though only the costliest is drawn, so the count could take far longer than the
   * cost it finds.
   */
  #step(weight = 1): void {
    this.#steps += weight;
    if (this.#steps > MOST_STEPS) throw new SvgRefusal("references that draw too much");
  }

  constructor(root: Element, elements: Element[], limits: SvgLimits) {
    for (const element of elements) {
      const id = element.getAttribute("id");
      if (id !== null && !this.#ids.has(id)) this.#ids.set(id, element);
    }
    this.#limits = limits;
    this.#own = new Map(elements.map((element) => [element, ownOf(element)]));
    // a reference to nothing draws nothing; kept, it would be visited in every pass
    for (const own of this.#own.values()) {
      for (const id of own.targets.keys()) if (!this.#ids.has(id)) own.targets.delete(id);
    }
    checkMarkers(elements, this.#own);
    this.#sheets = sheetCosts(root);
    this.#fill = paintsOf("fill", elements, this.#own, this.#sheets);
    this.#stroke = paintsOf("stroke", elements, this.#own, this.#sheets);
    this.#dashes = dashesOf(elements, this.#own, this.#sheets, "dashes");
    this.#dashLength = dashesOf(elements, this.#own, this.#sheets, "dashLength");
  }

  #byId(id: string): Element | null {
    return this.#ids.get(id) ?? null;
  }

  /** Adds `more` to `total`, `times` over, and refuses a total over the limit. */
  add(total: Cost, more: Cost, times = 1): void {
    total.drawn += more.drawn * times;
    total.elements += more.elements * times;
    total.depth = Math.max(total.depth, more.depth);
    for (const target of more.skipped) total.skipped.add(target);
    // written so that a cost that is not a number, which no part should give, refuses too
    if (!(total.drawn <= this.#limits.cost)) {
      throw new SvgRefusal("references that draw too much");
    }
  }

  /**
   * What a reference draws, or nothing for one to no element. One a stylesheet or an ancestor
   * gives draws nothing inside its own target, where Chromium breaks the loop; an element's own
   * reference loop is refused.
   */
  drawnBy(id: string, given: boolean): Cost {
    const target = this.#byId(id);
    if (target === null) return nothing();
    if (given && this.#open.has(target)) return { ...nothing(), skipped: new Set([target]) };
    return this.costOf(target);
  }

  /** The most expensive target one paint may take. */
  paint({ own, given }: Paints): Cost {
    this.#step(own.length + given.length);
    const costs = [
      ...own.map((id) => this.drawnBy(id, false)),
      ...given.map((id) => this.drawnBy(id, true)),
    ];
    const most = nothing();
    for (const cost of costs) {
      for (const target of cost.skipped) most.skipped.add(target);
      if (cost.drawn > most.drawn) Object.assign(most, { ...cost, skipped: most.skipped });
    }
    return most;
  }

  /** What one element costs, with what it references and paints with, but not its children. */
  alone(element: Element): Cost {
    const own = this.#own.get(element) ?? ownOf(element);
    // each of its references and the rules it matches are visited again in every pass
    this.#step(1 + own.targets.size + (this.#sheets.matched.get(element)?.length ?? 0));
    const total = { ...nothing(), drawn: own.drawn, elements: 1 };
    const styled = [this.#sheets.every, ...(this.#sheets.matched.get(element) ?? [])];
    const { once, vertices } = own;
    for (const [id, times] of own.targets) {
      // marker-mid, the marker shorthand and a style draw a marker at every vertex
      const everyVertex = this.#byId(id)?.localName === "marker" && !once.has(id);
      this.add(total, this.drawnBy(id, false), times * (everyVertex ? vertices : 1));
    }
    for (const more of styled) {
      for (const [id, times] of more.targets) this.add(total, this.drawnBy(id, true), times);
      for (const [id, times] of more.markers) {
        this.add(total, this.drawnBy(id, true), times * vertices);
      }
    }
    // a use's content inherits its paints, element by element
    const hrefs = element.localName === "use" ? own.hrefs : [];
    let times = 1;
    // a loop, not a spread: a style may name more targets than a call takes
    for (const id of hrefs) times = Math.max(times, 1 + this.drawnBy(id, false).elements);
    const none = { own: [], given: [] };
    this.add(total, this.paint(this.#fill.get(element) ?? none), times);
    this.add(total, this.paint(this.#stroke.get(element) ?? none), times);
    const pictures = [own.pictures, ...styled.map((more) => more.pictures)];
    for (const { filters, masks, blends } of pictures) {
      const drawn =
        filters * DRAWING_COST.filter + masks * DRAWING_COST.mask + blends * DRAWING_COST.blend;
      this.add(total, { ...nothing(), drawn });
    }
    const unknown = pictures.some((more) => more.shapes > 0 || more.unscaled > 0);
    this.add(total, { ...nothing(), drawn: this.dashCost(element, unknown) });
    return total;
  }

  /**
   * What the dashes of an element's stroke cost, each time it is drawn: its length over the
   * period of its dash array, and one more for each subpath, where the dashes start again. Its
   * entries count as the numbers of an element do (partsPerElement): Chromium reads them all for
   * each stroke it dashes. `unknown` when CSS or a non-scaling stroke makes the length one the
   * check cannot know.
   */
  dashCost(element: Element, unknown: boolean): number {
    const known = this.#dashCosts.get(element);
    if (known !== undefined) return known;
    const density = this.#dashes.get(element) ?? 0;
    const listed = this.#dashLength.get(element) ?? 0;
    let cost = 0;
    if (density > 0 || listed > 0) {
      const { length, subpaths } = strokeOf(element, unknown);
      // an element that strokes, text among them, reads the list even where it draws no dashes
      const unknownLength = length === Infinity;
      const strokes = subpaths > 0 || unknownLength;
      cost = strokes ? Math.ceil(listed / DRAWING_COST.partsPerElement) : 0;
      if (density > 0) {
        if (unknownLength) throw new SvgRefusal("a dashed stroke of a length it cannot know");
        // a dash array the check cannot read on a stroke of no length still draws nothing
        const dashes = (length === 0 ? 0 : length * density) + subpaths;
        cost += Math.ceil(dashes / DRAWING_COST.dashesPerElement);
      }
    }
    this.#dashCosts.set(element, cost);
    return cost;
  }

  /**
   * What the shadows and images on the root's CSS box cost: the root is the one element of a
   * drawing with a box, which its own style, a rule for every element or one that matches it
   * can paint.
   */
  boxCost(root: Element): number {
    const styled = [this.#sheets.every, ...(this.#sheets.matched.get(root) ?? [])];
    const own = this.#own.get(root)?.pictures.boxLayers ?? 0;
    const layers = styled.reduce((total, more) => total + more.pictures.boxLayers, own);
    return layers * DRAWING_COST.boxLayer;
  }

  /** What drawing a referenced element costs, with all it holds and references. */
  costOf(target: Element): Cost {
    const known = this.#costs.get(target);
    if (known !== undefined) return known;
    if (this.#open.has(target)) throw new SvgRefusal("a reference loop");
    // a cost that left out targets holds again while they are all open; any other target open
    // now could only have made it less
    const partial = this.#partial.get(target) ?? [];
    const again = partial.find((cost) => [...cost.skipped].every((open) => this.#open.has(open)));
    if (again !== undefined) return again;
    this.#step();
    // the stack stays short while references lead to elements not yet counted
    if (this.#open.size >= this.#limits.nesting) throw new SvgRefusal("references nested too deep");
    this.#open.add(target);
    const total = { ...nothing(), drawn: pictureCost(target) };
    if (GRADIENTS.has(target.localName)) {
      // a gradient paints with its stops, or with those of the gradient it takes them from
      const stops = target.querySelectorAll("stop").length;
      const drawn = 1 + Math.ceil(stops / DRAWING_COST.stopsPerElement);
      this.add(total, { ...nothing(), drawn, elements: 1 });
      for (const id of this.#own.get(target)?.targets.keys() ?? []) {
        const next = this.#byId(id);
        if (next !== null && GRADIENTS.has(next.localName)) this.add(total, this.costOf(next));
      }
    } else {
      for (const element of [target, ...target.querySelectorAll("*")]) {
        this.add(total, this.alone(element));
      }
    }
    this.#open.delete(target);
    total.depth += 1;
    // and the depth counted holds when they lead to elements counted before
    if (total.depth > this.#limits.nesting) throw new SvgRefusal("references nested too deep");
    total.skipped.delete(target);
    // a cost that left out a target still open holds only while it is open
    if (total.skipped.size === 0) this.#costs.set(target, total);
    else this.#partial.set(target, [...partial, total]);
    return total;
  }
}

/**
 * The drawing cost of the SVG under `root`. Throws an SvgRefusal when its references loop, lead
 * deeper than `limits.nesting`, or cost more than `limits.cost` together.
 */
export function drawingCost(root: Element, limits: SvgLimits): number {
  const elements = [root, ...root.querySelectorAll("*")];
  const drawing = new Drawing(root, elements, limits);
  // every element as the drawing has it; a referenced one counts here too, on the safe side
  const total = nothing();
  for (const element of elements) drawing.add(total, drawing.alone(element));
  drawing.add(total, { ...nothing(), drawn: drawing.boxCost(root) });
  return total.drawn;
}
