import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, test, vi } from "vitest";

import { runLoginFlow } from "./login.ts";
import { resolveSelectedAccount } from "./account-store.ts";
import type { AppConfig } from "./config.ts";

function makeConfig(rootDir: string): AppConfig {
  return {
    weixin: {
      baseUrl: "https://ilinkai.weixin.qq.com",
      cdnBaseUrl: "https://novac2c.cdn.weixin.qq.com/c2c",
      botToken: "",
      allowedSenderIds: [],
      accountId: "",
      qrBotType: "3",
    },
    codex: {
      transport: "rpc",
      baseUrl: "http://127.0.0.1:8765",
      timeoutMs: 60_000,
      apiToken: "",
      spawnCommand: "codex",
    },
    service: {
      stateDir: rootDir,
      tempDir: path.join(rootDir, "tmp"),
      logLevel: "info",
    },
  };
}

describe("runLoginFlow", () => {
  test("polls qr login status and persists the resulting account", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-login-"));
    const config = makeConfig(rootDir);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        qrcode: "qr-1",
        qrcode_img_content: "https://example.com/qr-1",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: "wait",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: "confirmed",
        bot_token: "token-1",
        ilink_bot_id: "bot-1",
        ilink_user_id: "wxid_123",
        baseurl: "https://custom.weixin.qq.com",
      }), { status: 200 }));

    const account = await runLoginFlow(config, {
      fetchImpl,
      renderQrCode: vi.fn(),
      timeoutMs: 2_000,
    });

    expect(account).toMatchObject({
      accountId: "bot-1",
      token: "token-1",
      baseUrl: "https://custom.weixin.qq.com",
      userId: "wxid_123",
    });
    await expect(resolveSelectedAccount(config, "bot-1")).resolves.toMatchObject({
      accountId: "bot-1",
      token: "token-1",
    });
  });
});
