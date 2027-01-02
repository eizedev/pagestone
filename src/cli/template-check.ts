// The command `template check`: every problem of a template, each with its file and its place, or that
// it can be used, with what looks poor in print. It prints no PDF and needs no print browser.
import {
  brokenNamed,
  builtinTemplates,
  designFindings,
  shownAt,
  type Settings,
  type Template,
} from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { COMMAND, nextCommand } from "./name.ts";
import { jsonLine, textLines } from "./output.ts";
import { CliError, EXIT_CODES, type ExitCode } from "./problems.ts";
import {
  chosenTemplate,
  newTo,
  sourceLine,
  type ChosenTemplate,
  type WholeTemplate,
} from "./template-option.ts";

type BrokenTemplate = Settings["templates"]["broken"][number];

/** The broken template whose logo `template` shows: itself or one it extends, or undefined. */
function brokenLogoOf(
  { broken }: Settings["templates"],
  template: Template,
): BrokenTemplate | undefined {
  const { logo } = template.look ?? {};
  if (logo === undefined || !("problem" in logo)) return undefined;
  for (let at: Template | undefined = template; at !== undefined; at = at.base) {
    const entry = brokenNamed(broken, at.name);
    if (entry !== undefined) return entry;
  }
  return undefined;
}

/** How many of `what` are listed, with "at least" where there are `more`. */
function counted(listed: number, what: string, more = false): string {
  const count = listed === 1 ? `a ${what}` : `${String(listed)} ${what}s`;
  return more ? `at least ${count}` : count;
}

/** The problems of the template a command line names, with the folder that was read. */
function brokenError(
  { name, folder }: ChosenTemplate,
  { problems, file, partly, more }: BrokenTemplate,
): CliError {
  const count = counted(problems.length, "problem", more);
  const at = folder === undefined ? "" : ` in ${folder}`;
  return new CliError({
    code: "template-broken",
    message:
      partly === undefined
        ? `The template ${name}${at} has ${count} and cannot be used.`
        : `The logo of the template ${name}${at} is broken. ${partly}`,
    settings: problems.map(({ path, message, file: other = file }) => ({
      source: path === "" ? other : `${other} at ${path}`,
      message,
    })),
    hint: "Correct the files and check again: one mistake can hide another.",
  });
}

/**
 * The template `given`, a name or a folder, with the settings it is on offer in. Throws a CliError with
 * every problem of a broken one, and for a name nothing has.
 */
export async function wholeTemplate(given: string, read: Settings): Promise<WholeTemplate> {
  const chosen = await chosenTemplate(given, read);
  const { settings, name } = chosen;
  const { catalogue = builtinTemplates() } = settings.templates;
  const template = Object.hasOwn(catalogue, name) ? catalogue[name] : undefined;
  const broken =
    brokenNamed(settings.templates.broken, name) ??
    (template && brokenLogoOf(settings.templates, template));
  if (broken !== undefined) throw brokenError(chosen, broken);
  if (template !== undefined) return { ...chosen, template };
  throw new CliError({
    code: "template-unknown",
    message: `There is no template ${shownAt(given)}: no folder of this name here is a template, and none of the templates on offer has it.`,
    hint: `Use one of: ${Object.keys(catalogue).join(", ")}. Or make one with "${COMMAND} template new".`,
  });
}

const LIST = new Intl.ListFormat("en-GB");

/** How `template` gets to a server whose settings are `read`; nothing for one that is on offer there. */
function serverLines(read: Settings, whole: WholeTemplate): string[] {
  const names = newTo(read, whole).map((name) => shownAt(name));
  if (names.length === 0) return [];
  const folders = names.length === 1 ? "the folder" : "the folders";
  return [
    `For a server, copy ${folders} ${LIST.format(names)} into the one its setting templates.dir names.`,
  ];
}

/** Checks the template `given`, a name or a folder, and says so, with what to do next. */
export async function checkTemplate(
  given: string,
  io: Io,
  read: Settings,
  json: boolean,
): Promise<ExitCode> {
  const whole = await wholeTemplate(given, read);
  const { name, folder, template } = whole;
  const { catalogue, default: standard } = read.templates;
  const { warnings, more } = designFindings(template, catalogue?.[standard]?.look);
  if (json) {
    io.stdout.write(
      jsonLine({
        valid: true,
        template: name,
        ...(folder !== undefined && { folder }),
        ...(warnings.length > 0 && { warnings }),
      }),
    );
    return EXIT_CODES.ok;
  }
  io.stdout.write(
    textLines([
      warnings.length === 0
        ? `The template ${shownAt(name)} is right and can be used.`
        : `The template ${shownAt(name)} can be used, with ${counted(warnings.length, "warning", more)}:`,
      ...warnings.flatMap(({ file, path, message, code, hint }) => [
        `  ${path === undefined ? file : `${file} at ${path}`}: ${message} (${code})`,
        `    ${hint}`,
      ]),
      sourceLine(whole) ?? "",
      "Next, look at it:",
      nextCommand(`${COMMAND} template preview`, given).line,
      `To print a report of yours with it, give "${COMMAND} render" the option --template, with the same name or folder.`,
      ...serverLines(read, whole),
    ]),
  );
  return EXIT_CODES.ok;
}
