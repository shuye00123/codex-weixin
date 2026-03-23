import { afterEach, describe, expect, test, vi } from "vitest";

import { CodexRpcClient } from "./codex-rpc-client.ts";

const spawnMock = vi.fn();

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
}));

function createFakeChild() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const stdoutListeners = new Map<string, Array<(chunk: Buffer) => void>>();
  const stderrListeners = new Map<string, Array<(chunk: Buffer) => void>>();
  const writes: string[] = [];
  const kill = vi.fn(() => true);

  return {
    child: {
      stdin: {
        writable: true,
        write: (value: string) => {
          writes.push(value);
        },
      },
      stdout: {
        on: (event: string, listener: (chunk: Buffer) => void) => {
          stdoutListeners.set(event, [...(stdoutListeners.get(event) || []), listener]);
        },
      },
      stderr: {
        on: (event: string, listener: (chunk: Buffer) => void) => {
          stderrListeners.set(event, [...(stderrListeners.get(event) || []), listener]);
        },
      },
      on: (event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, [...(listeners.get(event) || []), listener]);
      },
      once: (event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, [...(listeners.get(event) || []), listener]);
      },
      kill,
    },
    emitStdout(line: string) {
      for (const listener of stdoutListeners.get("data") || []) {
        listener(Buffer.from(`${line}\n`, "utf8"));
      }
    },
    getWrites() {
      return writes;
    },
    getKillMock() {
      return kill;
    },
  };
}

afterEach(() => {
  spawnMock.mockReset();
});

describe("CodexRpcClient", () => {
  test("spawns codex app-server and initializes over json-rpc", async () => {
    const fake = createFakeChild();
    spawnMock.mockReturnValue(fake.child);

    const client = new CodexRpcClient({ spawnCommand: "codex" });
    const connectPromise = client.connect();

    await connectPromise;
    const initializePromise = client.initialize();

    const writes = fake.getWrites();
    expect(writes[0]).toContain("\"method\":\"initialize\"");

    const initializeId = JSON.parse(writes[0]) as { id: string };
    fake.emitStdout(JSON.stringify({ id: initializeId.id, result: { ok: true } }));

    await initializePromise;

    expect(fake.getWrites()[1]).toContain("\"method\":\"initialized\"");
  });

  test("closes spawned child process when requested", async () => {
    const fake = createFakeChild();
    spawnMock.mockReturnValue(fake.child);

    const client = new CodexRpcClient({ spawnCommand: "codex" });
    await client.connect();
    await client.close();

    expect(fake.getKillMock()).toHaveBeenCalledWith();
  });

  test("sends turn/cancel over json-rpc", async () => {
    const fake = createFakeChild();
    spawnMock.mockReturnValue(fake.child);

    const client = new CodexRpcClient({ spawnCommand: "codex" });
    await client.connect();
    const cancelPromise = client.cancelTurn({ threadId: "thread-1", turnId: "turn-1" });

    const writes = fake.getWrites();
    expect(writes[0]).toContain("\"method\":\"turn/cancel\"");
    expect(writes[0]).toContain("\"threadId\":\"thread-1\"");
    expect(writes[0]).toContain("\"turnId\":\"turn-1\"");

    const cancelId = JSON.parse(writes[0]) as { id: string };
    fake.emitStdout(JSON.stringify({ id: cancelId.id, result: { ok: true } }));

    await cancelPromise;
  });
});
