// The JSON Schema of the configuration file, made from SETTINGS, so an editor completes and checks
// the file with the same keys, ranges and defaults the check applies (check.ts). scripts/schemas.ts
// publishes it beside the schemas of the documents a caller sends; it is the operator's, so the
// server neither serves nor validates against it.
import { ISSUER_LIMITS } from "../auth/issuers.ts";
import { GRANTS } from "../auth/scopes.ts";
import { TOKEN_NAME_LENGTH } from "../auth/tokens.ts";
import { DRAFT } from "../schema/build.ts";
import { MEASURED_IN } from "./ceilings.ts";
import { UNBOUNDED } from "./define.ts";
import { pathSetting } from "./kinds.ts";
import { MEANINGS } from "./meanings.ts";
import { SETTINGS, type IntegerSetting, type Setting } from "./settings.ts";

export const CONFIG_FILE = "config-1.json";

/** The description of a group of keys, by its key. */
const GROUP_TEXT: Readonly<Record<string, string>> = {
  limits:
    "The limits of a render: the size of a request, its time, the print budget and the limits of each block.",
  "limits.budget": "The print budget: what a whole report may print, over all its blocks.",
  "limits.block": "The limits of each block. Leave one out to keep a template's own value.",
  "limits.data": "The limits of each data set, and of all data sets of a request together.",
  "limits.text": "The limits of each text block of Markdown or HTML.",
  "limits.diagram": "The limits of each diagram block.",
  "limits.chart": "The limits of each chart block.",
  "limits.concurrency":
    "How many renders the REST server runs at once, and how many requests may wait for one.",
  server:
    "How the REST server listens: its port, its address and whether it may go without sign-in.",
  jobs: "The jobs of the REST server: their time limit, how long and where their PDFs are kept, and how many there may be.",
  log: "What the REST server logs on standard error, and how.",
  auth: "How the REST server signs callers in.",
  docs: "Whether the REST server serves the docs that come with the container image under /docs/.",
  webhooks:
    "Whether a caller may give a job a webhook, the keys that sign it and the hosts it may reach.",
  render:
    "How every render answers what looks poor: from which level it fails instead of printing, and whether its problems name columns and data sets.",
  browser:
    "Whether a missing print browser is installed without asking, and the sandbox it prints in.",
  branding: "The name, links and texts people see in place of the defaults.",
  locale:
    "The operator's locale defaults for every render. A request's own locale settings come first.",
  design: "The operator's design, for every report that has none of its own.",
  fonts: "The operator's own fonts, which a design may name beside the bundled ones.",
  templates:
    "The operator's own templates, offered beside the built-in ones, and the default template.",
  reports: "The reports on the server, which a request names in place of its own.",
  folders:
    "How the server takes over changes in the operator's templates, reports, fonts, design and logo.",
  storage: "The folder of the server's own that outlives a restart.",
};

/** One entry of auth.tokens, as tokens.ts checks it. */
const TOKEN_ENTRY = {
  type: "object",
  additionalProperties: false,
  required: ["name", "sha256", "scopes"],
  properties: {
    name: {
      type: "string",
      minLength: 1,
      maxLength: TOKEN_NAME_LENGTH,
      pattern: "^\\S(.*\\S)?$",
      description: "Unique. It names the caller in the log, and owns its jobs without an owner.",
    },
    owner: {
      type: "string",
      minLength: 1,
      maxLength: TOKEN_NAME_LENGTH,
      pattern: "^\\S(.*\\S)?$",
      description:
        "The name that owns the token's reports and jobs, by default its own. A token that replaces another gets that one's owner, or its name if it has none.",
    },
    sha256: {
      type: "string",
      // the last character holds 4 bits of the hash and 2 unused ones, which are 0
      pattern: "^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$",
      description: "The SHA-256 of the token in base64url, as the command token new prints it.",
    },
    scopes: {
      type: "array",
      uniqueItems: true,
      items: { enum: [...GRANTS] },
      description: "What the token allows. A token without a scope reaches only the open routes.",
    },
    expires: {
      type: "string",
      format: "date",
      description: "The last day the token is valid, in UTC. Without it, the token has no end.",
    },
  },
} as const;

/** A text of one line, at most `max` characters. */
const line = (max: number, description: string) => ({
  type: "string",
  minLength: 1,
  maxLength: max,
  description,
});

/** One entry of auth.issuers, as issuers.ts checks it. */
const ISSUER_ENTRY = {
  type: "object",
  additionalProperties: false,
  required: ["issuer", "scopes"],
  properties: {
    issuer: {
      ...line(
        ISSUER_LIMITS.issuerLength,
        "Unique. Matched exactly against a token's iss, a trailing slash included.",
      ),
      format: "uri",
      pattern: "^https?://",
    },
    audience: {
      description:
        "A value, or a list of values, of which a token's aud must hold one. Optional with server.publicUrl: a token for its MCP resource signs in too.",
      oneOf: [
        line(ISSUER_LIMITS.textLength, "A value of a token's aud."),
        {
          type: "array",
          minItems: 1,
          maxItems: ISSUER_LIMITS.audiences,
          uniqueItems: true,
          items: line(ISSUER_LIMITS.textLength, "A value of a token's aud."),
        },
      ],
    },
    scopes: {
      type: "object",
      additionalProperties: false,
      required: ["claim", "map"],
      description: "The values of one claim of the token, mapped to scopes.",
      properties: {
        claim: line(ISSUER_LIMITS.textLength, "The claim, such as groups."),
        map: {
          type: "object",
          maxProperties: ISSUER_LIMITS.mapValues,
          description:
            "A value of the claim and the scopes it gives. A value not listed gives none.",
          additionalProperties: { type: "array", uniqueItems: true, items: { enum: [...GRANTS] } },
        },
      },
    },
  },
} as const;

