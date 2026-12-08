---
"agents": patch
---

Security: `McpAgent` now rejects requests and WebSocket connections that did not come through `McpAgent.serve()` / `serveSSE()`. Previously, a Worker that also used `routeAgentRequest` exposed `/agents/{mcp-class}/{session}` without auth, letting anyone read or overwrite session state or call MCP tools with the stored props. The serve handlers now obtain a single-use token from the Durable Object over RPC and strip client-supplied `cf-mcp-*` and `x-partykit-*` headers before forwarding.
