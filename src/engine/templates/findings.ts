// What `template check` says of a template that prints: text of its design too small to read on paper,
// and names of tokens that nothing knows. Each stands at its place in the file it comes from, the
// template's or one of those it extends. A size that another one over it replaces is left out.
import type { TokenDocument } from "../schema/types.ts";
import { resolveTokens } from "../tokens/dtcg.ts";
import { smallTexts } from "../tokens/small-text.ts";
import { shownAt } from "../util/operator-folder.ts";
import { warning, type RenderWarning } from "../warnings.ts";
import type { Template } from "./catalogue.ts";
import { DESIGN, STYLES } from "./folder-files.ts";
import type { Look } from "./look.ts";
import { closeTo, unknownProperties, unusedTokens } from "./unknown-names.ts";

/** A warning of a template's look, with the file it is in. */
interface DesignFinding extends RenderWarning {
  readonly file: string;
}

/** What is found in a template's look, and whether there is more: the names of a long stylesheet are cut. */
export interface DesignFindings {
  readonly warnings: readonly DesignFinding[];
  readonly more: boolean;
}

/** The design in the folder of `template` itself, which was checked when the folder was read. */
function ownDesign({ source }: Template): TokenDocument | undefined {
  const content = source?.[DESIGN];
  if (content === undefined) return undefined;
  return JSON.parse(new TextDecoder().decode(content)) as TokenDocument;
}

/** A warning for each token of `design`, the one at `at`, that changes nothing in the print of `template`. */
export const unusedTokenWarnings = (
  design: TokenDocument,
  template: Template,
  at = "",
): RenderWarning[] =>
  unusedTokens(design, template).map((token) => {
    const name = token.join(".");
    const close = closeTo(name);
    const meant = close === undefined ? "" : ` Did you mean ${close}?`;
    const message = `${name} changes nothing: no default token has this name, and nothing uses it.${meant}`;
    return warning("design-token-unknown", message, `${at}/tokens/${token.join("/")}`);
  });

/** The warnings of the token names in the design and the layout.css of `at` that nothing knows. */
function nameFindings(
  at: Template,
  design: TokenDocument | undefined,
  template: Template,
  under: Look | undefined,
): DesignFindings {
  const findings: DesignFinding[] = [];
  for (const found of design === undefined ? [] : unusedTokenWarnings(design, template)) {
    findings.push({ ...found, file: shownAt(at.name, DESIGN) });
  }
  const file = `${at.name}/${STYLES}`;
  const { places, more } = unknownProperties(at.styles?.[file] ?? "", template, under);
  for (const { name, line } of places) {
    const message = `Line ${String(line)} reads ${shownAt(name)}, and no design has a token for it.`;
    findings.push({ ...warning("design-token-unknown", message), file: shownAt(at.name, STYLES) });
  }
  return { warnings: findings, more };
}

/**
 * Every warning of the look of `template`, over the look `under` it, that of the operator's default
 * template: text too small, and names of tokens that nothing knows.
 */
export function designFindings(template: Template, under?: Look): DesignFindings {
  const findings: DesignFinding[] = [];
  let cut = false;
  const replaced = new Set<string>();
  for (let at: Template | undefined = template; at !== undefined; at = at.base) {
    const design = ownDesign(at);
    const { warnings, more } = nameFindings(at, design, template, under);
    findings.push(...warnings);
    cut ||= more;
    if (design === undefined) continue;
    for (const { path: token, message } of smallTexts(design, at.base?.look?.design)) {
      const path = `/tokens/${token.join("/")}`;
      if (replaced.has(path)) continue;
      findings.push({
        ...warning("text-too-small", message, path),
        file: shownAt(at.name, DESIGN),
      });
    }
    for (const { path } of resolveTokens(design.tokens)) replaced.add(`/tokens/${path.join("/")}`);
  }
  return { warnings: findings, more: cut };
}
