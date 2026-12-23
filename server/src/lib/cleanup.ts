import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { readdirSync } from "node:fs";
import path from "node:path";

const PROFILE_PREFIX = "profile-";

export async function createTempProfile(tmpDir: string): Promise<string> {
  await mkdir(tmpDir, { recursive: true });
  return mkdtemp(path.join(tmpDir, PROFILE_PREFIX));
}

/**
 * Chromium can hold file locks on Windows for a moment after it exits.
 * Node retries EBUSY, EPERM and ENOTEMPTY itself, waiting longer each time.
 */
export async function removeDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
