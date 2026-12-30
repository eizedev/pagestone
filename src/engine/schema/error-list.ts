// The errors of a document as an answer gives them: the first LIMITS.errors, and a last one that
// counts the rest. A check of a long text can find hundreds of thousands, so it adds them one by one
// and only those an answer shows are kept.
import type { SchemaError } from "./errors.ts";
import { LIMITS } from "./limits.ts";

/** Takes one error of a check. */
export type AddError = (error: SchemaError) => void;

export class ErrorList {
  readonly #shown: SchemaError[] = [];
  #count = 0;

  /** How many errors were found, also those that are not kept. */
  get count(): number {
    return this.#count;
  }

  readonly add: AddError = (error) => {
    this.#count += 1;
    if (this.#shown.length < LIMITS.errors) this.#shown.push(error);
  };

  /** The errors to answer with. */
  list(): SchemaError[] {
    const rest = this.#count - this.#shown.length;
    if (rest === 0) return [...this.#shown];
    const more = {
      path: "",
      schemaPath: "",
      code: "moreErrors",
      message: `${String(rest)} more errors are not shown.`,
      hint: "Fix the errors above, then check the document again.",
    };
    return [...this.#shown, more];
  }
}
