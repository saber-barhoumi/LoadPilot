import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { SESSION_NAME_PATTERN, type SavedSession } from "@loadpilot/shared";
import type { StorageState } from "../worker/browser.js";
import { HttpError } from "./httpError.js";

interface SessionFile {
  host: string;
  createdAt: string;
  storageState: StorageState;
}

/** Names Windows reserves for devices, with any extension. */
const RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function assertSessionName(name: string): void {
  if (!SESSION_NAME_PATTERN.test(name) || RESERVED_NAME.test(name)) {
    throw new HttpError(400, "Use 1 to 40 letters, digits, - or _ for the session name.");
  }
}

/** Saves each session as `<name>.json`. The files hold cookies, so they grant account access. */
export class SessionStore {
  constructor(private readonly dir: string) {}

  #file(name: string): string {
    assertSessionName(name);
    return path.join(this.dir, `${name}.json`);
  }

  async list(): Promise<SavedSession[]> {
    const files = await readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const sessions: SavedSession[] = [];
    for (const file of files.sort()) {
      const name = path.basename(file, ".json");
      if (!file.endsWith(".json") || !SESSION_NAME_PATTERN.test(name)) continue;
      const session = await this.read(name).catch(() => null); // unreadable files are not offered
      if (session) sessions.push({ name, host: session.host, createdAt: session.createdAt });
    }
    return sessions;
  }

  async read(name: string): Promise<SessionFile> {
    try {
      return JSON.parse(await readFile(this.#file(name), "utf8")) as SessionFile;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new HttpError(404, `There is no saved session named ${name}.`);
      }
      throw error;
    }
  }

  async exists(name: string): Promise<boolean> {
    return (await this.list()).some((s) => s.name.toLowerCase() === name.toLowerCase());
  }

  /** Never overwrites an existing session. */
  async save(name: string, host: string, storageState: StorageState): Promise<void> {
    const content: SessionFile = { host, createdAt: new Date().toISOString(), storageState };
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.#file(name), JSON.stringify(content, null, 2), { flag: "wx", mode: 0o600 });
  }

  async delete(name: string): Promise<void> {
    try {
      await rm(this.#file(name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new HttpError(404, `There is no saved session named ${name}.`);
      }
      throw error;
    }
  }
}
