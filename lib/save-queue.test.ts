import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RETRY_MS, SaveQueue, type SaveState } from "@/lib/save-queue";

type V = { raw: string };
let online = true;
let server: Map<number, string>;
let states: SaveState[];
let refuse: Record<number, string>;
let q: SaveQueue<V>;
const send = vi.fn(async (i: number, v: V) => {
  await Promise.resolve();
  if (!online) throw new TypeError("Failed to fetch");
  if (refuse[i]) return { error: refuse[i] };
  server.set(i, v.raw);
  return {};
});
const last = () => states.at(-1)!;
const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

const real = send.getMockImplementation()!;
beforeEach(() => {
  vi.useFakeTimers();
  online = true;
  server = new Map();
  states = [];
  refuse = {};
  send.mockReset().mockImplementation(real);
  q = new SaveQueue<V>(send, (s) => states.push(s));
});
afterEach(() => vi.useRealTimers());

it("saves an answer", async () => {
  q.change(0, { raw: "PASS" });
  expect(last().kind).toBe("saving");
  await settle();
  expect(last().kind).toBe("saved");
  expect(server.get(0)).toBe("PASS");
  expect(q.unsaved).toBe(false);
});

it("doesn't say saved while an earlier answer isn't, and sends it with the next one", async () => {
  online = false;
  q.change(1, { raw: "FAIL" });
  await settle();
  expect(last()).toEqual({ kind: "error", lost: [1], refused: [] });
  expect(q.unsaved).toBe(true);
  online = true;
  q.change(2, { raw: "PASS" });
  await settle();
  expect(last().kind).toBe("saved");
  expect([...server]).toEqual([[1, "FAIL"], [2, "PASS"]]);
});

it("one answer that keeps failing doesn't block the others or show as saved", async () => {
  send.mockImplementation(async (i, v) => {
    if (i === 0) throw new Error("500");
    server.set(i, v.raw);
    return {};
  });
  q.change(0, { raw: "FAIL" });
  q.change(1, { raw: "PASS" });
  await settle();
  expect(server.get(1)).toBe("PASS");
  expect(last()).toEqual({ kind: "error", lost: [0], refused: [] });
});

it("tries again by itself", async () => {
  online = false;
  q.change(0, { raw: "FAIL" });
  await settle();
  online = true;
  await vi.advanceTimersByTimeAsync(RETRY_MS);
  expect(server.get(0)).toBe("FAIL");
  expect(last().kind).toBe("saved");
});

it("the newest answer wins when it changes while saving", async () => {
  q.change(0, { raw: "PASS" });
  q.change(0, { raw: "FAIL" });
  await settle();
  expect(server.get(0)).toBe("FAIL");
  expect(send).toHaveBeenCalledTimes(2);
  expect(last().kind).toBe("saved");
});

it("waits while someone's typing, and isn't saved until sent", async () => {
  q.change(0, { raw: "1" }, 700);
  q.change(0, { raw: "12" }, 700);
  await vi.advanceTimersByTimeAsync(600);
  expect(send).not.toHaveBeenCalled();
  expect(last().kind).toBe("saving");
  await vi.advanceTimersByTimeAsync(100);
  expect(send).toHaveBeenCalledTimes(1);
  expect(server.get(0)).toBe("12");
});

it("keeps showing an answer the server refused until it's changed", async () => {
  refuse = { 0: "Enter a number" };
  q.change(0, { raw: "x" });
  await settle();
  q.change(1, { raw: "PASS" });
  await settle();
  expect(last()).toEqual({ kind: "error", lost: [], refused: [[0, "Enter a number"]] });
  refuse = {};
  q.change(0, { raw: "100" });
  await settle();
  expect(last().kind).toBe("saved");
});

it("on leaving, sends what's waiting once and doesn't retry", async () => {
  q.change(0, { raw: "90" }, 700);
  q.stop();
  await settle();
  expect(server.get(0)).toBe("90");
  online = false;
  q.start();
  q.change(1, { raw: "FAIL" });
  await settle();
  q.stop();
  await settle();
  const calls = send.mock.calls.length;
  await vi.advanceTimersByTimeAsync(RETRY_MS * 3);
  expect(send).toHaveBeenCalledTimes(calls);
});
