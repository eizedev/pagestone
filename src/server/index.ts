// The REST service. It uses the engine and imports nothing from cli or mcp (eslint.config.js
// checks it).
export { startServer, type RunningServer, type StartOptions } from "./start.ts";
