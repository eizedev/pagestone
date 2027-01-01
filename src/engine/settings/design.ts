// The look of every report that does not choose its own, as settings: the operator's design, a file,
// and the operator's default template, a name. settings.ts puts them into the table of every
// setting; operator-files.ts reads the file.
import { LIMITS } from "../schema/limits.ts";
import { DEFAULT_TEMPLATE } from "../templates/builtin.ts";
import { UNPRINTABLE } from "../util/printable.ts";
import { variableOf } from "./define.ts";
import type { LineSetting, SettingValue } from "./kinds.ts";
import { isPath } from "./values.ts";

/** The longest path of the design's file. */
const PATH_LENGTH = 2000;

const fits = (ok: (value: string) => boolean, rule: string) => (value: string) =>
  ok(value) ? { value } : { wrong: `The value is not ${rule}.` };

/** design.file: the operator's design, over the default one and under a report's own. */
export const DESIGN_SETTING: LineSetting = Object.freeze({
  kind: "line",
  key: "design.file",
  variable: variableOf("design.file"),
  default: null,
  unset: "none",
  allowed: "the path of a JSON file with design tokens",
  maxLength: PATH_LENGTH,
  off: true,
  path: true,
  docs: "concepts/design-tokens.md#the-order-of-the-designs",
  check: fits((value) => isPath(value) && value.length <= PATH_LENGTH, "the path of a file"),
});

/** A name that fits on one line of a message: whether a template has it shows when it is used. */
const isName = (value: string) =>
  value !== "" && value.length <= LIMITS.template && value.search(UNPRINTABLE) === -1;

/** templates.default: the template of a request and a report that name none. */
export const DEFAULT_TEMPLATE_SETTING: LineSetting = Object.freeze({
  kind: "line",
  key: "templates.default",
  variable: variableOf("templates.default"),
  default: DEFAULT_TEMPLATE,
  unset: DEFAULT_TEMPLATE,
  allowed: `the name of a template, at most ${String(LIMITS.template)} characters`,
  maxLength: LIMITS.template,
  off: false,
  docs: "reference/templates.md#the-default-template",
  check: fits(isName, "the name of a template"),
});

/** The path of design.file, or null for none. */
export const designFileOf = (values: Readonly<Record<string, SettingValue | undefined>>) =>
  (values["design.file"] as string | null | undefined) ?? null;
