import crypto from "node:crypto";

import { getUpdates, sendMessage } from "./weixin-api.ts";
import { sendWeixinMediaFile } from "./weixin-media-send.ts";
import { normalizeWeixinIncomingMessage } from "./weixin-message-utils.ts";
import type { AppConfig } from "./config.ts";
import type { HealthStatus, InboundEvent, WeixinClient as WeixinClientContract, WeixinOutboundMessage } from "./types.ts";

export class WeixinClient implements WeixinClientContract {
  constructor(private readonly config: AppConfig["weixin"]) {}

  async checkHealth(): Promise<HealthStatus> {
    try {
      await getUpdates({
        baseUrl: this.config.baseUrl,
        token: this.config.botToken,
        getUpdatesBuf: "",
        timeoutMs: 1000,
      });
      return { ok: true, detail: "weixin ok" };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  async poll(getUpdatesBuf: string): Promise<{ messages: InboundEvent[]; nextCursor: string }> {
    const response = await getUpdates({
      baseUrl: this.config.baseUrl,
      token: this.config.botToken,
      getUpdatesBuf,
    });
    const rawMessages = Array.isArray(response.msgs) ? response.msgs : [];
    return {
      messages: rawMessages.map((message) => normalizeWeixinIncomingMessage(message as Parameters<typeof normalizeWeixinIncomingMessage>[0])),
      nextCursor: response.get_updates_buf || getUpdatesBuf,
    };
  }

  async sendMessages(messages: WeixinOutboundMessage[]): Promise<void> {
    for (const message of messages) {
      if (message.kind === "text") {
        await sendMessage({
          baseUrl: this.config.baseUrl,
          token: this.config.botToken,
          body: {
            msg: {
              from_user_id: "",
              to_user_id: message.to,
              client_id: crypto.randomUUID(),
              message_type: 2,
              message_state: 2,
              item_list: [{ type: 1, text_item: { text: message.text } }],
              context_token: message.contextToken,
            },
          },
        });
        continue;
      }

      await sendWeixinMediaFile({
        filePath: message.path,
        to: message.to,
        contextToken: message.contextToken,
        baseUrl: this.config.baseUrl,
        token: this.config.botToken,
        cdnBaseUrl: this.config.cdnBaseUrl,
      });
    }
  }
}
