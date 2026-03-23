import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

import { resolveSelectedAccount } from "./account-store.ts";

type RawConfig = {
  weixin?: {
    baseUrl?: string;
    cdnBaseUrl?: string;
    botToken?: string;
    allowedSenderIds?: string[];
    accountId?: string;
    qrBotType?: string;
  };
  codex?: {
    transport?: "http" | "rpc";
    baseUrl?: string;
    timeoutMs?: number;
    apiToken?: string;
    spawnCommand?: string;
  };
  service?: {
    stateDir?: string;
    tempDir?: string;
    logLevel?: string;
  };
};

export type AppConfig = {
  weixin: {
    baseUrl: string;
    cdnBaseUrl: string;
    botToken: string;
    allowedSenderIds: string[];
    accountId: string;
    qrBotType: string;
  };
  codex: {
    transport: "http" | "rpc";
    baseUrl: string;
    timeoutMs: number;
    apiToken: string;
    spawnCommand: string;
  };
  service: {
    stateDir: string;
    tempDir: string;
    logLevel: string;
  };
};

const DEFAULT_ROOT = path.join(os.homedir(), ".codex-wechat");

export async function loadConfig(params: { configPath: string }): Promise<AppConfig> {
  const rawText = await fs.readFile(params.configPath, "utf8");
  const raw = JSON.parse(rawText) as RawConfig;

  return {
    weixin: {
      baseUrl: raw.weixin?.baseUrl || "https://ilinkai.weixin.qq.com",
      cdnBaseUrl: raw.weixin?.cdnBaseUrl || "https://novac2c.cdn.weixin.qq.com/c2c",
      botToken: raw.weixin?.botToken || "",
      allowedSenderIds: raw.weixin?.allowedSenderIds || [],
      accountId: raw.weixin?.accountId || "",
      qrBotType: raw.weixin?.qrBotType || "3",
    },
    codex: {
      transport: raw.codex?.transport || "http",
      baseUrl: raw.codex?.baseUrl || "http://127.0.0.1:8765",
      timeoutMs: raw.codex?.timeoutMs || 60_000,
      apiToken: raw.codex?.apiToken || "",
      spawnCommand: raw.codex?.spawnCommand || "",
    },
    service: {
      stateDir: raw.service?.stateDir || DEFAULT_ROOT,
      tempDir: raw.service?.tempDir || path.join(DEFAULT_ROOT, "tmp"),
      logLevel: raw.service?.logLevel || "info",
    },
  };
}

export async function resolveWeixinAuthConfig(config: AppConfig): Promise<AppConfig["weixin"]> {
  if (config.weixin.botToken.trim()) {
    return config.weixin;
  }

  const account = await resolveSelectedAccount(config);
  return {
    ...config.weixin,
    baseUrl: account.baseUrl || config.weixin.baseUrl,
    botToken: account.token,
    accountId: account.accountId,
  };
}
