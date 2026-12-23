import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { generateToken } from "../worker/guard.js";

/** Keeps one ownership token per host in a JSON file. */
export class TokenStore {
  #tokens: Promise<Map<string, string>> | undefined;
  #lastWrite: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  async get(hostname: string): Promise<string | undefined> {
    return (await this.#load()).get(hostname);
  }

  /** Returns the existing token, so a file the user already published stays valid. */
  async getOrCreate(hostname: string): Promise<string> {
    const tokens = await this.#load();
    let token = tokens.get(hostname);
    if (!token) {
      token = generateToken();
      tokens.set(hostname, token);
      this.#lastWrite = this.#lastWrite.catch(() => {}).then(() => this.#save(tokens));
    }
    await this.#lastWrite;
    return token;
  }

  #load(): Promise<Map<string, string>> {
    return (this.#tokens ??= readFile(this.file, "utf8").then(
      (text) => new Map(Object.entries(JSON.parse(text) as Record<string, string>)),
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return new Map();
        this.#tokens = undefined;
        throw error;
      },
    ));
  }

  async #save(tokens: Map<string, string>): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    await writeFile(temporary, JSON.stringify(Object.fromEntries(tokens), null, 2));
    await rename(temporary, this.file);
  }
}
