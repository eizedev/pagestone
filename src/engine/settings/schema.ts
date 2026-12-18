// The JSON Schema of the configuration file, made from SETTINGS, so an editor completes and checks
// the file with the same keys, ranges and defaults the check applies (check.ts). scripts/schemas.ts
// publishes it beside the schemas of the documents a caller sends; it is the operator's, so the
// server neither serves nor validates against it.
import { DRAFT } from "../schema/build.ts";
import { SETTINGS, UNBOUNDED, type IntegerSetting, type Setting } from "./settings.ts";

export const CONFIG_FILE = "config-1.json";

/** The description of a group of keys, by its key. */
const GROUP_TEXT: Readonly<Record<string, string>> = {
  limits:
    "The limits of a render: the size of a request, its time, the print budget and the limits of each block.",
  "limits.budget": "The print budget: what a whole report may print, over all its blocks.",
  "limits.block": "The limits of each block. Leave one out to keep a template's own value.",
  server:
    "How the REST server listens: its port, its address and whether it may go without sign-in.",
  jobs: "The jobs of the REST server: their time limit, how long and where their PDFs are kept, and how many there may be.",
  log: "What the REST server logs on standard error, and how.",
  docs: "Whether the REST server serves the docs that come with the container image under /docs/.",
};

/**
 * What is known of a setting's ceiling, as the reference page and the schema state it; `link`,
 * such as the issue that measures it, follows "not measured yet" in brackets.
 */
export function ceilingOf({ maxReason }: IntegerSetting, link?: string): string {
  const open = link === undefined ? "not measured yet" : `not measured yet (${link})`;
  return maxReason === null ? open : `${open}; the range stops at ${maxReason}`;
}

type Node = { type: string; description: string; [key: string]: unknown };

/** One setting as a property of its kind, with its default. */
function leaf(setting: Setting): Node {
  const description = `The setting ${setting.key}; the environment variable ${setting.variable} wins over it.`;
  switch (setting.kind) {
    case "integer":
      return {
        type: "integer",
        // a ceiling is the most a limit can take; the server's port is no limit
        description: setting.key.startsWith("limits.")
          ? `${description} Its ceiling is ${ceilingOf(setting)}.`
          : description,
        minimum: setting.min,
        // no maximum where nothing bounds a setting: a stand-in number would read as its ceiling
        ...(setting.max === UNBOUNDED ? {} : { maximum: setting.max }),
        default: setting.default,
      };
    case "boolean":
      return { type: "boolean", description, default: setting.default };
    case "host":
      return {
        type: "string",
        description: `${description} An IP address or a host name.`,
        default: setting.default,
      };
    // no default: the server's own folder is no value an operator could write
    case "folder":
      return {
        type: "string",
        description: `${description} The absolute path of a folder; without it, a new folder under the system's temporary folder at each start.`,
      };
    case "choice":
      return { type: "string", description, enum: setting.values, default: setting.default };
  }
}

/** The object of the group `key`, its groups and settings nested as their keys are. */
function group(key: string): Node {
  const properties: Record<string, Node> = {};
  for (const setting of SETTINGS.filter((each) => each.key.startsWith(`${key}.`))) {
    const [name = "", ...rest] = setting.key.slice(key.length + 1).split(".");
    if (rest.length === 0) properties[name] = leaf(setting);
    else properties[name] ??= group(`${key}.${name}`);
  }
  return {
    type: "object",
    description: GROUP_TEXT[key] ?? key,
    additionalProperties: false,
    properties,
  };
}

/** The schema of the configuration file, with its file name as its `$id`. */
export function configSchema(): object {
  return {
    $schema: DRAFT,
    $id: CONFIG_FILE,
    title: "Configuration",
    type: "object",
    additionalProperties: false,
    properties: {
      $schema: {
        type: "string",
        description:
          "The address of this schema, for editors that check the file as it is written.",
      },
      limits: group("limits"),
      server: group("server"),
      jobs: group("jobs"),
      log: group("log"),
      docs: group("docs"),
    },
  };
}
