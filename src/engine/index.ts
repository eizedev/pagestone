// The engine: data, a report schema and design tokens in, a PDF out. It imports nothing from
// cli, server or mcp, so each of them can use it alone (eslint.config.js checks it).

// the default design tokens as CSS text, for code that draws without CSS (charts, SVG)
export { tokens } from "./tokens/generated/default.ts";
// the JSON Schemas with an $id from a base URL, and the validation of what a caller sends
export { buildSchemas, DEFAULT_SCHEMA_BASE } from "./schema/schemas.ts";
export { validateReport, validateRequest, validateTokens } from "./schema/validate.ts";
export type { SchemaError } from "./schema/errors.ts";
export type { Validation } from "./schema/validate.ts";
export type { Report } from "./schema/report.ts";
export type { RenderRequest, TokenDocument } from "./schema/request.ts";
