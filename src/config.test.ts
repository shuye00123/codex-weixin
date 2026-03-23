import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { loadConfig, resolveWeixinAuthConfig } from "./config.ts";

describe("loadConfig", () => {
  test("reads config from json file and applies defaults", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-config-"));
    const configPath = path.join(rootDir, "config.json");

    await writeFile(
      configPath,
      JSON.stringify({
        weixin: {
          botToken: "token-1",
          allowedSenderIds: ["wxid_123"],
        },
        codex: {
          spawnCommand: "codex",
        },
      }),
      "utf8",
    );

    const config = await loadConfig({ configPath });

    expect(config.weixin.baseUrl).toBe("https://ilinkai.weixin.qq.com");
    expect(config.weixin.cdnBaseUrl).toBe("https://novac2c.cdn.weixin.qq.com/c2c");
    expect(config.weixin.botToken).toBe("token-1");
    expect(config.weixin.accountId).toBe("");
    expect(config.weixin.qrBotType).toBe("3");
    expect(config.codex.transport).toBe("http");
    expect(config.codex.spawnCommand).toBe("codex");
    expect(config.service.stateDir).toContain(".codex-wechat");
  });

  test("resolves weixin auth from selected account when bot token is not explicitly configured", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-config-"));
    const configPath = path.join(rootDir, "config.json");

    await writeFile(
      configPath,
      JSON.stringify({
        weixin: {
          accountId: "bot-1",
        },
        service: {
          stateDir: rootDir,
        },
      }),
      "utf8",
    );

    const config = await loadConfig({ configPath });
    await mkdir(path.join(rootDir, "accounts"), { recursive: true });
    await writeFile(
      path.join(rootDir, "accounts", "bot-1.json"),
      JSON.stringify({
        accountId: "bot-1",
        rawAccountId: "bot-1",
        token: "token-1",
        baseUrl: "https://custom.weixin.qq.com",
        userId: "wxid_123",
        savedAt: "2026-03-23T00:00:00.000Z",
      }),
      "utf8",
    );

    await expect(resolveWeixinAuthConfig(config)).resolves.toMatchObject({
      botToken: "token-1",
      baseUrl: "https://custom.weixin.qq.com",
      accountId: "bot-1",
    });
  });
});
