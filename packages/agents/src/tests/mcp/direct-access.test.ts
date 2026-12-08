import { env } from "cloudflare:workers";
import { createExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../worker";
import {
  TEST_MESSAGES,
  establishSSEConnection,
  expectValidToolsList,
  initializeStreamableHTTPServer,
  parseSSEData,
  readSSEEvent,
  sendPostRequest
} from "../shared/test-utils";

function closeWs(res: Response) {
  if (res.webSocket) {
    res.webSocket.accept();
    res.webSocket.close();
  }
}

function directRequest(name: string, headers: Record<string, string> = {}) {
  return new Request(`http://example.com/agents/mcp-object/${name}`, {
    headers
  });
}

const toolsListPayload = Buffer.from(
  JSON.stringify([TEST_MESSAGES.toolsList])
).toString("base64");

/**
 * McpAgent Durable Objects must only be reachable through McpAgent.serve(),
 * never directly via routeAgentRequest.
 */
describe("McpAgent direct access", () => {
  it("rejects a direct WebSocket injecting an MCP POST into an existing session", async () => {
    const ctx = createExecutionContext();
    const sessionId = await initializeStreamableHTTPServer(ctx);

    const res = await worker.fetch(
      directRequest(`streamable-http:${sessionId}`, {
        Upgrade: "websocket",
        "cf-mcp-method": "POST",
        "cf-mcp-message": toolsListPayload
      }),
      env,
      ctx
    );

    expect(res.status).toBe(403);
    expect(res.webSocket).toBeNull();
    closeWs(res);
  });

  it("rejects a direct WebSocket without MCP headers (no state leak)", async () => {
    const ctx = createExecutionContext();
    const sessionId = await initializeStreamableHTTPServer(ctx);

    const res = await worker.fetch(
      directRequest(`streamable-http:${sessionId}`, { Upgrade: "websocket" }),
      env,
      ctx
    );

    expect(res.status).toBe(403);
    expect(res.webSocket).toBeNull();
    closeWs(res);
  });

  it("rejects a direct WebSocket to a fresh session", async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(
      directRequest(`streamable-http:${crypto.randomUUID()}`, {
        Upgrade: "websocket",
        "cf-mcp-method": "POST",
        "cf-mcp-message": toolsListPayload,
        "x-partykit-props": JSON.stringify({ testValue: "forged" })
      }),
      env,
      ctx
    );

    expect(res.status).toBe(403);
    closeWs(res);
  });

  it("rejects a direct WebSocket to an SSE session", async () => {
    const ctx = createExecutionContext();
    const { sessionId } = await establishSSEConnection(ctx);

    const res = await worker.fetch(
      directRequest(`sse:${sessionId}`, { Upgrade: "websocket" }),
      env,
      ctx
    );

    expect(res.status).toBe(403);
    closeWs(res);
  });

  it("rejects direct HTTP requests", async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(
      directRequest(`streamable-http:${crypto.randomUUID()}`, {
        "x-partykit-props": JSON.stringify({ testValue: "forged" })
      }),
      env,
      ctx
    );

    expect(res.status).toBe(403);
  });

  it("rejects a forged transport token", async () => {
    const ctx = createExecutionContext();
    const sessionId = await initializeStreamableHTTPServer(ctx);

    const res = await worker.fetch(
      directRequest(`streamable-http:${sessionId}`, {
        Upgrade: "websocket",
        "cf-mcp-method": "POST",
        "cf-mcp-message": toolsListPayload,
        "cf-mcp-transport-token": crypto.randomUUID()
      }),
      env,
      ctx
    );

    expect(res.status).toBe(403);
    closeWs(res);
  });

  it("still serves requests through McpAgent.serve(), ignoring client-supplied internal headers", async () => {
    const ctx = createExecutionContext();
    const sessionId = await initializeStreamableHTTPServer(ctx);

    const request = new Request("http://example.com/mcp", {
      body: JSON.stringify(TEST_MESSAGES.toolsList),
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "mcp-session-id": sessionId,
        "cf-mcp-transport-token": crypto.randomUUID(),
        "cf-mcp-message": Buffer.from("{}").toString("base64")
      },
      method: "POST"
    });
    const res = await worker.fetch(request, env, ctx);
    expect(res.status).toBe(200);
    expectValidToolsList(parseSSEData(await readSSEEvent(res)));

    const res2 = await sendPostRequest(
      ctx,
      "http://example.com/mcp",
      TEST_MESSAGES.toolsList,
      sessionId
    );
    expect(res2.status).toBe(200);
  });
});
