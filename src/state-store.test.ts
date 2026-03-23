import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { createFileStateStore } from "./state-store.ts";

describe("createFileStateStore", () => {
  test("persists sync cursor, conversations, and dedupe state", async () => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), "codex-wechat-state-"));
    const store = createFileStateStore({ rootDir });

    await store.saveSyncCursor("cursor-1");
    await store.saveConversationId("wxid_123", "wechat:wxid_123");
    await store.markProcessed("msg-1");

    expect(await store.loadSyncCursor()).toBe("cursor-1");
    expect(await store.loadConversationId("wxid_123")).toBe("wechat:wxid_123");
    expect(await store.hasProcessed("msg-1")).toBe(true);

    const dedupePath = path.join(rootDir, "state", "processed.json");
    const raw = JSON.parse(await readFile(dedupePath, "utf8")) as { ids: string[] };
    expect(raw.ids).toContain("msg-1");
  });
});
