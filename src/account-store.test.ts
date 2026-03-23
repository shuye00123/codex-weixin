import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { listWeixinAccounts, normalizeAccountId, resolveSelectedAccount, saveWeixinAccount } from "./account-store.ts";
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

describe("account-store", () => {
  test("normalizes and saves weixin accounts under accounts dir", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-account-"));
    const config = makeConfig(rootDir);

    const saved = await saveWeixinAccount(config, " ILink.Bot/ABC ", {
      token: "token-1",
      baseUrl: "https://example.weixin.qq.com",
      userId: "wxid_123",
    });

    expect(saved.accountId).toBe("ilink.bot-abc");
    expect(normalizeAccountId(" ILink.Bot/ABC ")).toBe("ilink.bot-abc");
    expect(await readFile(path.join(rootDir, "accounts", "ilink.bot-abc.json"), "utf8")).toContain("\"token\": \"token-1\"");
  });

  test("lists accounts newest first and resolves selected account", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-account-"));
    const config = makeConfig(rootDir);

    await saveWeixinAccount(config, "first", {
      token: "token-1",
      baseUrl: config.weixin.baseUrl,
      userId: "wxid_first",
    });
    await saveWeixinAccount(config, "second", {
      token: "token-2",
      baseUrl: config.weixin.baseUrl,
      userId: "wxid_second",
    });

    const accounts = await listWeixinAccounts(config);

    expect(accounts.map((account) => account.accountId)).toEqual(["second", "first"]);
    await expect(resolveSelectedAccount(config, "second")).resolves.toMatchObject({
      accountId: "second",
      token: "token-2",
    });
    await expect(resolveSelectedAccount(config)).rejects.toThrow("Multiple Weixin accounts found");
  });
});
