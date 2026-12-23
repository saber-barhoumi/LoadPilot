import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { readdirSync } from "node:fs";
import path from "node:path";

const PROFILE_PREFIX = "profile-";

export async function createTempProfile(tmpDir: string): Promise<string> {
  await mkdir(tmpDir, { recursive: true });
  return mkdtemp(path.join(tmpDir, PROFILE_PREFIX));
}
