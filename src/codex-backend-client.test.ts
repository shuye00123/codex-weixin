import { describe, expect, test } from "vitest";

import { CodexBackendClient } from "./codex-backend-client.ts";

describe("CodexBackendClient", () => {
  test("does not duplicate completed assistant text after streaming deltas", async () => {
    const client = new CodexBackendClient(
      {
        transport: "rpc",
        baseUrl: "http://127.0.0.1:8765",
        timeoutMs: 60_000,
        apiToken: "",
        spawnCommand: "codex",
      },
      () => {
        throw new Error("http client should not be used");
      },
    );

    let resolvedText = "";
    const pendingTurns = (client as unknown as {
      pendingTurns: Map<string, {
        buffer: string;
        resolve: (value: { replyText: string }) => void;
        reject: (error: Error) => void;
        conversationId: string;
      }>;
      handleRpcMessage: (message: unknown) => void;
    }).pendingTurns;
    const handleRpcMessage = (client as unknown as { handleRpcMessage: (message: unknown) => void }).handleRpcMessage.bind(client);

    const result = new Promise<void>((resolve, reject) => {
      pendingTurns.set("thread-1", {
        buffer: "",
        resolve: (value) => {
          resolvedText = value.replyText;
          resolve();
        },
        reject,
        conversationId: "wechat:wxid_123",
      });
    });

    handleRpcMessage({
      method: "item/agentMessage/delta",
      params: {
        threadId: "thread-1",
        delta: "hello world",
      },
    });
    handleRpcMessage({
      method: "item/completed",
      params: {
        threadId: "thread-1",
        item: {
          type: "agentMessage",
          text: "hello world",
        },
      },
    });
    handleRpcMessage({
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: {
          status: "completed",
        },
      },
    });

    await result;
    expect(resolvedText).toBe("hello world");
  });
});
