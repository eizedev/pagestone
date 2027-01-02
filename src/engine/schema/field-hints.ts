// What to do about a field that a request or a report description does not take, where the list of the
// fields there says too little: one a release took out (docs/upgrading.md#tokens-in-requests-and-reports),
// and what of a template only its folder can hold.
import type { SchemaError } from "./errors.ts";

const TOKENS = "/tokens";
const IN_TEMPLATE = /^\/template\/[^/]+$/;

/** What to do with the value of `tokens`: a request can hold it, a report on the server names a template. */
const MOVED = {
  request:
    "Move its value, as it is, to `template.design`. If the request names a template, that name goes to `template.extends`.",
  description:
    "Put its value, as it is, as design.json into the folder of a new template. Its template.json needs `extends` with the template the report named, or else the operator's default one: without it, the layout is lost. Then name the new template in `template`, and remove the field. If you have no access to the server's templates, ask the operator for the template.",
};

/** `error` of a `document` with what to do, where it is about one of these fields. */
export function withFieldHint(error: SchemaError, document: keyof typeof MOVED): SchemaError {
  if (error.code !== "additionalProperties") return error;
  if (error.path === TOKENS) {
    const message = "Is not a field any more: the look comes from a template.";
    return { ...error, message, hint: MOVED[document] };
  }
  if (!IN_TEMPLATE.test(error.path)) return error;
  return {
    ...error,
    message: "Cannot be sent with a request.",
    hint: "Remove it. A request sends only `extends` and `design`; a layout, CSS, a logo, a header or a picture belongs in a template's folder on the server.",
  };
}
