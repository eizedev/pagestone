// The command `template preview`: prints a sample report with a template, or a request of the
// caller's, to look at it. The PDF has a name of its own, <template>-preview.pdf, so that printing
// again and again replaces nothing but the preview before.
import { realpath } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { PREVIEW_REPORT, type Settings } from "../engine/index.ts";
import { render, type Asked, type Io, type RenderFlags } from "./commands.ts";
import { COMMAND, nextCommand } from "./name.ts";
import { jsonLine, textLines } from "./output.ts";
import { EXIT_CODES, usageError, type ExitCode } from "./problems.ts";
import { wholeTemplate } from "./template-check.ts";
import { sourceLine, templateAround, type WholeTemplate } from "./template-option.ts";

/**
 * The file the preview goes to: `given`, or else <template>-preview.pdf in the current folder, or beside
 * the template when the current folder is the template's. A file inside a template would break it.
 */
async function outputOf(given: string | undefined, whole: WholeTemplate): Promise<string> {
  if (given === "-") return given;
  const around = await templateAround(given === undefined ? "." : dirname(given), whole);
  if (given === undefined) {
    const file = `${whole.name}-preview.pdf`;
    if (around === undefined) return file;
    return join(relative(await realpath("."), dirname(around)), file);
  }
  if (around === undefined) return given;
  throw usageError(
    `${given} lies in the folder of a template, ${around}. A template holds only its own files: the PDF would break it.`,
    "Give --output a file outside that folder.",
  );
}

/** Prints `request`, or the sample report without one, with the template `given`, a name or a folder. */
export async function previewTemplate(
  given: string,
  request: Asked | undefined,
  flags: RenderFlags,
  io: Io,
  { settings: read, name: shown }: { settings: Settings; name: string },
): Promise<ExitCode> {
  // every problem at once, as `template check` names them, not the first one of a render
  const whole = await wholeTemplate(given, read);
  const { settings, name, folder } = whole;
  const output = await outputOf(flags.output, whole);
  const asked = request ?? { example: PREVIEW_REPORT };
  await render(asked, { ...flags, template: name, output }, io, { settings, name: shown });
  if (output === "-") return EXIT_CODES.ok;
  const { command: next, line } = nextCommand(`${COMMAND} template check`, given);
  io.stdout.write(
    flags.json
      ? jsonLine({ template: name, ...(folder !== undefined && { folder }), output, next })
      : textLines([
          `Printed ${output}. Open it, change the template's files and print again.`,
          sourceLine(whole) ?? "",
          "Before others use the template, check it:",
          line,
        ]),
  );
  return EXIT_CODES.ok;
}
