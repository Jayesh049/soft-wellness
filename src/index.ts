import "../scripts/load-env-override.mjs";

import { createMcpServer, startStdioServer } from "./mcp/server.js";
import { startHttpTransport } from "./mcp/httpServer.js";
import { isJwtSecretConfigured } from "./api/platformAuth.js";

if (!isJwtSecretConfigured()) {
  console.warn(
    "[SECURITY] JWT_SECRET is not set or uses the insecure default. " +
    "Set a strong JWT_SECRET (≥16 chars) in your environment before deploying to production."
  );
}

const transport = (process.env.MCP_TRANSPORT ?? "stdio").toLowerCase();
if (transport === "http" || process.env.MCP_HTTP_PORT || process.env.PORT) {
  const server = createMcpServer();
  await startHttpTransport(server, { includeRestApi: true });
} else {
  await startStdioServer();
}

