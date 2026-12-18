// The answers the OpenAPI document (openapi.ts) describes again and again, shared with the routes
// that describe themselves beside their code (schemas.ts).

/** An answer that is a problem, with why it comes. */
export const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } },
});

/** A JSON answer of `schema`, described as `description`. */
export const jsonAnswer = (description: string, schema: object) => ({
  description,
  content: { "application/json": { schema } },
});
