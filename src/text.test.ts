import { describe, expect, test } from "vitest";

import { chunkWechatText, markdownToWechatText } from "./text.ts";

describe("markdownToWechatText", () => {
  test("strips markdown syntax while preserving readable content", () => {
    const input = [
      "# Title",
      "",
      "See [docs](https://example.com).",
      "",
      "![chart](https://example.com/chart.png)",
      "",
      "```ts",
      "const answer = 42;",
      "```",
    ].join("\n");

    expect(markdownToWechatText(input)).toBe([
      "Title",
      "",
      "See docs.",
      "",
      "const answer = 42;",
    ].join("\n"));
  });
});

describe("chunkWechatText", () => {
  test("splits long replies without exceeding the wechat limit", () => {
    const text = `${"a".repeat(3790)}\n${"b".repeat(40)}`;

    expect(chunkWechatText(text, 3800)).toEqual([
      "a".repeat(3790),
      "b".repeat(40),
    ]);
  });
});
