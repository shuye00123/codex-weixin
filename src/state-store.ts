import fs from "node:fs/promises";
import path from "node:path";

type StoreShape = {
  syncCursor: string;
  conversations: Record<string, string>;
  ids: string[];
};

function createEmptyState(): StoreShape {
  return {
    syncCursor: "",
    conversations: {},
    ids: [],
  };
}

async function ensureDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true });
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createFileStateStore(params: { rootDir: string }) {
  const stateDir = path.join(params.rootDir, "state");
  const syncPath = path.join(stateDir, "sync.json");
  const conversationsPath = path.join(stateDir, "conversations.json");
  const processedPath = path.join(stateDir, "processed.json");

  return {
    async loadSyncCursor(): Promise<string> {
      const state = await readJsonFile<{ syncCursor?: string }>(syncPath, {});
      return typeof state.syncCursor === "string" ? state.syncCursor : "";
    },

    async saveSyncCursor(cursor: string): Promise<void> {
      await ensureDir(stateDir);
      await fs.writeFile(syncPath, JSON.stringify({ syncCursor: cursor }, null, 2), "utf8");
    },

    async loadConversationId(senderId: string): Promise<string> {
      const state = await readJsonFile<Record<string, string>>(conversationsPath, {});
      return state[senderId] || "";
    },

    async saveConversationId(senderId: string, conversationId: string): Promise<void> {
      await ensureDir(stateDir);
      const state = await readJsonFile<Record<string, string>>(conversationsPath, {});
      state[senderId] = conversationId;
      await fs.writeFile(conversationsPath, JSON.stringify(state, null, 2), "utf8");
    },

    async hasProcessed(messageId: string): Promise<boolean> {
      const state = await readJsonFile<{ ids?: string[] }>(processedPath, createEmptyState());
      return Array.isArray(state.ids) && state.ids.includes(messageId);
    },

    async markProcessed(messageId: string): Promise<void> {
      await ensureDir(stateDir);
      const state = await readJsonFile<{ ids?: string[] }>(processedPath, createEmptyState());
      const nextIds = Array.isArray(state.ids) ? state.ids.filter((id) => id !== messageId) : [];
      nextIds.push(messageId);
      const trimmedIds = nextIds.slice(-2000);
      await fs.writeFile(processedPath, JSON.stringify({ ids: trimmedIds }, null, 2), "utf8");
    },
  };
}
