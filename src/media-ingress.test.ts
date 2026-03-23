import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { cleanupMaterializedAttachments, materializeInboundAttachments } from "./media-ingress.ts";

describe("materializeInboundAttachments", () => {
  test("downloads remote attachment metadata into local temp files", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-media-"));
    const fetchMock = async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 });

    const attachments = await materializeInboundAttachments({
      tempDir: rootDir,
      attachments: [
        {
          kind: "image",
          filename: "diagram.png",
          remoteUrl: "https://example.com/media/diagram.png",
        },
      ],
      fetchImpl: fetchMock,
    });

    expect(attachments[0].path).toContain(rootDir);
    expect(await readFile(attachments[0].path!)).toEqual(Buffer.from([1, 2, 3]));
  });

  test("downloads and decrypts weixin cdn media when encrypted metadata is present", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-media-"));

    const attachments = await materializeInboundAttachments({
      tempDir: rootDir,
      attachments: [
        {
          kind: "image",
          filename: "diagram.png",
          encryptedQueryParam: "enc-1",
          aesKey: "YWJjZGVmZ2hpamtsbW5vcA==",
        },
      ],
      fetchImpl: async () => new Response(new Uint8Array([9, 9, 9]), { status: 200 }),
      decryptImpl: async (encryptedQueryParam, aesKey) => {
        expect(encryptedQueryParam).toBe("enc-1");
        expect(aesKey).toBe("YWJjZGVmZ2hpamtsbW5vcA==");
        return Buffer.from([4, 5, 6]);
      },
    });

    expect(await readFile(attachments[0].path!)).toEqual(Buffer.from([4, 5, 6]));
  });

  test("cleans up only files that were materialized under the temp root", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-media-"));
    const materializedPath = path.join(rootDir, "ingress.txt");
    const externalPath = path.join(os.tmpdir(), `codex-wechat-external-${Date.now()}.txt`);

    await writeFile(materializedPath, "temp", "utf8");
    await writeFile(externalPath, "external", "utf8");

    await cleanupMaterializedAttachments({
      tempDir: rootDir,
      attachments: [
        { kind: "file", path: materializedPath },
        { kind: "file", path: externalPath },
      ],
    });

    await expect(readFile(materializedPath, "utf8")).rejects.toThrow();
    await expect(readFile(externalPath, "utf8")).resolves.toBe("external");
    await rm(externalPath, { force: true });
  });
});
