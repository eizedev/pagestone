// The list of the templates a request may name (docs/reference/templates.md#the-list), the same on
// every interface. Everything in it is the operator's or Pagestone's own.
import type { Scope } from "../auth/scopes.ts";
import type { Catalogue } from "./catalogue.ts";
import { builtinTemplates, DEFAULT_TEMPLATE } from "./builtin.ts";

/** A template as the list shows it. */
export interface ListedTemplate {
  readonly name: string;
  readonly description?: string;
  /** Whether it comes with Pagestone; the others are the operator's. */
  readonly builtin: boolean;
  /** The template it extends, for one that does. */
  readonly extends?: string;
  /** Set on the one that prints a request that names none. */
  readonly default?: true;
}

/** The templates, the built-in ones first. */
export function listTemplates({
  catalogue = builtinTemplates(),
  default: standard = DEFAULT_TEMPLATE,
}: {
  readonly catalogue?: Catalogue | undefined;
  readonly default?: string;
}): { readonly templates: readonly ListedTemplate[] } {
  const builtin = builtinTemplates();
  return {
    templates: Object.values(catalogue).map(({ name, description, base }) => ({
      name,
      ...(description !== undefined && { description }),
      builtin: Object.hasOwn(builtin, name),
      ...(base !== undefined && { extends: base.name }),
      ...(name === standard && { default: true as const }),
    })),
  };
}

/** The scopes that open the list: whoever prints a report or writes one names a template. */
export const TEMPLATE_LIST_SCOPES = [
  "render",
  "reports:create",
  "reports:change",
  "reports:manage",
] as const satisfies readonly Scope[];

/** The list for the OpenAPI document and the MCP tool's output schema. */
export const TEMPLATE_LIST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["templates"],
  properties: {
    templates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "builtin"],
        properties: {
          name: { type: "string", description: "What a request gives as its template." },
          description: { type: "string" },
          builtin: {
            type: "boolean",
            description: "Whether it comes with the software; the others are the operator's.",
          },
          extends: { type: "string", description: "The template it builds on, if it does." },
          default: {
            const: true,
            description: "Set on the template of a request that names none.",
          },
        },
      },
    },
  },
} as const;
