import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { tools } from "./tools.js";
import { handleToolCall } from "./toolHandlers.js";
import { runWithRequestContext } from "../lib/requestContext.js";
import { createRateLimiter, envInt } from "../lib/rateLimit.js";

// Tool calls are charged per caller key, like the REST routes they mirror
// (RAG, model inference, LLM answers). Shared by every session in the process.
const toolLimiter = createRateLimiter({ name: "mcp-tools", limit: () => envInt("RATE_MCP_TOOLS_PER_MINUTE", 60), windowMs: 60_000 });

/** Header value from the SDK's request info: a Headers object or a plain lower-cased record. */
function headerValue(headers: unknown, name: string): string | undefined {
  if (!headers || typeof headers !== "object") return undefined;
  const h = headers as { get?: (n: string) => string | null } & Record<string, unknown>;
  if (typeof h.get === "function") return h.get(name) ?? undefined;
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? (typeof v[0] === "string" ? v[0] : undefined) : typeof v === "string" ? v : undefined;
}

export type McpServerOptions = {
  /** May call the corpus ingest and training tools. True for the local stdio transport. */
  admin?: boolean;
  /** Key the LLM quota is charged to ("mcp:<key hash>" or "stdio"). */
  callerKey?: string;
};

export function createMcpServer(opts: McpServerOptions = {}) {
  const admin = opts.admin === true;
  const callerKey = opts.callerKey ?? "mcp:anonymous";
  const server = new Server(
    {
      name: "agents-assemble-sharp-mcp",
      version: "0.1.0"
    },
    {
      capabilities: {
        tools: {},
        experimental: {
          // SHARP-on-MCP: advertise that FHIR context is required.
          fhir_context_required: { value: true }
        }
      }
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: tools.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
        inputSchema: t.inputSchema
      }))
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const parsed = req.params;
    const headers = extra?.requestInfo?.headers;
    // Only keys that are present, so header values never blank out _meta.
    const metaFromHeaders = Object.fromEntries(
      (["X-FHIR-Server-URL", "X-FHIR-Access-Token", "X-Patient-ID"] as const)
        .map((n) => [n, headerValue(headers, n)] as const)
        .filter(([, v]) => v !== undefined)
    );

    const limit = toolLimiter.check(callerKey);
    if (!limit.allowed) {
      return {
        isError: true,
        content: [{ type: "text" as const, text: `Too many tool calls; retry in ${Math.ceil(limit.retryAfterMs / 1000)} seconds.` }]
      };
    }

    return await runWithRequestContext({ userId: null, callerKey }, () =>
      handleToolCall({
        toolName: parsed.name,
        toolArguments: parsed.arguments ?? {},
        meta: { ...(parsed._meta as any), ...(metaFromHeaders as any) },
        admin
      })
    );
  });

  return server;
}

export async function startStdioServer() {
  // A local process on the operator's machine: full access, like the CLI scripts.
  const server = createMcpServer({ admin: true, callerKey: "stdio" });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

