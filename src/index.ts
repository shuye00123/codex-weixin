import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";

import { listWeixinAccounts } from "./account-store.ts";
import { CodexBackendClient } from "./codex-backend-client.ts";
import { CodexHttpClient } from "./codex-http-client.ts";
import { loadConfig, resolveWeixinAuthConfig } from "./config.ts";
import { runLoginFlow } from "./login.ts";
import { createFileStateStore } from "./state-store.ts";
import { CodexWechatRuntime } from "./runtime.ts";
import { WeixinClient } from "./weixin-client.ts";

function resolveConfigPath(): string {
  return process.env.CODEX_WECHAT_CONFIG
    || path.join(os.homedir(), ".codex-wechat", "config.json");
}

async function printStatus(configPath: string): Promise<void> {
  const config = await loadConfig({ configPath });
  const resolvedWeixin = await resolveWeixinAuthConfig(config).catch(() => config.weixin);
  const stateStore = createFileStateStore({ rootDir: config.service.stateDir });
  const cursor = await stateStore.loadSyncCursor();
  console.log(JSON.stringify({
    configPath,
    stateDir: config.service.stateDir,
    allowedSenderIds: resolvedWeixin.allowedSenderIds,
    accountId: resolvedWeixin.accountId || config.weixin.accountId || null,
    baseUrl: resolvedWeixin.baseUrl,
    hasBotToken: Boolean(resolvedWeixin.botToken),
    syncCursorPresent: Boolean(cursor),
  }, null, 2));
}

async function runDoctor(configPath: string): Promise<void> {
  await fs.access(configPath);
  const config = await loadConfig({ configPath });
  const resolvedWeixin = await resolveWeixinAuthConfig(config);
  const codexClient = new CodexBackendClient(config.codex, (codexConfig) => new CodexHttpClient(codexConfig));
  try {
    const [weixinHealth, codexHealth] = await Promise.all([
      new WeixinClient(resolvedWeixin).checkHealth(),
      codexClient.checkHealth(),
    ]);
    console.log(JSON.stringify({
      weixin: weixinHealth,
      codex: codexHealth,
    }, null, 2));
  } finally {
    await codexClient.close();
  }
}

async function printAccounts(configPath: string): Promise<void> {
  const config = await loadConfig({ configPath });
  const accounts = await listWeixinAccounts(config);
  console.log(JSON.stringify({ count: accounts.length, accounts }, null, 2));
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const command = argv[0] || "status";
  const configPath = resolveConfigPath();

  if (command === "status") {
    await printStatus(configPath);
    return;
  }
  if (command === "doctor") {
    await runDoctor(configPath);
    return;
  }
  if (command === "login") {
    const config = await loadConfig({ configPath });
    const account = await runLoginFlow(config);
    console.log(JSON.stringify(account, null, 2));
    return;
  }
  if (command === "accounts") {
    await printAccounts(configPath);
    return;
  }
  if (command === "run") {
    const config = await loadConfig({ configPath });
    await new CodexWechatRuntime({
      ...config,
      weixin: await resolveWeixinAuthConfig(config),
    }).run();
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(`[codex-wechat] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
