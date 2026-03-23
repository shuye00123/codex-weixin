import type { Attachment, InboundEvent } from "./types.ts";

function normalizeFilename(item: unknown): string | undefined {
  if (typeof item !== "object" || !item) {
    return undefined;
  }
  if ("file_name" in item) {
    const value = (item as { file_name?: unknown }).file_name;
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }
  return undefined;
}

function extractMediaFields(item: unknown): { encryptedQueryParam?: string; aesKey?: string } {
  if (typeof item !== "object" || !item || !("media" in item)) {
    return {};
  }
  const typedItem = item as {
    media?: { encrypt_query_param?: unknown; aes_key?: unknown };
    aeskey?: unknown;
  };
  const media = typedItem.media;
  const encryptedQueryParam = typeof media?.encrypt_query_param === "string" && media.encrypt_query_param.trim()
    ? media.encrypt_query_param.trim()
    : undefined;
  const normalizedHexKey = typeof typedItem.aeskey === "string" ? typedItem.aeskey.trim() : "";
  const aesKey = normalizedHexKey && /^[0-9a-fA-F]{32}$/.test(normalizedHexKey)
    ? Buffer.from(normalizedHexKey, "hex").toString("base64")
    : (typeof media?.aes_key === "string" && media.aes_key.trim()
        ? media.aes_key.trim()
        : undefined);
  return { encryptedQueryParam, aesKey };
}

function extractText(itemList: unknown[]): string | undefined {
  for (const item of itemList) {
    const typed = item as { type?: number; text_item?: { text?: string }; voice_item?: { text?: string } };
    if (typed.type === 1 && typeof typed.text_item?.text === "string") {
      return typed.text_item.text.trim();
    }
    if (typed.type === 3 && typeof typed.voice_item?.text === "string") {
      return typed.voice_item.text.trim();
    }
  }
  return undefined;
}

function extractAttachments(itemList: unknown[]): Attachment[] {
  const attachments: Attachment[] = [];
  for (const item of itemList) {
    const typed = item as {
      type?: number;
      image_item?: { file_name?: string };
      file_item?: { file_name?: string };
    };
    if (typed.type === 2) {
      const mediaFields = extractMediaFields(typed.image_item);
      attachments.push({
        kind: "image",
        filename: normalizeFilename(typed.image_item),
        ...mediaFields,
      });
    }
    if (typed.type === 4) {
      const mediaFields = extractMediaFields(typed.file_item);
      attachments.push({
        kind: "file",
        filename: normalizeFilename(typed.file_item),
        ...mediaFields,
      });
    }
  }
  return attachments;
}

export function normalizeWeixinIncomingMessage(message: {
  message_id?: number | string;
  from_user_id?: string;
  create_time_ms?: number;
  context_token?: string;
  item_list?: unknown[];
}): InboundEvent {
  const itemList = Array.isArray(message.item_list) ? message.item_list : [];
  return {
    senderId: message.from_user_id?.trim() || "",
    messageId: String(message.message_id || "").trim(),
    sessionKey: `wechat:${message.from_user_id?.trim() || ""}`,
    text: extractText(itemList),
    attachments: extractAttachments(itemList),
    contextToken: message.context_token?.trim() || undefined,
    timestamp: message.create_time_ms || Date.now(),
  };
}
