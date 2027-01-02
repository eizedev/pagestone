// The example templates that come with Pagestone, each a folder in examples/templates/ as an operator
// makes one (docs/getting-started/own-template.md). This list is the one place that names them: the
// commands `template new` and `template example` write their files, and the tests and the docs read
// the same ones. Their files are read with readExampleFile (examples.ts).

/** The files of a template's folder, each with what it is, in the order a reader meets them. */
type TemplateFiles = Readonly<Record<string, string>>;

/** An example template: a folder that prints without a change. */
export interface TemplateExample {
  readonly name: string;
  /** One line: what it shows. */
  readonly text: string;
  /** The example it extends, which prints with it and is written beside it. */
  readonly extends?: string;
  readonly files: TemplateFiles;
}

/** What `template new` writes: the smallest template, under the name it is given. */
export const NEW_TEMPLATE: TemplateFiles = {
  "design.json": "the colours: the accent, the headings, the diagrams and the charts",
  "logo.svg": "a placeholder: put your logo here",
};

/** Every example template. The first is the one the command writes without a name. */
export const TEMPLATE_EXAMPLES: readonly [TemplateExample, ...TemplateExample[]] = [
  {
    name: "company",
    text: "a finished company design: cover, header with the logo, footer, tables and charts",
    files: {
      "template.json": "what the template is, its header and its footer",
      "design.json": "the colours, the text sizes and the page's margins",
      "logo.svg": "the logo, on the cover and in the header",
      "layout.css": "the layout: cover, titles, key figures and tables",
      "cover.svg": "the picture on the cover, which layout.css names",
    },
  },
  {
    name: "customer",
    text: "the company's layout in the colours and with the logo of a customer",
    extends: "company",
    files: {
      "template.json": "what the template extends, and its footer",
      "design.json": "the customer's colours",
      "logo.svg": "the customer's logo",
    },
  },
  {
    name: "colors",
    text: "your colours and your logo in the built-in layout",
    files: {
      "template.json": "what the template is, in one line",
      "design.json": "the colours: the accent, the headings, the diagrams and the charts",
      "logo.svg": "the logo, on the cover",
    },
  },
];

/** Where a file of the example template `name`, or of "new", lies in examples/. */
export const templateFile = (name: string, file: string): string => `templates/${name}/${file}`;

/** The sample report `template preview` prints, in examples/. */
export const PREVIEW_REPORT = "templates/preview.json";

/**
 * Every file of examples/templates/, each as readExampleFile takes it.
 *
 * @internal exported for the check of what the package holds
 */
export const TEMPLATE_FILES: readonly string[] = [
  PREVIEW_REPORT,
  ...[{ name: "new", files: NEW_TEMPLATE }, ...TEMPLATE_EXAMPLES].flatMap(({ name, files }) =>
    Object.keys(files).map((file) => templateFile(name, file)),
  ),
];
