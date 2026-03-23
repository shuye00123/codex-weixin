import { spawn } from "node:child_process";
import os from "node:os";

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

const IS_WINDOWS = os.platform() === "win32";

function createRequestId(): string {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function buildSpawnSpec(command: string): { command: string; args: string[] } {
  if (IS_WINDOWS) {
    return { command: "cmd.exe", args: ["/c", command, "app-server"] };
  }
  return { command, args: ["app-server"] };
}

export class CodexRpcClient {
  private child: ReturnType<typeof spawn> | null = null;
  private stdoutBuffer = "";
  private readonly pending = new Map<string, PendingRequest>();
  private readonly messageListeners = new Set<(message: unknown) => void>();
  private initialized = false;

  constructor(private readonly params: { spawnCommand: string; env?: NodeJS.ProcessEnv } = { spawnCommand: "codex" }) {}

  async connect(): Promise<void> {
    if (this.child) {
      return;
    }

    const spawnSpec = buildSpawnSpec(this.params.spawnCommand || "codex");
    const child = spawn(spawnSpec.command, spawnSpec.args, {
      env: { ...process.env, ...this.params.env },
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });

    child.stdout.on("data", (chunk: Buffer) => {
      this.stdoutBuffer += chunk.toString("utf8");
      const lines = this.stdoutBuffer.split("\n");
      this.stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) {
          this.handleIncoming(trimmed);
        }
      }
    });
    this.child = child;
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }
    await this.sendRequest("initialize", {
      clientInfo: {
        name: "codex_wechat_agent",
        version: "0.1.0",
      },
      capabilities: {
        experimentalApi: true,
      },
    });
    await this.sendNotification("initialized", null);
    this.initialized = true;
  }

  async health(): Promise<{ ok: boolean; detail: string }> {
    try {
      await this.connect();
      return { ok: true, detail: "rpc ok" };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  async close(): Promise<void> {
    for (const pending of this.pending.values()) {
      pending.reject(new Error("Codex RPC client closed"));
    }
    this.pending.clear();
    if (this.child) {
      this.child.kill();
      this.child = null;
    }
    this.stdoutBuffer = "";
    this.initialized = false;
  }

  async startThread(params: { cwd?: string }): Promise<unknown> {
    return this.sendRequest("thread/start", params.cwd ? { cwd: params.cwd } : {});
  }

  async resumeThread(params: { threadId: string }): Promise<unknown> {
    return this.sendRequest("thread/resume", { threadId: params.threadId });
  }

  async cancelTurn(params: { threadId: string; turnId?: string | null }): Promise<unknown> {
    return this.sendRequest("turn/cancel", {
      threadId: params.threadId,
      turnId: params.turnId ?? null,
    });
  }

  async sendUserMessage(params: {
    threadId: string;
    text: string;
    workspaceRoot?: string;
    model?: string | null;
    effort?: string | null;
  }): Promise<unknown> {
    return this.sendRequest("turn/start", {
      threadId: params.threadId,
      input: [{ type: "text", text: params.text }],
      ...(params.workspaceRoot ? { cwd: params.workspaceRoot } : {}),
      ...(params.model ? { model: params.model } : {}),
      ...(params.effort ? { effort: params.effort } : {}),
    });
  }

  async listThreads(params: { cursor?: string | null; limit?: number; sortKey?: string } = {}): Promise<unknown> {
    const payload: { cursor?: string | null; limit: number; sortKey: string } = {
      limit: params.limit || 100,
      sortKey: params.sortKey || "updated_at",
    };
    if (params.cursor !== undefined) {
      payload.cursor = params.cursor;
    }
    return this.sendRequest("thread/list", payload);
  }

  onMessage(listener: (message: unknown) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  private async sendRequest(method: string, params: unknown): Promise<unknown> {
    const id = createRequestId();
    const payload = JSON.stringify({ id, method, params });
    const promise = new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.sendRaw(payload);
    return promise;
  }

  private async sendNotification(method: string, params: unknown): Promise<void> {
    this.sendRaw(JSON.stringify({ method, params }));
  }

  private sendRaw(payload: string): void {
    const child = this.child;
    const stdin = child?.stdin;
    if (!stdin?.writable) {
      throw new Error("Codex RPC stdin is not writable");
    }
    stdin.write(`${payload}\n`);
  }

  private handleIncoming(rawMessage: string): void {
    let parsed: { id?: string; error?: { message?: string }; result?: unknown };
    try {
      parsed = JSON.parse(rawMessage) as { id?: string; error?: { message?: string }; result?: unknown };
    } catch {
      return;
    }

    const id = typeof parsed.id === "string" ? parsed.id : "";
    if (!id || !this.pending.has(id)) {
      for (const listener of this.messageListeners) {
        listener(parsed);
      }
      return;
    }
    const pending = this.pending.get(id)!;
    this.pending.delete(id);
    if (parsed.error) {
      pending.reject(new Error(parsed.error.message || "Codex RPC request failed"));
      return;
    }
    pending.resolve(parsed);
  }
}
