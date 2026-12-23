import { existsSync } from "node:fs";
import { mkdtemp, open, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createTempProfile, removeDir, removeLeftoverProfiles } from "../src/lib/cleanup.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "loadpilot-test-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

it("creates a separate profile each time, creating the parent folder if needed", async () => {
  const tmp = path.join(root, "data", "tmp");
  const [a, b] = [await createTempProfile(tmp), await createTempProfile(tmp)];
  expect(a).not.toBe(b);
  expect(await readdir(tmp)).toHaveLength(2);
});

it("deletes a profile whose file is still open for a moment", async () => {
  const profile = await createTempProfile(root);
  const file = await open(path.join(profile, "lock"), "w");
  setTimeout(() => void file.close(), 300);
  await removeDir(profile);
  expect(existsSync(profile)).toBe(false);
});

it("treats an already deleted profile as done", async () => {
  await expect(removeDir(path.join(root, "missing"))).resolves.toBeUndefined();
});

it("removes leftover profiles and nothing else", async () => {
  const profile = await createTempProfile(root);
  await writeFile(path.join(profile, "file"), "x");
  await writeFile(path.join(root, "keep.txt"), "x");
  expect(await removeLeftoverProfiles(root)).toEqual([]);
  expect(await readdir(root)).toEqual(["keep.txt"]);
});

it("accepts a missing folder", async () => {
  expect(await removeLeftoverProfiles(path.join(root, "missing"))).toEqual([]);
});
