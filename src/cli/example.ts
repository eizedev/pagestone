// The command `example [name]`: writes the files of an example that comes with Pagestone
// (src/engine/examples.ts) into the current folder, says what each is and what to run next. It
// never writes over a file, and writes nothing where the command it names would write over a PDF.
// `--list` names every example and writes nothing.
import { lstat, rm, writeFile } from "node:fs/promises";
import { EXAMPLES, printBrowser, readExampleFile, type Example } from "../engine/index.ts";
import { COMMAND } from "./name.ts";
import { jsonLine, textLines } from "./output.ts";
import { fileError, usageError, type CliError } from "./problems.ts";
import { unwritable } from "./files.ts";

/** The PDF of an example, as the command it names writes it. */
const pdfOf = ({ name }: Example): string => `${name}.pdf`;

/** What to run on an example's files: the render that prints its PDF. */
function renderLine(example: Example): string {
  const { name, data } = example;
  const sets = Object.entries(data).map(([set, file]) => ` --data ${set}=${file}`);
  return `${COMMAND} render ${name}.json${sets.join("")} --output ${pdfOf(example)}`;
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

const LIST = new Intl.ListFormat("en-GB");

const exists = (files: readonly string[]): CliError =>
  fileError(
    "file-exists",
    `${LIST.format(files)} ${files.length === 1 ? "is" : "are"} already in this folder. No file was replaced.`,
    "Run the command in another folder, such as a new one.",
  );

/**
 * Writes `files`, each only where none is, also when one appears meanwhile. Writes all or none:
 * when one cannot be written, such as on a full disk, those written before it are removed.
 */
async function writeFiles(files: readonly string[], schemaBase: string): Promise<void> {
  // all are read before the first is written: a broken installation writes nothing
  const contents = files.map((file) => ({ file, bytes: readExampleFile(file, schemaBase) }));
  const written: string[] = [];
  for (const { file, bytes } of contents) {
    try {
      await writeFile(file, bytes, { flag: "wx" });
    } catch (error) {
      const taken = (error as NodeJS.ErrnoException).code === "EEXIST";
      // a file that was there is somebody's own; a broken one is ours, and may not exist
      const ours = taken ? written : [...written, file];
      await Promise.all(ours.map((each) => rm(each, { force: true }).catch(() => undefined)));
      throw taken ? exists([file]) : unwritable(file, error);
    }
    written.push(file);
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

/** What a reader would else find out by a surprise: a line for each that is so here. */
function notes({ name, data }: Example): string[] {
  const [file] = Object.values(data);
  return [
    ...(printBrowser().state === "installed"
      ? []
      : [
          "The print browser is missing: the first render downloads it, or says how to install it.",
        ]),
    ...(file === undefined
      ? []
      : [`Key figures and texts stand in ${name}.json: they do not follow ${file}.`]),
  ];
}

/** The options of the command, as parsed. */
export interface ExampleOptions {
  readonly list?: boolean;
  readonly json?: boolean;
}

/**
 * Writes the files of the example `names` holds, or lists the examples; returns what goes to
 * standard output. `schemaBase` is where this installation has its schemas.
 */
export async function exampleText(
  names: readonly string[],
  { list = false, json = false }: ExampleOptions,
  schemaBase: string,
): Promise<string> {
  if (names.length > (list ? 0 : 1)) {
    throw usageError(
      list ? "--list takes no name." : "Give one name.",
      `Run "${COMMAND} example --help" for the usage.`,
    );
  }
  if (list) return listText(json);
  const example = named(names[0]);
  const files = Object.keys(example.files);
  await refuseExisting([...files, pdfOf(example)]);
  await writeFiles(files, schemaBase);
  const next = renderLine(example);
  if (json) return jsonLine({ example: example.name, files, next });
  return textLines([
    "Wrote into this folder:",
    ...columns(Object.entries(example.files)),
    "Next, print it:",
    `  ${next}`,
    ...notes(example),
    `More examples: ${COMMAND} example --list`,
  ]);
}
