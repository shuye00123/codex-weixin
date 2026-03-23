import { describe, expect, test } from "vitest";

import { createSessionRouter } from "./session-router.ts";

describe("createSessionRouter", () => {
  test("returns a stable conversation id for the same sender", () => {
    const router = createSessionRouter();

    const first = router.resolveConversationId("wxid_123");
    const second = router.resolveConversationId("wxid_123");

    expect(first).toBe("wechat:wxid_123");
    expect(second).toBe(first);
  });

  test("reset creates a fresh conversation id for the sender", () => {
    const router = createSessionRouter();

    const before = router.resolveConversationId("wxid_123");
    const after = router.resetConversationId("wxid_123");

    expect(after).not.toBe(before);
    expect(after).toMatch(/^wechat:wxid_123:/);
    expect(router.resolveConversationId("wxid_123")).toBe(after);
  });

  test("can create and switch between known conversation ids", () => {
    const router = createSessionRouter();

    const first = router.resolveConversationId("wxid_123");
    const second = router.createConversationId("wxid_123");

    expect(router.listConversationIds("wxid_123")).toEqual([first, second]);
    expect(router.switchConversationId("wxid_123", first)).toBe(first);
    expect(router.getCurrentConversationId("wxid_123")).toBe(first);
    expect(router.switchConversationId("wxid_123", "missing")).toBeNull();
  });

  test("can set current conversation id to a native thread id", () => {
    const router = createSessionRouter();

    const native = router.setCurrentConversationId("wxid_123", "thread-native-1");

    expect(native).toBe("thread-native-1");
    expect(router.getCurrentConversationId("wxid_123")).toBe("thread-native-1");
    expect(router.listConversationIds("wxid_123")).toContain("thread-native-1");
  });
});
