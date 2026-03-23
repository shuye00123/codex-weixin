import { chunkWechatText } from "./text.ts";
import type {
  Authorizer,
  CodexClient,
  InboundEvent,
  SessionRouter,
  StateStore,
  WeixinClient,
  WeixinOutboundMessage,
} from "./types.ts";

type OrchestratorDeps = {
  authorizer: Authorizer;
  sessionRouter: SessionRouter;
  stateStore: StateStore;
  codexClient: CodexClient;
  weixinClient: WeixinClient;
};

const THREAD_TITLE_PREVIEW_LENGTH = 20;

function parseCodexCommand(text: string | undefined): { name: string; args: string } | null {
  const normalized = typeof text === "string" ? text.trim() : "";
  if (!normalized.startsWith("/codex")) {
    return null;
  }
  const rest = normalized.slice("/codex".length).trim();
  if (!rest) {
    return { name: "help", args: "" };
  }
  const firstSpace = rest.indexOf(" ");
  if (firstSpace === -1) {
    return { name: rest.toLowerCase(), args: "" };
  }
  return {
    name: rest.slice(0, firstSpace).toLowerCase(),
    args: rest.slice(firstSpace + 1).trim(),
  };
}

function buildGlobalHelpText(): string {
  return [
    "Supported commands:",
    "/help - show this help",
    "/ping - check bridge health",
    "/reset - reset the current conversation",
    "/codex where - show the current thread and thread count",
    "/codex new - create and switch to a new thread",
    "/codex threads - list visible threads",
    "/codex switch <threadId> - switch to an existing thread",
    "/codex resume <threadId> - resume an existing thread",
    "/codex stop - stop the active thread turn",
    "/codex help - show this help",
  ].join("\n");
}

function summarizeThreadTitle(title: string): string {
  const normalized = title.trim().replace(/\s+/g, " ");
  const chars = Array.from(normalized);
  if (chars.length <= THREAD_TITLE_PREVIEW_LENGTH) {
    return normalized;
  }
  return `${chars.slice(0, THREAD_TITLE_PREVIEW_LENGTH).join("")}...`;
}

function summarizeThreadCwd(cwd: string): string {
  const normalized = cwd.trim();
  if (!normalized) {
    return normalized;
  }

  const separator = normalized.includes("\\") ? "\\" : normalized.includes("/") ? "/" : "";
  if (!separator) {
    return normalized;
  }

  const parts = normalized.split(/[\\/]+/).filter(Boolean);
  if (parts.length > 4) {
    const prefix = normalized.startsWith(separator) ? separator : "";
    return `${prefix}${parts.slice(0, 2).join(separator)}${separator}...${separator}${parts.slice(-2).join(separator)}`;
  }

  if (normalized.length <= 36) {
    return normalized;
  }

  return `${normalized.slice(0, 16)}...${normalized.slice(-16)}`;
}

function buildTextMessages(text: string, to: string, contextToken: string): WeixinOutboundMessage[] {
  return chunkWechatText(text).map((chunk) => ({
    kind: "text" as const,
    to,
    text: chunk,
    contextToken,
  }));
}

