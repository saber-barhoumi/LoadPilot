import { chromium, type Browser } from "playwright";
import { CONTEXT_OPTIONS, GuardedPage, type StorageState } from "./browser.js";
import { RunConflictError } from "./runner.js";

interface Recording {
  name: string;
  host: string;
  browser?: Browser;
  guarded?: GuardedPage;
}

/**
 * Opens a visible browser in which the user signs in by hand. Only the
 * resulting cookies and storage are read, never what the user types.
 */
export class SessionRecorder {
  #recording: Recording | null = null;

  constructor(private readonly headless = false) {}

  get current(): { name: string; host: string } | null {
    return this.#recording && { name: this.#recording.name, host: this.#recording.host };
  }

  async start(name: string, url: URL): Promise<void> {
    if (this.#recording) throw new RunConflictError("A session is already being recorded.");
    const recording: Recording = { name, host: url.hostname };
    this.#recording = recording;
    try {
      const browser = await chromium.launch({ headless: this.headless });
      recording.browser = browser;
      // Covers a crash as well as the user closing the window, which ends the recording.
      browser.on("disconnected", () => this.#clear(recording));
      const context = await browser.newContext(CONTEXT_OPTIONS);
      recording.guarded = await GuardedPage.create(context, url.hostname);
      recording.guarded.page.on("close", () => void browser.close());
    } catch (error) {
      await recording.browser?.close();
      this.#clear(recording);
      throw error;
    }
    // The user can still sign in after a slow or failed first load, so errors are not fatal.
    await recording.guarded.page.goto(url.href, { waitUntil: "commit" }).catch(() => {});
  }

  /** Reads the session, lets `store` keep it, and closes the browser. */
  async save(
    store: (name: string, host: string, state: StorageState) => Promise<void>,
  ): Promise<void> {
    const recording = this.#recording;
    if (!recording?.guarded) throw new RunConflictError("No session is being recorded.");
    const state = await recording.guarded.context.storageState({ indexedDB: true });
    await store(recording.name, recording.host, state);
    await this.cancel();
  }

  async cancel(): Promise<void> {
    const recording = this.#recording;
    await recording?.browser?.close();
    if (recording) this.#clear(recording);
  }

  #clear(recording: Recording): void {
    if (this.#recording === recording) this.#recording = null;
  }
}
