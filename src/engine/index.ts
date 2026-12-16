// The engine: data, a report schema and design tokens in, a PDF out. It imports nothing from
// cli, server or mcp, so each of them can use it alone (eslint.config.js checks it).

// the default design tokens as CSS text, for code that draws without CSS (charts, SVG)
export { tokens } from "./tokens/generated/default.ts";
// printing HTML to PDF, behind an interface another engine can implement
export { PdfEngineError, type PdfEngine, type PdfEngineErrorCode } from "./pdf/pdf-engine.ts";
export { createChromiumEngine, type ChromiumEngineOptions } from "./pdf/chromium/engine.ts";