export function createOrchestrator(deps: OrchestratorDeps) {
  return {
    async handleEvent(event: InboundEvent): Promise<void> {
      if (!deps.authorizer.isAllowedSender(event.senderId)) {
        return;
      }
      if (await deps.stateStore.hasProcessed(event.messageId)) {
        return;
      }

      if (event.text?.trim() === "/reset") {
        const conversationId = deps.sessionRouter.resetConversationId(event.senderId);
        if (event.contextToken) {
          await deps.weixinClient.sendMessages([
            {
              kind: "text",
              to: event.senderId,
              text: `Conversation reset: ${conversationId}`,
              contextToken: event.contextToken,
            },
          ]);
        }
        await deps.stateStore.markProcessed(event.messageId);
        return;
      }

      if (event.text?.trim() === "/ping") {
        const [weixinHealth, codexHealth] = await Promise.all([
          deps.weixinClient.checkHealth(),
          deps.codexClient.checkHealth(),
        ]);
        if (event.contextToken) {
          await deps.weixinClient.sendMessages([
            {
              kind: "text",
              to: event.senderId,
              text: [
                `wechat: ${weixinHealth.ok ? "ok" : "fail"} (${weixinHealth.detail})`,
                `codex: ${codexHealth.ok ? "ok" : "fail"} (${codexHealth.detail})`,
              ].join("\n"),
              contextToken: event.contextToken,
            },
          ]);
        }
        await deps.stateStore.markProcessed(event.messageId);
        return;
      }

      if (event.text?.trim() === "/help") {
        if (event.contextToken) {
          await deps.weixinClient.sendMessages([
            {
              kind: "text",
              to: event.senderId,
              text: buildGlobalHelpText(),
              contextToken: event.contextToken,
            },
          ]);
        }
        await deps.stateStore.markProcessed(event.messageId);
        return;
      }

      const codexCommand = parseCodexCommand(event.text);
      if (codexCommand) {
        let replyText = "";
        if (codexCommand.name === "where") {
          const threads = await deps.codexClient.listThreads();
          replyText = `thread: ${deps.sessionRouter.getCurrentConversationId(event.senderId)}\nthreads: ${threads.length}`;
        } else if (codexCommand.name === "new") {
          const threadId = await deps.codexClient.createThread();
          deps.sessionRouter.setCurrentConversationId(event.senderId, threadId);
          replyText = `Switched to new thread: ${threadId}`;
        } else if (codexCommand.name === "threads") {
          const current = deps.sessionRouter.getCurrentConversationId(event.senderId);
          const lines = (await deps.codexClient.listThreads())
            .map((thread) => `- ${thread.id} | ${summarizeThreadTitle(thread.title || "(untitled)")} | ${summarizeThreadCwd(thread.cwd || "(no cwd)")}${thread.id === current ? " (current)" : ""}`);
          replyText = `Threads:\n${lines.join("\n")}`;
        } else if (codexCommand.name === "switch") {
          const switched = await deps.codexClient.resumeThread(codexCommand.args);
          deps.sessionRouter.setCurrentConversationId(event.senderId, switched);
          replyText = `Switched thread: ${switched}`;
        } else if (codexCommand.name === "resume") {
          const switched = await deps.codexClient.resumeThread(codexCommand.args);
          deps.sessionRouter.setCurrentConversationId(event.senderId, switched);
          replyText = `Resumed thread: ${switched}`;
        } else if (codexCommand.name === "stop") {
          const threadId = deps.sessionRouter.getCurrentConversationId(event.senderId);
          await deps.codexClient.stopThread(threadId);
          replyText = `Stop request sent for thread: ${threadId}`;
        } else {
          replyText = buildGlobalHelpText();
        }
        if (event.contextToken) {
          await deps.weixinClient.sendMessages([
            {
              kind: "text",
              to: event.senderId,
              text: replyText,
              contextToken: event.contextToken,
            },
          ]);
        }
        await deps.stateStore.markProcessed(event.messageId);
        return;
      }

      const conversationId = deps.sessionRouter.resolveConversationId(event.senderId);
      const result = await deps.codexClient.respond({
        conversationId,
        event,
      });
      deps.sessionRouter.setCurrentConversationId(event.senderId, result.conversationId);

      if (event.contextToken) {
        const outbound: WeixinOutboundMessage[] = [
          ...buildTextMessages(result.replyText, event.senderId, event.contextToken),
          ...result.artifacts.map((artifact) => ({
            kind: artifact.kind,
            to: event.senderId,
            path: artifact.path,
            displayName: artifact.displayName,
            contextToken: event.contextToken!,
          })),
        ];
        if (outbound.length > 0) {
          await deps.weixinClient.sendMessages(outbound);
        }
      }

      await deps.stateStore.markProcessed(event.messageId);
    },
  };
}
