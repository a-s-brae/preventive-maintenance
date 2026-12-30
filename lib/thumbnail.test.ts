import sharp from "sharp";
import { expect, test } from "vitest";
import { thumbnail } from "./thumbnail";

test("a photo becomes a small square JPEG, the right way up", async () => {
  // Left half red, right half blue, marked "turn me a quarter clockwise": red ends up on top.
  const half = { create: { width: 400, height: 600, channels: 3 as const, background: "#ff0000" } };
  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#0000ff" } })
    .composite([{ input: half, left: 0, top: 0 }])
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const small = sharp(await thumbnail(photo));
  expect(await small.metadata()).toMatchObject({ format: "jpeg", width: 320, height: 320 });
  const { data, info } = await small.raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
  const [r, , b] = at(160, 40);
  expect(r).toBeGreaterThan(200);
  expect(b).toBeLessThan(60);
  expect(at(160, 280)[2]).toBeGreaterThan(200);
});

test("a picture cut slightly short still works", async () => {
  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#ff0000" } }).jpeg().toBuffer();
  expect((await thumbnail(photo.subarray(0, -2))).length).toBeGreaterThan(0);
});

test("something that isn't a picture is refused", async () => {
  await expect(thumbnail(new TextEncoder().encode("%PDF-1.7"))).rejects.toThrow();
});
