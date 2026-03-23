function normalizeString(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === "string" && content.trim()) {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((entry) => {
        if (typeof entry === "string") {
          return entry.trim();
        }
        if (entry && typeof entry === "object" && "text" in entry) {
          const text = (entry as { text?: unknown }).text;
          return typeof text === "string" ? text.trim() : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (content && typeof content === "object" && "text" in content) {
    const text = (content as { text?: unknown }).text;
    return typeof text === "string" ? text.trim() : "";
  }
  return "";
}

export function extractThreadId(response: unknown): string {
  const result = response as { result?: { thread?: { id?: string } } };
  return normalizeString(result?.result?.thread?.id);
}

export function extractThreadsFromListResponse(response: unknown): Array<{
  id: string;
  title: string;
  cwd: string;
  updatedAt: number;
}> {
  const result = response as {
    result?: {
      data?: Array<{ id?: unknown; name?: unknown; preview?: unknown; cwd?: unknown; updatedAt?: unknown }>;
    };
  };
  const items = Array.isArray(result.result?.data) ? result.result!.data : [];
  return items
    .map((item) => ({
      id: normalizeString(item.id),
      title: normalizeString(item.name) || normalizeString(item.preview),
      cwd: normalizeString(item.cwd),
      updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : Number(item.updatedAt || 0),
    }))
    .filter((item) => item.id);
}

export function extractAssistantDelta(message: unknown): { threadId: string; text: string } | null {
  const payload = message as {
    method?: string;
    params?: {
      threadId?: string;
      item?: { type?: string; text?: string; content?: unknown };
      delta?: string;
      content?: unknown;
    };
  };
  const method = normalizeString(payload.method);
  const threadId = normalizeString(payload.params?.threadId);
  if (!threadId) {
    return null;
  }

  if (method === "item/agentMessage/delta") {
    return {
      threadId,
      text: normalizeString(payload.params?.delta) || extractTextFromContent(payload.params?.content),
    };
  }

  if (method === "item/completed" && normalizeString(payload.params?.item?.type).toLowerCase() === "agentmessage") {
    return {
      threadId,
      text: extractTextFromContent(payload.params?.item?.text || payload.params?.item?.content),
    };
  }

  return null;
}

export function extractRunState(message: unknown): { threadId: string; state: "completed" | "failed" } | null {
  const payload = message as {
    method?: string;
    params?: {
      threadId?: string;
      turn?: { threadId?: string; status?: string; error?: { message?: string } };
      error?: { message?: string };
    };
  };
  const method = normalizeString(payload.method);
  const threadId = normalizeString(payload.params?.threadId || payload.params?.turn?.threadId);
  if (!threadId) {
    return null;
  }
  if (method === "turn/completed") {
    const status = normalizeString(payload.params?.turn?.status).toLowerCase();
    return { threadId, state: status === "failed" ? "failed" : "completed" };
  }
  if (method === "turn/failed") {
    return { threadId, state: "failed" };
  }
  return null;
}
