import { redirect } from "next/navigation";
import { expect, it, vi } from "vitest";
import { keepOnFailure } from "@/lib/keep-on-failure";

vi.spyOn(console, "error").mockImplementation(() => {});

it("passes results through", async () => {
  expect(await keepOnFailure(async (n: number) => ({ n }))(3)).toEqual({ n: 3 });
});

it("turns a lost connection into an error to show", async () => {
  const lost = keepOnFailure(async () => { throw new TypeError("Failed to fetch"); });
  expect(await lost()).toEqual({ error: expect.stringContaining("check your connection") });
});

it("says something else when the server failed", async () => {
  const broke = keepOnFailure(async () => { throw Object.assign(new Error("x"), { digest: "123" }); });
  expect(await broke()).toEqual({ error: expect.stringContaining("tell an admin") });
});

it("lets redirects through", async () => {
  await expect(keepOnFailure(async () => redirect("/x"))()).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
});
