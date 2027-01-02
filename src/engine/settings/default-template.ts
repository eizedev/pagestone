// The operator's default template as a setting: the look of every report, and the layout of one that
// names no template. settings.ts puts it into the table of every setting.
import { LIMITS } from "../schema/limits.ts";
import { DEFAULT_TEMPLATE } from "../templates/builtin.ts";
import { UNPRINTABLE } from "../util/printable.ts";
import { variableOf } from "./define.ts";
import type { LineSetting } from "./kinds.ts";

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
  check: (value: string) =>
    isName(value) ? { value } : { wrong: "The value is not the name of a template." },
});
