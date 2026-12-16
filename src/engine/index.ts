// The engine: data, a report schema and design tokens in, a PDF out. It imports nothing from
// cli, server or mcp, so each of them can use it alone (eslint.config.js checks it).

// the default design tokens as CSS text, for code that draws without CSS (charts, SVG)
export { tokens } from "./tokens/generated/default.ts";
