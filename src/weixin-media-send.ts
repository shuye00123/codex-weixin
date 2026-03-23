import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { getUploadUrl, sendMessage } from "./weixin-api.ts";

const WEIXIN_MEDIA_TYPE = {
  IMAGE: 1,
  FILE: 3,
};

function getMimeFromFilename(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) {
    return ext === ".png" ? "image/png" : "image/jpeg";
  }
  return "application/octet-stream";
}

function encryptAesEcb(plaintext: Buffer, key: Buffer): Buffer {
  const cipher = crypto.createCipheriv("aes-128-ecb", key, null);
  return Buffer.concat([cipher.update(plaintext), cipher.final()]);
}

function aesEcbPaddedSize(plaintextSize: number): number {
  return Math.ceil((plaintextSize + 1) / 16) * 16;
}

function buildCdnUploadUrl(params: { cdnBaseUrl: string; uploadParam: string; filekey: string }): string {
  return `${params.cdnBaseUrl}/upload?encrypted_query_param=${encodeURIComponent(params.uploadParam)}&filekey=${encodeURIComponent(params.filekey)}`;
}

async function uploadBufferToCdn(params: {
  buf: Buffer;
  uploadParam: string;
  filekey: string;
  cdnBaseUrl: string;
  aeskey: Buffer;
}): Promise<{ downloadParam: string }> {
  const ciphertext = encryptAesEcb(params.buf, params.aeskey);
  const cdnUrl = buildCdnUploadUrl(params);
  const response = await fetch(cdnUrl, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: new Uint8Array(ciphertext),
  });
  if (response.status !== 200) {
    throw new Error(`CDN upload failed: ${response.status}`);
  }
  const downloadParam = response.headers.get("x-encrypted-param") || "";
  if (!downloadParam) {
    throw new Error("CDN upload response missing x-encrypted-param header");
  }
  return { downloadParam };
}

function buildMediaRef(uploaded: { downloadEncryptedQueryParam: string; aeskey: string }) {
  return {
    encrypt_query_param: uploaded.downloadEncryptedQueryParam,
    aes_key: Buffer.from(uploaded.aeskey).toString("base64"),
    encrypt_type: 1,
  };
}

export async function sendWeixinMediaFile(params: {
  filePath: string;
  to: string;
  contextToken: string;
  baseUrl: string;
  token: string;
  cdnBaseUrl: string;
}): Promise<void> {
  const plaintext = await fs.readFile(params.filePath);
  const rawsize = plaintext.length;
  const rawfilemd5 = crypto.createHash("md5").update(plaintext).digest("hex");
  const filesize = aesEcbPaddedSize(rawsize);
  const filekey = crypto.randomBytes(16).toString("hex");
  const aeskey = crypto.randomBytes(16);
  const mime = getMimeFromFilename(params.filePath);
  const mediaType = mime.startsWith("image/") ? WEIXIN_MEDIA_TYPE.IMAGE : WEIXIN_MEDIA_TYPE.FILE;

  const uploadInfo = await getUploadUrl({
    baseUrl: params.baseUrl,
    token: params.token,
    filekey,
    media_type: mediaType,
    to_user_id: params.to,
    rawsize,
    rawfilemd5,
    filesize,
    no_need_thumb: true,
    aeskey: aeskey.toString("hex"),
  });
  if (!uploadInfo.upload_param) {
    throw new Error("getUploadUrl returned no upload_param");
  }

  const { downloadParam } = await uploadBufferToCdn({
    buf: plaintext,
    uploadParam: uploadInfo.upload_param,
    filekey,
    cdnBaseUrl: params.cdnBaseUrl,
    aeskey,
  });

  const item = mime.startsWith("image/")
    ? {
      type: 2,
      image_item: {
        media: buildMediaRef({
          downloadEncryptedQueryParam: downloadParam,
          aeskey: aeskey.toString("hex"),
        }),
        mid_size: filesize,
      },
    }
    : {
      type: 4,
      file_item: {
        media: buildMediaRef({
          downloadEncryptedQueryParam: downloadParam,
          aeskey: aeskey.toString("hex"),
        }),
        file_name: path.basename(params.filePath),
        len: String(rawsize),
      },
    };

  await sendMessage({
    baseUrl: params.baseUrl,
    token: params.token,
    body: {
      msg: {
        from_user_id: "",
        to_user_id: params.to,
        client_id: crypto.randomUUID(),
        message_type: 2,
        message_state: 2,
        item_list: [item],
        context_token: params.contextToken,
      },
    },
  });
}
