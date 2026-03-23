import { describe, expect, test } from "vitest";

import { normalizeWeixinIncomingMessage } from "./weixin-message-utils.ts";

describe("normalizeWeixinIncomingMessage", () => {
  test("extracts text and attachments from text image file messages", () => {
    const normalized = normalizeWeixinIncomingMessage({
      message_id: 123,
      from_user_id: "wxid_123",
      create_time_ms: 1000,
      context_token: "ctx-1",
      item_list: [
        { type: 1, text_item: { text: "/ping" } },
        {
          type: 2,
          image_item: {
            media: {
              encrypt_query_param: "enc-img",
              aes_key: "YWJjZGVmZ2hpamtsbW5vcA==",
            },
            file_name: "diagram.png",
          },
        },
        {
          type: 4,
          file_item: {
            media: {
              encrypt_query_param: "enc-file",
              aes_key: "MDAxMTIyMzM0NDU1NjY3Nzg4OTlhYWJiY2M=",
            },
            file_name: "notes.txt",
          },
        },
      ],
    });

    expect(normalized).toEqual({
      senderId: "wxid_123",
      messageId: "123",
      sessionKey: "wechat:wxid_123",
      text: "/ping",
      attachments: [
        {
          kind: "image",
          filename: "diagram.png",
          encryptedQueryParam: "enc-img",
          aesKey: "YWJjZGVmZ2hpamtsbW5vcA==",
        },
        {
          kind: "file",
          filename: "notes.txt",
          encryptedQueryParam: "enc-file",
          aesKey: "MDAxMTIyMzM0NDU1NjY3Nzg4OTlhYWJiY2M=",
        },
      ],
      contextToken: "ctx-1",
      timestamp: 1000,
    });
  });

  test("prefers image_item aeskey hex field when present", () => {
    const normalized = normalizeWeixinIncomingMessage({
      message_id: 456,
      from_user_id: "wxid_456",
      create_time_ms: 2000,
      context_token: "ctx-2",
      item_list: [
        {
          type: 2,
          image_item: {
            aeskey: "00112233445566778899aabbccddeeff",
            media: {
              encrypt_query_param: "enc-hex",
              aes_key: "ignored-base64",
            },
            file_name: "photo.png",
          },
        },
      ],
    });

    expect(normalized.attachments).toEqual([
      {
        kind: "image",
        filename: "photo.png",
        encryptedQueryParam: "enc-hex",
        aesKey: "ABEiM0RVZneImaq7zN3u/w==",
      },
    ]);
  });
});
