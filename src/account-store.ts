import fs from "node:fs/promises";
import path from "node:path";

import type { AppConfig } from "./config.ts";

export type WeixinAccount = {
  accountId: string;
  rawAccountId: string;
  token: string;
  baseUrl: string;
  userId: string;
  savedAt: string;
};

function getAccountsDir(config: AppConfig): string {
  return path.join(config.service.stateDir, "accounts");
}

export function normalizeAccountId(raw: unknown): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

async function ensureAccountsDir(config: AppConfig): Promise<string> {
  const accountsDir = getAccountsDir(config);
  await fs.mkdir(accountsDir, { recursive: true });
  return accountsDir;
}

function resolveAccountPath(config: AppConfig, accountId: string): string {
  return path.join(getAccountsDir(config), `${normalizeAccountId(accountId)}.json`);
}

export async function loadWeixinAccount(config: AppConfig, accountId: string): Promise<WeixinAccount | null> {
  const normalizedAccountId = normalizeAccountId(accountId);
  if (!normalizedAccountId) {
    return null;
  }

  try {
    const rawText = await fs.readFile(resolveAccountPath(config, normalizedAccountId), "utf8");
    const parsed = JSON.parse(rawText) as Partial<WeixinAccount> | null;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return {
      accountId: normalizedAccountId,
      rawAccountId: typeof parsed.rawAccountId === "string" ? parsed.rawAccountId : "",
      token: typeof parsed.token === "string" ? parsed.token.trim() : "",
      baseUrl: typeof parsed.baseUrl === "string" && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : config.weixin.baseUrl,
      userId: typeof parsed.userId === "string" ? parsed.userId.trim() : "",
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
    };
  } catch {
    return null;
  }
}

export async function saveWeixinAccount(
  config: AppConfig,
  rawAccountId: string,
  update: { token?: string; baseUrl?: string; userId?: string },
): Promise<WeixinAccount> {
  await ensureAccountsDir(config);
  const accountId = normalizeAccountId(rawAccountId);
  const existing = accountId ? await loadWeixinAccount(config, accountId) : null;
  const next: WeixinAccount = {
    accountId,
    rawAccountId: String(rawAccountId || "").trim() || existing?.rawAccountId || "",
    token: typeof update.token === "string" && update.token.trim() ? update.token.trim() : existing?.token || "",
    baseUrl: typeof update.baseUrl === "string" && update.baseUrl.trim()
      ? update.baseUrl.trim()
      : existing?.baseUrl || config.weixin.baseUrl,
    userId: typeof update.userId === "string" ? update.userId.trim() : existing?.userId || "",
    savedAt: new Date().toISOString(),
  };
  await fs.writeFile(resolveAccountPath(config, accountId), JSON.stringify(next, null, 2), "utf8");
  return next;
}

export async function listWeixinAccounts(config: AppConfig): Promise<WeixinAccount[]> {
  const accountsDir = await ensureAccountsDir(config);
  const entries = await fs.readdir(accountsDir, { withFileTypes: true });
  const accounts = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => loadWeixinAccount(config, entry.name.slice(0, -5))),
  );
  return accounts
    .filter((account): account is WeixinAccount => Boolean(account))
    .sort((left, right) => String(right.savedAt).localeCompare(String(left.savedAt)));
}

export async function resolveSelectedAccount(config: AppConfig, explicitAccountId?: string): Promise<WeixinAccount> {
  const accountId = normalizeAccountId(explicitAccountId || config.weixin.accountId);
  if (accountId) {
    const account = await loadWeixinAccount(config, accountId);
    if (!account) {
      throw new Error(`Weixin account not found: ${accountId}`);
    }
    if (!account.token) {
      throw new Error(`Weixin account is missing token: ${account.accountId}`);
    }
    return account;
  }

  const accounts = await listWeixinAccounts(config);
  if (accounts.length === 0) {
    throw new Error("No saved Weixin accounts found. Run `codex-wechat login` first.");
  }
  if (accounts.length > 1) {
    throw new Error(`Multiple Weixin accounts found. Set weixin.accountId. Available: ${accounts.map((account) => account.accountId).join(", ")}`);
  }
  if (!accounts[0].token) {
    throw new Error(`Weixin account is missing token: ${accounts[0].accountId}`);
  }
  return accounts[0];
}
