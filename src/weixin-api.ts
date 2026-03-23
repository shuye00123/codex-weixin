import crypto from "node:crypto";

const DEFAULT_LONG_POLL_TIMEOUT_MS = 35_000;
const DEFAULT_TIMEOUT_MS = 15_000;

function ensureTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

function randomWechatUin(): string {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), "utf8").toString("base64");
}

async function apiFetch(params: {
  baseUrl: string;
  endpoint: string;
  token: string;
  body: string;
  timeoutMs: number;
  label: string;
}): Promise<string> {
  const url = new URL(params.endpoint, ensureTrailingSlash(params.baseUrl));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        AuthorizationType: "ilink_bot_token",
        Authorization: `Bearer ${params.token}`,
        "Content-Length": String(Buffer.byteLength(params.body, "utf8")),
        "X-WECHAT-UIN": randomWechatUin(),
      },
      body: params.body,
      signal: controller.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`${params.label} ${response.status}: ${rawText}`);
    }
    return rawText;
  } finally {
    clearTimeout(timer);
  }
}

export async function getUpdates(params: {
  baseUrl: string;
  token: string;
  getUpdatesBuf: string;
  timeoutMs?: number;
}): Promise<{ ret?: number; msgs?: unknown[]; get_updates_buf?: string; longpolling_timeout_ms?: number }> {
  const timeoutMs = params.timeoutMs || DEFAULT_LONG_POLL_TIMEOUT_MS;
  try {
    const rawText = await apiFetch({
      baseUrl: params.baseUrl,
      endpoint: "ilink/bot/getupdates",
      token: params.token,
      timeoutMs,
      label: "getUpdates",
      body: JSON.stringify({
        get_updates_buf: params.getUpdatesBuf || "",
      }),
    });
    return JSON.parse(rawText) as { ret?: number; msgs?: unknown[]; get_updates_buf?: string; longpolling_timeout_ms?: number };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ret: 0, msgs: [], get_updates_buf: params.getUpdatesBuf };
    }
    throw error;
  }
}

export async function sendMessage(params: {
  baseUrl: string;
  token: string;
  body: unknown;
  timeoutMs?: number;
}): Promise<void> {
  await apiFetch({
    baseUrl: params.baseUrl,
    endpoint: "ilink/bot/sendmessage",
    token: params.token,
    timeoutMs: params.timeoutMs || DEFAULT_TIMEOUT_MS,
    label: "sendMessage",
    body: JSON.stringify(params.body),
  });
}

export async function getUploadUrl(params: {
  baseUrl: string;
  token: string;
  filekey: string;
  media_type: number;
  to_user_id: string;
  rawsize: number;
  rawfilemd5: string;
  filesize: number;
  no_need_thumb: boolean;
  aeskey: string;
}): Promise<{ upload_param?: string }> {
  const rawText = await apiFetch({
    baseUrl: params.baseUrl,
    endpoint: "ilink/bot/getuploadurl",
    token: params.token,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    label: "getUploadUrl",
    body: JSON.stringify(params),
  });
  return JSON.parse(rawText) as { upload_param?: string };
}
