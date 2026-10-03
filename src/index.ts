import "../scripts/load-env-override.mjs";

import { validateEnvOrExit } from "./config/env.js";
import { createMcpServer, startStdioServer } from "./mcp/server.js";
import { startHttpTransport } from "./mcp/httpServer.js";

const transport = (process.env.MCP_TRANSPORT ?? "stdio").toLowerCase();
const httpMode = transport === "http" || Boolean(process.env.MCP_HTTP_PORT) || Boolean(process.env.PORT);

// An unsafe configuration (no real JWT secret for the API, a research override
// in production, a malformed URL) stops the process here, before anything listens.
validateEnvOrExit({ role: httpMode ? "api" : "stdio" });

if (httpMode) {
  const server = createMcpServer();
  await startHttpTransport(server, { includeRestApi: true });
} else {
  await startStdioServer();
}