/**
 * What is known of a setting's ceiling, as the reference page states it: its measured reason, the
 * bound of the runtime where none is measured, or none.
 */
export function ceilingOf({ maxReason, measured }: IntegerSetting): string {
  if (maxReason === null) return "no ceiling";
  return measured ? maxReason : `the range stops at ${maxReason}`;
}

/** What the schema adds to a whole-number setting's description about its ceiling, or "". */
function ceilingNote(setting: IntegerSetting): string {
  if (setting.maxReason === null) return "";
  return setting.measured
    ? ` Its ceiling, ${MEASURED_IN}: ${ceilingOf(setting)}.`
    : ` Its range stops at ${setting.maxReason}.`;
}

type Node = { type: string | string[]; description: string; [key: string]: unknown };

/** A list setting as a property, empty by default. */
function namesLeaf(setting: Extract<Setting, { kind: "names" }>, description: string): Node {
  const path = setting.of === "path";
  return {
    type: "array",
    description: `${description} The variable separates them ${path ? "as PATH does" : "by commas"}.`,
    maxItems: setting.max,
    items: { type: "string", description: path ? "A path." : "A host name." },
    default: [],
  };
}

/** A list of the sign-in, set only in the file: the static tokens or the issuers. */
function signInLeaf(setting: Extract<Setting, { kind: "tokens" | "issuers" }>): Node {
  return {
    type: "array",
    description: `${meaningOf(setting.key)} Set only in this file. Without auth.tokens and auth.issuers, the server has no sign-in.`,
    ...(setting.kind === "tokens"
      ? { items: TOKEN_ENTRY }
      : { items: ISSUER_ENTRY, maxItems: ISSUER_LIMITS.issuers }),
  };
}

/** What a setting does (meanings.ts); a TypeError for a key without one, which the schema test catches. */
function meaningOf(key: string): string {
  const meaning = MEANINGS[key];
  if (meaning === undefined)
    throw new TypeError(`The setting ${key} has no meaning in meanings.ts.`);
  return meaning;
}

/** One setting as a property of its kind, with its default. */
function leaf(setting: Setting): Node {
  if (setting.kind === "tokens" || setting.kind === "issuers") return signInLeaf(setting);
  const where =
    setting.variable === null
      ? "Set only in this file."
      : `The environment variable ${setting.variable} wins over this file.`;
  const description = `${meaningOf(setting.key)} ${where}`;
  switch (setting.kind) {
    case "integer":
      return {
        type: "integer",
        description: description + ceilingNote(setting),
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
    // no default: what it is without one, such as the server's own folder, is no value to write
    case "folder":
      return {
        type: "string",
        description: `${description} The path of a folder; without it, ${setting.unset}.`,
      };
    case "choice":
      return { type: "string", description, enum: setting.values, default: setting.default };
    case "names":
      return namesLeaf(setting, description);
    case "url":
      return {
        type: "string",
        description: `${description} The http or https address callers reach the server at, without a query; empty for the Host a request names.`,
        default: "",
      };
    case "line":
      return textLeaf(setting, description);
  }
}

/** A setting of one line of text as a property, also `none` or null where that switches it off. */
function textLeaf(setting: Extract<Setting, { kind: "line" }>, description: string): Node {
  const allowed = setting.allowed.replaceAll("`", "");
  const off = setting.off ? '; "none" or null for none' : "";
  // a default that holds only while branding.name is Pagestone stays in `default`, out of the words
  const unset =
    setting.nameDefault !== undefined
      ? " None once branding.name is set to another name."
      : setting.default === null && setting.unset !== "none"
        ? ` Without it: ${setting.unset}.`
        : "";
  const fallback = setting.nameDefault ?? setting.default;
  return {
    type: setting.off ? ["string", "null"] : "string",
    description: `${description} ${allowed[0]?.toUpperCase() ?? ""}${allowed.slice(1)}${off}.${unset}`,
    ...(setting.off ? {} : { minLength: 1 }),
    maxLength: setting.maxLength,
    ...(fallback === null ? {} : { default: fallback }),
  };
}

/** What the schema adds to a setting that names a file or a folder, as check.ts resolves it. */
const RELATIVE = "A relative path counts from the folder of this file.";

/** One setting as a property, with what a relative path means where it names a file or a folder. */
function property(setting: Setting): Node {
  const node = leaf(setting);
  return pathSetting(setting) ? { ...node, description: `${node.description} ${RELATIVE}` } : node;
}

/** The description of a group; a TypeError for a group without one, which the schema test catches. */
function groupText(key: string): string {
  const text = GROUP_TEXT[key];
  if (text === undefined) throw new TypeError(`The group ${key} has no description in schema.ts.`);
  return text;
}

/** The object of the group `key`, its groups and settings nested as their keys are. */
function group(key: string): Node {
  const properties: Record<string, Node> = {};
  for (const setting of SETTINGS.filter((each) => each.key.startsWith(`${key}.`))) {
    const [name = "", ...rest] = setting.key.slice(key.length + 1).split(".");
    if (rest.length === 0) properties[name] = property(setting);
    else properties[name] ??= group(`${key}.${name}`);
  }
  return {
    type: "object",
    description: groupText(key),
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
      auth: group("auth"),
      docs: group("docs"),
      webhooks: group("webhooks"),
      render: group("render"),
      browser: group("browser"),
      branding: group("branding"),
      locale: group("locale"),
      design: group("design"),
      fonts: group("fonts"),
      templates: group("templates"),
      reports: group("reports"),
      folders: group("folders"),
      storage: group("storage"),
    },
  };
}
