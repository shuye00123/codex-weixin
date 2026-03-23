import type { AppConfig } from "./config.ts";
import type { CodexClient, CodexResponse, CodexThreadSummary, HealthStatus, InboundEvent } from "./types.ts";

export class CodexHttpClient implements CodexClient {
  constructor(private readonly config: AppConfig["codex"]) {}

  async checkHealth(): Promise<HealthStatus> {
    try {
      const response = await fetch(new URL("/health", this.config.baseUrl), {
        headers: this.config.apiToken ? { Authorization: `Bearer ${this.config.apiToken}` } : undefined,
      });
      if (!response.ok) {
        return { ok: false, detail: `HTTP ${response.status}` };
      }
      return { ok: true, detail: "rpc ok" };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  async respond(input: { conversationId: string; event: InboundEvent }): Promise<CodexResponse> {
    const response = await fetch(new URL("/v1/wechat/respond", this.config.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.config.apiToken ? { Authorization: `Bearer ${this.config.apiToken}` } : {}),
      },
      body: JSON.stringify({
        conversation_id: input.conversationId,
        message_id: input.event.messageId,
        user_message: input.event.text || "",
        attachments: input.event.attachments.map((attachment) => ({
          kind: attachment.kind,
          path: attachment.path,
          mime_type: attachment.mimeType,
          filename: attachment.filename,
        })),
        metadata: {
          source: "wechat",
          sender_id: input.event.senderId,
          timestamp_ms: input.event.timestamp,
        },
      }),
    });
    if (!response.ok) {
      throw new Error(`Codex respond failed: HTTP ${response.status}`);
    }
    const payload = await response.json() as {
      conversation_id?: string;
      reply_text?: string;
      artifacts?: Array<{ kind: "image" | "file"; path: string; display_name?: string }>;
    };
    return {
      conversationId: payload.conversation_id || input.conversationId,
      replyText: payload.reply_text || "",
      artifacts: (payload.artifacts || []).map((artifact) => ({
        kind: artifact.kind,
        path: artifact.path,
        displayName: artifact.display_name,
      })),
    };
  }

  async listThreads(): Promise<CodexThreadSummary[]> {
    return [];
  }

  async createThread(): Promise<string> {
    return `wechat:${Date.now().toString(36)}`;
  }

  async resumeThread(threadId: string): Promise<string> {
    return threadId;
  }

  async stopThread(): Promise<boolean> {
    return false;
  }
}
