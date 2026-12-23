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

/**
 * Deletes profiles left by a crash or a forced exit. The folder is listed
 * synchronously, so a profile created after this call is never touched.
 * Returns the folders that could not be deleted.
 */
export async function removeLeftoverProfiles(tmpDir: string): Promise<string[]> {
  let names: string[];
  try {
    names = readdirSync(tmpDir).filter((name) => name.startsWith(PROFILE_PREFIX));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const dirs = names.map((name) => path.join(tmpDir, name));
  const results = await Promise.allSettled(dirs.map(removeDir));
  return dirs.filter((_, i) => results[i]!.status === "rejected");
}
