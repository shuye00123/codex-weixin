import { CodexRpcClient } from "./codex-rpc-client.ts";
import { extractAssistantDelta, extractRunState, extractThreadId, extractThreadsFromListResponse } from "./codex-rpc-message-utils.ts";
import type { AppConfig } from "./config.ts";
import type { CodexClient, CodexResponse, CodexThreadSummary, HealthStatus, InboundEvent } from "./types.ts";

type PendingTurn = {
  buffer: string;
  resolve: (value: CodexResponse) => void;
  reject: (error: Error) => void;
  conversationId: string;
};

export class CodexBackendClient implements CodexClient {
  private readonly httpClient: CodexClient | null;
  private readonly rpcClient: CodexRpcClient | null;
  private readonly threadByConversation = new Map<string, string>();
  private readonly activeTurnIdByThread = new Map<string, string>();
  private readonly pendingTurns = new Map<string, PendingTurn>();
  private rpcReady = false;

  constructor(
    private readonly config: AppConfig["codex"],
    httpClientFactory: (config: AppConfig["codex"]) => CodexClient,
  ) {
    this.httpClient = config.transport === "http" ? httpClientFactory(config) : null;
    this.rpcClient = config.transport === "rpc"
      ? new CodexRpcClient({ spawnCommand: config.spawnCommand || "codex" })
      : null;
    this.rpcClient?.onMessage((message) => this.handleRpcMessage(message));
  }

  async checkHealth(): Promise<HealthStatus> {
    if (this.httpClient) {
      return this.httpClient.checkHealth();
    }
    return this.rpcClient!.health();
  }

  async listThreads(): Promise<CodexThreadSummary[]> {
    if (this.httpClient) {
      return this.httpClient.listThreads();
    }
    await this.ensureRpcReady();
    const threads: CodexThreadSummary[] = [];
    let cursor: string | null | undefined = undefined;
    for (let page = 0; page < 10; page += 1) {
      const response = await this.rpcClient!.listThreads({ cursor, limit: 100, sortKey: "updated_at" });
      threads.push(...extractThreadsFromListResponse(response));
      const nextCursor = (response as { result?: { nextCursor?: unknown } }).result?.nextCursor;
      if (typeof nextCursor !== "string" || !nextCursor.trim() || nextCursor === cursor) {
        break;
      }
      cursor = nextCursor;
    }
    return threads;
  }

  async createThread(): Promise<string> {
    if (this.httpClient) {
      return this.httpClient.createThread();
    }
    await this.ensureRpcReady();
    const created = await this.rpcClient!.startThread({});
    const threadId = extractThreadId(created);
    if (!threadId) {
      throw new Error("Codex RPC did not return a thread id");
    }
    return threadId;
  }

  async resumeThread(threadId: string): Promise<string> {
    if (this.httpClient) {
      return this.httpClient.resumeThread(threadId);
    }
    await this.ensureRpcReady();
    await this.rpcClient!.resumeThread({ threadId });
    return threadId;
  }

  async stopThread(threadId: string): Promise<boolean> {
    if (this.httpClient) {
      return this.httpClient.stopThread(threadId);
    }
    await this.ensureRpcReady();
    await this.rpcClient!.cancelTurn({
      threadId,
      turnId: this.activeTurnIdByThread.get(threadId) || null,
    });
    return true;
  }

  async close(): Promise<void> {
    if (this.rpcClient) {
      await this.rpcClient.close();
    }
  }

  async respond(input: { conversationId: string; event: InboundEvent }): Promise<CodexResponse> {
    if (this.httpClient) {
      return this.httpClient.respond(input);
    }

    await this.ensureRpcReady();
    const rpcClient = this.rpcClient!;
    let threadId = this.threadByConversation.get(input.conversationId) || "";
    if (!threadId && !input.conversationId.startsWith("wechat:")) {
      threadId = input.conversationId;
    }
    if (!threadId) {
      const created = await rpcClient.startThread({});
      threadId = extractThreadId(created);
      if (!threadId) {
        throw new Error("Codex RPC did not return a thread id");
      }
      this.threadByConversation.set(input.conversationId, threadId);
    }

    const result = new Promise<CodexResponse>((resolve, reject) => {
      this.pendingTurns.set(threadId, {
        buffer: "",
        resolve,
        reject,
        conversationId: threadId,
      });
    });

    try {
      await rpcClient.sendUserMessage({
        threadId,
        text: input.event.text || "",
      });
      return await result;
    } catch (error) {
      this.pendingTurns.delete(threadId);
      throw error;
    }
  }

  private async ensureRpcReady(): Promise<void> {
    if (this.rpcReady) {
      return;
    }
    await this.rpcClient!.connect();
    await this.rpcClient!.initialize();
    this.rpcReady = true;
  }

  private handleRpcMessage(message: unknown): void {
    this.trackTurnState(message);

    const delta = extractAssistantDelta(message);
    if (delta) {
      const pending = this.pendingTurns.get(delta.threadId);
      if (pending && delta.text) {
        const method = typeof (message as { method?: unknown }).method === "string"
          ? (message as { method?: string }).method
          : "";
        if (method === "item/completed") {
          if (!pending.buffer.trim()) {
            pending.buffer = delta.text;
          }
        } else {
          pending.buffer = `${pending.buffer}${delta.text}`;
        }
      }
      return;
    }

    const runState = extractRunState(message);
    if (!runState) {
      return;
    }

    const pending = this.pendingTurns.get(runState.threadId);
    if (!pending) {
      return;
    }
    this.pendingTurns.delete(runState.threadId);
    if (runState.state === "failed") {
      pending.reject(new Error("Codex RPC turn failed"));
      return;
    }
    pending.resolve({
      conversationId: pending.conversationId,
      replyText: pending.buffer.trim() || "Done.",
      artifacts: [],
    });
  }

  private trackTurnState(message: unknown): void {
    const payload = message as {
      method?: string;
      params?: { threadId?: string; turnId?: string; turn?: { id?: string; threadId?: string } };
    };
    const method = typeof payload.method === "string" ? payload.method : "";
    const threadId = typeof payload.params?.threadId === "string"
      ? payload.params.threadId.trim()
      : (typeof payload.params?.turn?.threadId === "string" ? payload.params.turn.threadId.trim() : "");
    const turnId = typeof payload.params?.turnId === "string"
      ? payload.params.turnId.trim()
      : (typeof payload.params?.turn?.id === "string" ? payload.params.turn.id.trim() : "");

    if (!threadId) {
      return;
    }
    if ((method === "turn/started" || method === "turn/start") && turnId) {
      this.activeTurnIdByThread.set(threadId, turnId);
      return;
    }
    if (method === "turn/completed" || method === "turn/failed" || method === "turn/cancelled") {
      this.activeTurnIdByThread.delete(threadId);
    }
  }
}
