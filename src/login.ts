import * as qrcodeTerminal from "qrcode-terminal";

import { saveWeixinAccount, type WeixinAccount } from "./account-store.ts";
import type { AppConfig } from "./config.ts";

const ACTIVE_LOGIN_TTL_MS = 5 * 60_000;
const MAX_QR_REFRESH_COUNT = 3;
const DEFAULT_LOGIN_TIMEOUT_MS = 8 * 60_000;
const QR_LONG_POLL_TIMEOUT_MS = 35_000;

function ensureTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

async function fetchQrCode(baseUrl: string, botType: string, fetchImpl: typeof fetch): Promise<{
  qrcode?: string;
  qrcode_img_content?: string;
}> {
  const url = new URL(`ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(botType)}`, ensureTrailingSlash(baseUrl));
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch QR code: HTTP ${response.status}`);
  }
  return response.json() as Promise<{ qrcode?: string; qrcode_img_content?: string }>;
}

async function pollQrStatus(baseUrl: string, qrcode: string, fetchImpl: typeof fetch): Promise<{
  status?: string;
  bot_token?: string;
  ilink_bot_id?: string;
  ilink_user_id?: string;
  baseurl?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QR_LONG_POLL_TIMEOUT_MS);
  try {
    const url = new URL(`ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`, ensureTrailingSlash(baseUrl));
    const response = await fetchImpl(url, {
      headers: {
        "iLink-App-ClientVersion": "1",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Failed to poll QR status: HTTP ${response.status}`);
    }
    return response.json() as Promise<{
      status?: string;
      bot_token?: string;
      ilink_bot_id?: string;
      ilink_user_id?: string;
      baseurl?: string;
    }>;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { status: "wait" };
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function defaultRenderQrCode(content: string): void {
  try {
    qrcodeTerminal.generate(content, { small: true });
  } catch {
    console.log(content);
  }
}

export async function runLoginFlow(
  config: AppConfig,
  options: {
    fetchImpl?: typeof fetch;
    renderQrCode?: (content: string) => void;
    timeoutMs?: number;
  } = {},
): Promise<WeixinAccount> {
  const fetchImpl = options.fetchImpl || fetch;
  const renderQrCode = options.renderQrCode || defaultRenderQrCode;
  const timeoutMs = options.timeoutMs || DEFAULT_LOGIN_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  let refreshCount = 1;
  let qrIssuedAt = Date.now();
  let currentQr = await fetchQrCode(config.weixin.baseUrl, config.weixin.qrBotType, fetchImpl);
  if (!currentQr.qrcode || !currentQr.qrcode_img_content) {
    throw new Error("QR login response is missing QR code data");
  }
  console.log("[codex-wechat] Scan the QR code below with Weixin:");
  renderQrCode(currentQr.qrcode_img_content);

  while (Date.now() < deadline) {
    if (Date.now() - qrIssuedAt > ACTIVE_LOGIN_TTL_MS) {
      if (refreshCount >= MAX_QR_REFRESH_COUNT) {
        throw new Error("QR code expired too many times. Re-run login.");
      }
      currentQr = await fetchQrCode(config.weixin.baseUrl, config.weixin.qrBotType, fetchImpl);
      refreshCount += 1;
      qrIssuedAt = Date.now();
      if (!currentQr.qrcode || !currentQr.qrcode_img_content) {
        throw new Error("QR login response is missing QR code data");
      }
      console.log("[codex-wechat] QR code expired. Refreshed:");
      renderQrCode(currentQr.qrcode_img_content);
    }

    const status = await pollQrStatus(config.weixin.baseUrl, currentQr.qrcode, fetchImpl);
    if (status.status === "wait") {
      continue;
    }
    if (status.status === "scaned") {
      console.log("[codex-wechat] QR code scanned. Confirm on Weixin.");
      continue;
    }
    if (status.status === "expired") {
      if (refreshCount >= MAX_QR_REFRESH_COUNT) {
        throw new Error("QR code expired too many times. Re-run login.");
      }
      currentQr = await fetchQrCode(config.weixin.baseUrl, config.weixin.qrBotType, fetchImpl);
      refreshCount += 1;
      qrIssuedAt = Date.now();
      if (!currentQr.qrcode || !currentQr.qrcode_img_content) {
        throw new Error("QR login response is missing QR code data");
      }
      console.log("[codex-wechat] QR code expired. Refreshed:");
      renderQrCode(currentQr.qrcode_img_content);
      continue;
    }
    if (status.status === "confirmed") {
      if (!status.bot_token || !status.ilink_bot_id) {
        throw new Error("Login confirmed but bot token or account id is missing");
      }
      return saveWeixinAccount(config, status.ilink_bot_id, {
        token: status.bot_token,
        baseUrl: status.baseurl || config.weixin.baseUrl,
        userId: status.ilink_user_id || "",
      });
    }
  }

  throw new Error("Login timed out. Re-run login.");
}
