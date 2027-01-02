// The fields a release took out of a request and of a report description. One that is still sent is
// refused like any field the schema does not know, with what to do in its place
// (docs/upgrading.md#tokens-in-requests-and-reports).
import type { SchemaError } from "./errors.ts";

/** What to do with each field that is gone, by its path. */
const REMOVED: Readonly<Record<string, string>> = {
  "/tokens":
    "Put the value of tokens, as it is, as design.json into the folder of a template, and name that template in `template`. Then remove the field.",
};

/** `error` with what to do, where it is about a field that is gone. */
export const removedField = (error: SchemaError): SchemaError =>
  error.code === "additionalProperties" && Object.hasOwn(REMOVED, error.path)
    ? {
        ...error,
        message: "Is not a field any more: the look comes from a template.",
        hint: REMOVED[error.path] ?? error.hint,
      }
    : error;
