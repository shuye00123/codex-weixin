import { describe, expect, test, vi } from "vitest";

import { createOrchestrator } from "./orchestrator.ts";
import type { CodexClient, CodexResponse, InboundEvent, WeixinOutboundMessage } from "./types.ts";

function makeEvent(overrides: Partial<InboundEvent> = {}): InboundEvent {
  return {
    senderId: "wxid_123",
    messageId: "msg-1",
    sessionKey: "wechat:wxid_123",
    text: "hello",
    attachments: [],
    contextToken: "context-token",
    timestamp: 123,
    ...overrides,
  };
}

const GLOBAL_HELP_TEXT = [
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

describe("createOrchestrator", () => {
  function makeRouter() {
    return {
      resolveConversationId: vi.fn(() => "wechat:wxid_123"),
      resetConversationId: vi.fn(() => "wechat:wxid_123:reset-1"),
      createConversationId: vi.fn(() => "wechat:wxid_123:new-1"),
      switchConversationId: vi.fn(() => "wechat:wxid_123"),
      getCurrentConversationId: vi.fn(() => "wechat:wxid_123"),
      listConversationIds: vi.fn(() => ["wechat:wxid_123"]),
      setCurrentConversationId: vi.fn((_: string, id: string) => id),
    };
  }

  function makeCodexClient(overrides: Partial<CodexClient> = {}) {
    return {
      respond: overrides.respond || vi.fn(async (): Promise<CodexResponse> => ({
        conversationId: "wechat:wxid_123",
        replyText: "done",
        artifacts: [],
      })),
      checkHealth: overrides.checkHealth || vi.fn(async () => ({ ok: true, detail: "ok" })),
      listThreads: overrides.listThreads || vi.fn(async () => []),
      createThread: overrides.createThread || vi.fn(async () => "thread-new"),
      resumeThread: overrides.resumeThread || vi.fn(async (threadId: string) => threadId),
      stopThread: overrides.stopThread || vi.fn(async () => true),
    } as CodexClient & Record<string, ReturnType<typeof vi.fn>>;
  }

  test("calls codex and sends chunked text plus artifacts", async () => {
    const sent: WeixinOutboundMessage[] = [];
    const markProcessed = vi.fn(async () => {});
    const hasProcessed = vi.fn(async () => false);
    const router = makeRouter();
    const codexRespond = vi.fn(async (): Promise<CodexResponse> => ({
      conversationId: "wechat:wxid_123",
      replyText: `${"a".repeat(3790)}\n${"b".repeat(40)}`,
      artifacts: [{ kind: "file", path: "C:\\temp\\result.txt", displayName: "result.txt" }],
    }));

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: (senderId) => senderId === "wxid_123" },
      sessionRouter: router,
      stateStore: {
        hasProcessed,
        markProcessed,
      },
      codexClient: {
        ...makeCodexClient(),
        respond: codexRespond,
        checkHealth: async () => ({ ok: true, detail: "ok" }),
      },
      weixinClient: {
        sendMessages: async (messages) => {
          sent.push(...messages);
        },
        checkHealth: async () => ({ ok: true, detail: "ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent());

    expect(codexRespond).toHaveBeenCalledWith({
      conversationId: "wechat:wxid_123",
      event: makeEvent(),
    });
    expect(sent).toEqual([
      { kind: "text", to: "wxid_123", text: "a".repeat(3790), contextToken: "context-token" },
      { kind: "text", to: "wxid_123", text: "b".repeat(40), contextToken: "context-token" },
      {
        kind: "file",
        to: "wxid_123",
        path: "C:\\temp\\result.txt",
        displayName: "result.txt",
        contextToken: "context-token",
      },
    ]);
    expect(markProcessed).toHaveBeenCalledWith("msg-1");
  });

  test("skips outbound delivery when context token is missing", async () => {
    const sendMessages = vi.fn(async () => {});
    const codexRespond = vi.fn(async (): Promise<CodexResponse> => ({
      conversationId: "wechat:wxid_123",
      replyText: "done",
      artifacts: [],
    }));

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: makeRouter(),
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient: {
        ...makeCodexClient(),
        respond: codexRespond,
        checkHealth: async () => ({ ok: true, detail: "ok" }),
      },
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ contextToken: undefined }));

    expect(sendMessages).not.toHaveBeenCalled();
  });

  test("handles reset command without calling codex", async () => {
    const sendMessages = vi.fn(async () => {});
    const router = makeRouter();
    const codexRespond = vi.fn();

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: router,
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient: {
        ...makeCodexClient(),
        respond: codexRespond,
        checkHealth: async () => ({ ok: true, detail: "ok" }),
      },
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ text: "/reset" }));

    expect(router.resetConversationId).toHaveBeenCalledWith("wxid_123");
    expect(codexRespond).not.toHaveBeenCalled();
    expect(sendMessages).toHaveBeenCalledWith([
      {
        kind: "text",
        to: "wxid_123",
        text: "Conversation reset: wechat:wxid_123:reset-1",
        contextToken: "context-token",
      },
    ]);
  });

  test("handles ping command with bridge health summary", async () => {
    const sendMessages = vi.fn(async () => {});

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: makeRouter(),
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient: makeCodexClient({
        respond: vi.fn(),
        checkHealth: async () => ({ ok: true, detail: "rpc ok" }),
      }),
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ text: "/ping" }));

    expect(sendMessages).toHaveBeenCalledWith([
      {
        kind: "text",
        to: "wxid_123",
        text: "wechat: ok (weixin ok)\ncodex: ok (rpc ok)",
        contextToken: "context-token",
      },
    ]);
  });

  test("handles top-level /help with unified command list", async () => {
    const sendMessages = vi.fn(async () => {});
    const codexRespond = vi.fn();

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: makeRouter(),
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient: {
        ...makeCodexClient(),
        respond: codexRespond,
      },
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ text: "/help" }));

    expect(codexRespond).not.toHaveBeenCalled();
    expect(sendMessages).toHaveBeenCalledWith([
      {
        kind: "text",
        to: "wxid_123",
        text: GLOBAL_HELP_TEXT,
        contextToken: "context-token",
      },
    ]);
  });

  test("handles /codex where without calling codex", async () => {
    const sendMessages = vi.fn(async () => {});
    const router = makeRouter();
    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: router,
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient: makeCodexClient({
        respond: vi.fn(),
        checkHealth: vi.fn(async () => ({ ok: true, detail: "rpc ok" })),
        listThreads: vi.fn(async () => [
          { id: "thread-1", title: "First", cwd: "C:\\repo1", updatedAt: 2 },
          { id: "thread-2", title: "Second", cwd: "C:\\repo2", updatedAt: 1 },
        ]),
      }),
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ text: "/codex where" }));

    expect(sendMessages).toHaveBeenCalledWith([
      {
        kind: "text",
        to: "wxid_123",
        text: "thread: wechat:wxid_123\nthreads: 2",
        contextToken: "context-token",
      },
    ]);
  });

  test("handles /codex new and /codex switch <threadId>", async () => {
    const sendMessages = vi.fn(async () => {});
    const router = makeRouter();
    router.switchConversationId.mockReturnValue("thread-1");
    const codexClient = makeCodexClient({
      createThread: vi.fn(async () => "thread-new"),
      resumeThread: vi.fn(async (threadId: string) => threadId),
    });

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: router,
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient,
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ messageId: "msg-new", text: "/codex new" }));
    await orchestrator.handleEvent(makeEvent({ messageId: "msg-switch", text: "/codex switch thread-1" }));

    expect(codexClient.createThread).toHaveBeenCalledTimes(1);
    expect(router.setCurrentConversationId).toHaveBeenCalledWith("wxid_123", "thread-new");
    expect(codexClient.resumeThread).toHaveBeenCalledWith("thread-1");
    expect(sendMessages).toHaveBeenNthCalledWith(1, [
      {
        kind: "text",
        to: "wxid_123",
        text: "Switched to new thread: thread-new",
        contextToken: "context-token",
      },
    ]);
    expect(sendMessages).toHaveBeenNthCalledWith(2, [
      {
        kind: "text",
        to: "wxid_123",
        text: "Switched thread: thread-1",
        contextToken: "context-token",
      },
    ]);
    expect(router.setCurrentConversationId).toHaveBeenCalledWith("wxid_123", "thread-1");
  });

  test("handles /codex threads and /codex resume <threadId>", async () => {
    const sendMessages = vi.fn(async () => {});
    const router = makeRouter();
    router.getCurrentConversationId.mockReturnValue("thread-2");
    const codexClient = makeCodexClient({
      respond: vi.fn(),
      checkHealth: vi.fn(async () => ({ ok: true, detail: "rpc ok" })),
      listThreads: vi.fn(async () => [
        { id: "thread-1", title: "First", cwd: "C:\\repo1", updatedAt: 2 },
        { id: "thread-2", title: "Second", cwd: "C:\\repo2", updatedAt: 1 },
      ]),
      resumeThread: vi.fn(async (threadId: string) => threadId),
    });

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: router,
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient,
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ messageId: "msg-threads", text: "/codex threads" }));
    await orchestrator.handleEvent(makeEvent({ messageId: "msg-resume", text: "/codex resume thread-1" }));

    expect(sendMessages).toHaveBeenNthCalledWith(1, [
      {
        kind: "text",
        to: "wxid_123",
        text: "Threads:\n- thread-1 | First | C:\\repo1\n- thread-2 | Second | C:\\repo2 (current)",
        contextToken: "context-token",
      },
    ]);
    expect(sendMessages).toHaveBeenNthCalledWith(2, [
      {
        kind: "text",
        to: "wxid_123",
        text: "Resumed thread: thread-1",
        contextToken: "context-token",
      },
    ]);
    expect(router.setCurrentConversationId).toHaveBeenCalledWith("wxid_123", "thread-1");
  });

  test("compacts long thread previews and cwd values in /codex threads", async () => {
    const sendMessages = vi.fn(async () => {});
    const router = makeRouter();
    router.getCurrentConversationId.mockReturnValue("thread-1");
    const codexClient = makeCodexClient({
      respond: vi.fn(),
      checkHealth: vi.fn(async () => ({ ok: true, detail: "rpc ok" })),
      listThreads: vi.fn(async () => [
        {
          id: "thread-1",
          title: "一二三四五六七八九十一二三四五六七八九十额外内容",
          cwd: "C:\\Users\\shuye\\Documents\\Projects\\codex\\packages\\codex-wechat",
          updatedAt: 2,
        },
      ]),
    });

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: router,
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient,
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ messageId: "msg-compact-threads", text: "/codex threads" }));

    expect(sendMessages).toHaveBeenCalledWith([
      {
        kind: "text",
        to: "wxid_123",
        text: "Threads:\n- thread-1 | 一二三四五六七八九十一二三四五六七八九十... | C:\\Users\\...\\packages\\codex-wechat (current)",
        contextToken: "context-token",
      },
    ]);
  });

  test("handles /codex stop by cancelling the active native thread turn", async () => {
    const sendMessages = vi.fn(async () => {});
    const router = makeRouter();
    router.getCurrentConversationId.mockReturnValue("thread-2");
    const codexClient = makeCodexClient({
      respond: vi.fn(),
      checkHealth: vi.fn(async () => ({ ok: true, detail: "rpc ok" })),
      stopThread: vi.fn(async () => true),
    });

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: router,
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient,
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ messageId: "msg-stop", text: "/codex stop" }));

    expect(sendMessages).toHaveBeenCalledWith([
      {
        kind: "text",
        to: "wxid_123",
        text: "Stop request sent for thread: thread-2",
        contextToken: "context-token",
      },
    ]);
    expect(codexClient.stopThread).toHaveBeenCalledWith("thread-2");
  });

  test("handles /codex help with the same unified command list", async () => {
    const sendMessages = vi.fn(async () => {});
    const codexRespond = vi.fn();

    const orchestrator = createOrchestrator({
      authorizer: { isAllowedSender: () => true },
      sessionRouter: makeRouter(),
      stateStore: {
        hasProcessed: async () => false,
        markProcessed: async () => {},
      },
      codexClient: {
        ...makeCodexClient(),
        respond: codexRespond,
      },
      weixinClient: {
        sendMessages,
        checkHealth: async () => ({ ok: true, detail: "weixin ok" }),
      },
    });

    await orchestrator.handleEvent(makeEvent({ text: "/codex help" }));

    expect(codexRespond).not.toHaveBeenCalled();
    expect(sendMessages).toHaveBeenCalledWith([
      {
        kind: "text",
        to: "wxid_123",
        text: GLOBAL_HELP_TEXT,
        contextToken: "context-token",
      },
    ]);
  });
});
