// The command `example [name]`: writes the files of an example that comes with Pagestone
// (src/engine/examples.ts) into the current folder, says what each is and what to run next. It
// never writes over a file. `--list` names every example and writes nothing.
import { lstat, writeFile } from "node:fs/promises";
import { EXAMPLES, readExampleFile, type Example } from "../engine/index.ts";
import { COMMAND } from "./name.ts";
import { jsonLine, textLines } from "./output.ts";
import { fileError, usageError, type CliError } from "./problems.ts";
import { unwritable } from "./files.ts";

/** What to run on an example's files: the render that prints its PDF. */
function renderLine({ name, data }: Example): string {
  const sets = Object.entries(data).map(([set, file]) => ` --data ${set}=${file}`);
  return `${COMMAND} render ${name}.json${sets.join("")} --output ${name}.pdf`;
}

/** Rows of two columns, the first as wide as its longest text. */
function columns(rows: readonly (readonly [string, string])[]): string[] {
  const width = Math.max(...rows.map(([first]) => first.length));
  return rows.map(([first, second]) => `  ${first.padEnd(width)}  ${second}`);
}

/** The example `name`, or the first one without a name; a usage error for any other. */
function named(name: string | undefined): Example {
  if (name === undefined) return EXAMPLES[0];
  const found = EXAMPLES.find((example) => example.name === name);
  if (found !== undefined) return found;
  throw usageError(
    "There is no example of this name.",
    `The examples: ${EXAMPLES.map((example) => example.name).join(", ")}.`,
  );
}

/** Refuses to go on when one of `files` is in the current folder, whatever it is. */
async function refuseExisting(files: readonly string[]): Promise<void> {
  const there: string[] = [];
  for (const file of files) {
    const found = await lstat(file).then(
      () => true,
      () => false,
    );
    if (found) there.push(file);
  }
  if (there.length > 0) throw exists(there);
}

const exists = (files: readonly string[]): CliError =>
  fileError(
    "file-exists",
    `${files.join(" and ")} ${files.length === 1 ? "is" : "are"} already in this folder. No file was replaced.`,
    "Run the command in another folder, such as a new one.",
  );

/** Writes the example's files, each only where none is, also when one appears meanwhile. */
async function writeFiles(files: readonly string[]): Promise<void> {
  await refuseExisting(files);
  // all are read before the first is written: a broken installation writes nothing
  const contents = files.map((file) => ({ file, bytes: readExampleFile(file) }));
  for (const { file, bytes } of contents) {
    await writeFile(file, bytes, { flag: "wx" }).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw exists([file]);
      throw unwritable(file, error);
    });
  }
}

/** What `--list` prints: each example with what it prints, the first marked as the default. */
function listText(json: boolean): string {
  if (json) {
    const examples = EXAMPLES.map(({ name, text, files }) => ({
      name,
      text,
      files: Object.keys(files),
    }));
    return jsonLine({ examples });
  }
  return textLines([
    `Examples. "${COMMAND} example <name>" writes one into the current folder:`,
    ...columns(
      EXAMPLES.map(({ name, text }, index) => [name, index === 0 ? `${text} (the default)` : text]),
    ),
  ]);
}

/** The arguments of the command, as parsed. */
export interface ExampleOptions {
  readonly names: readonly string[];
  readonly list: boolean;
  readonly json: boolean;
}

/** Writes an example's files, or lists the examples; returns what goes to standard output. */
export async function exampleText({ names, list, json }: ExampleOptions): Promise<string> {
  if (names.length > (list ? 0 : 1)) {
    throw usageError(
      list ? "--list takes no name." : "Give one name.",
      `Run "${COMMAND} example --help" for the usage.`,
    );
  }
  if (list) return listText(json);
  const example = named(names[0]);
  const files = Object.keys(example.files);
  await writeFiles(files);
  const next = renderLine(example);
  if (json) return jsonLine({ example: example.name, files, next });
  return textLines([
    "Wrote into this folder:",
    ...columns(Object.entries(example.files)),
    "Next, print it:",
    `  ${next}`,
    `More examples: ${COMMAND} example --list`,
  ]);
}
