import fs from "node:fs/promises";
import path from "node:path";
import { createDecipheriv } from "node:crypto";

import type { Attachment } from "./types.ts";

function buildCdnDownloadUrl(encryptedQueryParam: string, cdnBaseUrl: string): string {
  return `${cdnBaseUrl}/download?encrypted_query_param=${encodeURIComponent(encryptedQueryParam)}`;
}

function parseAesKey(aesKeyBase64: string): Buffer {
  const decoded = Buffer.from(aesKeyBase64, "base64");
  if (decoded.length === 16) {
    return decoded;
  }
  if (decoded.length === 32 && /^[0-9a-fA-F]{32}$/.test(decoded.toString("ascii"))) {
    return Buffer.from(decoded.toString("ascii"), "hex");
  }
  throw new Error(`invalid aes key length: ${decoded.length}`);
}

function decryptAesEcb(ciphertext: Buffer, key: Buffer): Buffer {
  const decipher = createDecipheriv("aes-128-ecb", key, null);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

async function defaultDecryptImpl(
  encryptedQueryParam: string,
  aesKey: string,
  fetchImpl: typeof fetch,
  cdnBaseUrl: string,
): Promise<Buffer> {
  const url = buildCdnDownloadUrl(encryptedQueryParam, cdnBaseUrl);
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`attachment download failed: HTTP ${response.status}`);
  }
  const ciphertext = Buffer.from(await response.arrayBuffer());
  return decryptAesEcb(ciphertext, parseAesKey(aesKey));
}

export async function materializeInboundAttachments(params: {
  tempDir: string;
  attachments: Attachment[];
  fetchImpl?: typeof fetch;
  decryptImpl?: (encryptedQueryParam: string, aesKey: string) => Promise<Buffer>;
  cdnBaseUrl?: string;
}): Promise<Attachment[]> {
  const fetchImpl = params.fetchImpl || fetch;
  await fs.mkdir(params.tempDir, { recursive: true });

  return Promise.all(params.attachments.map(async (attachment, index) => {
    if (attachment.encryptedQueryParam && attachment.aesKey) {
      const filename = attachment.filename || `${attachment.kind}-${index}`;
      const filePath = path.join(params.tempDir, filename);
      const bytes = params.decryptImpl
        ? await params.decryptImpl(attachment.encryptedQueryParam, attachment.aesKey)
        : await defaultDecryptImpl(
            attachment.encryptedQueryParam,
            attachment.aesKey,
            fetchImpl,
            params.cdnBaseUrl || "https://novac2c.cdn.weixin.qq.com/c2c",
          );
      await fs.writeFile(filePath, bytes);
      return {
        ...attachment,
        path: filePath,
      };
    }

    if (!attachment.remoteUrl) {
      return attachment;
    }

    const response = await fetchImpl(attachment.remoteUrl);
    if (!response.ok) {
      throw new Error(`attachment download failed: HTTP ${response.status}`);
    }

    const filename = attachment.filename || `${attachment.kind}-${index}`;
    const filePath = path.join(params.tempDir, filename);
    const bytes = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(filePath, bytes);

    return {
      ...attachment,
      path: filePath,
    };
  }));
}

export async function cleanupMaterializedAttachments(params: {
  tempDir: string;
  attachments: Attachment[];
}): Promise<void> {
  const tempRoot = path.resolve(params.tempDir);
  const candidates = new Set(
    params.attachments
      .map((attachment) => attachment.path)
      .filter((value): value is string => Boolean(value))
      .map((filePath) => path.resolve(filePath)),
  );

  await Promise.all(Array.from(candidates).map(async (filePath) => {
    if (!filePath.startsWith(tempRoot)) {
      return;
    }
    try {
      await fs.rm(filePath, { force: true });
    } catch {
      // Best-effort cleanup only.
    }
  }));
}
