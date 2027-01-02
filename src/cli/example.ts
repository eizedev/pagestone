// The command `example [name]`: writes the files of an example that comes with Pagestone
// (src/engine/examples.ts) into the current folder, says what each is and what to run next. It
// never writes over a file, and writes nothing where the command it names would write over a PDF.
// `--list` names every example and writes nothing.
import { EXAMPLES, type Example } from "../engine/index.ts";
import { COMMAND } from "./name.ts";
import { browserNote } from "./browser.ts";
import { refuseExisting, writeFiles } from "./new-files.ts";
import { columns, jsonLine, textLines } from "./output.ts";
import { usageError } from "./problems.ts";

/** The PDF of an example, as the command it names writes it. */
const pdfOf = ({ name }: Example): string => `${name}.pdf`;

/** What to run on an example's files: the render that prints its PDF. */
function renderLine(example: Example): string {
  const { name, data } = example;
  const sets = Object.entries(data).map(([set, file]) => ` --data ${set}=${file}`);
  return `${COMMAND} render ${name}.json${sets.join("")} --output ${pdfOf(example)}`;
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

const HINT = "Run the command in another folder, such as a new one.";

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
    ...browserNote(),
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
  await refuseExisting([...files, pdfOf(example)], HINT);
  await writeFiles(
    files.map((file) => ({ path: file, from: file })),
    schemaBase,
    HINT,
  );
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
