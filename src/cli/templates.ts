// The command `templates`: the templates a request may name, as GET /v1/templates lists them.
import { folderProblems, listTemplates, type Settings } from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { COMMAND } from "./name.ts";
import { jsonLine, textLines } from "./output.ts";
import { CliError } from "./problems.ts";

/** The templates for a reader, one on a line, or as one JSON line. */
function templatesText({ templates }: Settings, json: boolean): string {
  const list = listTemplates(templates);
  if (json) return jsonLine(list);
  return textLines([
    ...list.templates.map(({ name, description, builtin, extends: base, default: standard }) => {
      const notes = [
        builtin ? "built in" : "your own",
        ...(base === undefined ? [] : [`extends ${base}`]),
        ...(standard === true ? ["the default"] : []),
      ];
      return `${name} (${notes.join(", ")})${description === undefined ? "" : `: ${description}`}`;
    }),
    `Print with one: ${COMMAND} render request.json --template <name> --output report.pdf`,
  ]);
}

/** Writes the list to `stdout`, then fails with every problem of the broken templates, if any. */
export function showTemplates(settings: Settings, json: boolean, stdout: Io["stdout"]): void {
  stdout.write(templatesText(settings, json));
  const broken = settings.templates.broken.length;
  if (broken === 0) return;
  throw new CliError({
    code: "template-broken",
    message: `${String(broken)} template${broken === 1 ? " is" : "s are"} broken${settings.templates.broken.some(({ partly }) => partly !== undefined) ? "" : " and cannot be used"}.`,
    settings: folderProblems(settings)
      .filter(({ code }) => code === "template-broken")
      .map(({ source, message }) => ({ source, message })),
  });
}
