import {
  chromium,
  type BrowserContext,
  type CDPSession,
  type Page,
  type Request,
} from "playwright";
import { createTempProfile, removeDir } from "../lib/cleanup.js";
import { isAllowedRequest } from "./guard.js";

export interface VisitResult {
  /** Status of the main document, also when loading failed after it arrived. */
  httpStatus: number | null;
  durationMs: number;
  error: { kind: "timeout" | "network"; message: string } | null;
  /** Requests to other hosts that were blocked during this visit. */
  blockedRequests: number;
}

export interface BrowserSession {
  visit(url: string, timeoutMs: number): Promise<VisitResult>;
  /** Prepares a clean page for the next iteration. */
  reset(): Promise<void>;
  /** Closes the browser and deletes temporary files. Safe to call more than once. */
  close(): Promise<void>;
}

/**
 * One page in a context that can only reach `hostname`.
 *
 * Playwright routing sees each request once, before any redirect, so on its
 * own it would let a redirect reach another host. A DevTools Fetch listener on
 * the page checks every redirect hop as well.
 */
export class GuardedPage {
  #page!: Page;
  #openingPage = false;
  #blockedRequests = 0;
  #blockedNavigation: string | null = null;
  #documentStatus: number | null = null;
  readonly #origins = new Set<string>();

  private constructor(
    readonly context: BrowserContext,
    readonly hostname: string,
  ) {}

  static async create(context: BrowserContext, hostname: string): Promise<GuardedPage> {
    const guarded = new GuardedPage(context, hostname);
    await context.route("**/*", async (route) => {
      const request = route.request();
      if (guarded.#allow(request.url(), guarded.#ownPage(request), guarded.#isDocument(request))) {
        await route.continue().catch(() => {});
      } else {
        await route.abort("blockedbyclient").catch(() => {});
      }
    });
    await context.routeWebSocket(
      (url) => !isAllowedRequest(url.href, hostname),
      (socket) => {
        guarded.#blockedRequests++;
        void socket.close();
      },
    );
    // Only one page is tested, so popups are closed.
    context.on("page", (page) => {
      if (!guarded.#openingPage) void page.close().catch(() => {});
    });
    await guarded.openFreshPage();
    return guarded;
  }

  get page(): Page {
    return this.#page;
  }

  /** Origins loaded so far; their storage belongs to this session. */
  get origins(): ReadonlySet<string> {
    return this.#origins;
  }

  /** Replaces the current page, which also discards its sessionStorage. */
  async openFreshPage(): Promise<void> {
    const previous = this.context.pages();
    this.#openingPage = true;
    let page: Page;
    try {
      page = await this.context.newPage();
    } finally {
      this.#openingPage = false;
    }
    page.on("response", (response) => {
      if (this.#isDocument(response.request())) this.#documentStatus = response.status();
    });
    await this.#blockRedirects(page);
    this.#page = page;
    await Promise.all(previous.map((old) => old.close()));
  }

  /** Loads `url` and reports what happened. Throws only if the browser is gone. */
  async visit(url: string, timeoutMs: number): Promise<VisitResult> {
    this.#blockedRequests = 0;
    this.#blockedNavigation = null;
    this.#documentStatus = null;
    const page = this.#page;
    let crashed = false;
    const onCrash = () => (crashed = true);
    page.on("crash", onCrash);

    const start = performance.now();
    let error: VisitResult["error"] = null;
    try {
      await page.goto(url, { waitUntil: "load", timeout: timeoutMs });
    } catch (cause) {
      if (crashed) throw new Error("The browser page crashed.");
      if (page.isClosed()) throw new Error("The browser was closed.");
      error = this.#describeError(cause, timeoutMs);
    } finally {
      page.off("crash", onCrash);
    }
    return {
      httpStatus: this.#documentStatus,
      durationMs: Math.round(performance.now() - start),
      error,
      blockedRequests: this.#blockedRequests,
    };
  }

  #describeError(cause: unknown, timeoutMs: number): VisitResult["error"] {
    if (this.#blockedNavigation) {
      return { kind: "network", message: `Blocked navigation to ${this.#blockedNavigation}` };
    }
    if (cause instanceof Error && cause.name === "TimeoutError") {
      return { kind: "timeout", message: `No load event within ${timeoutMs / 1000} s` };
    }
    const text = cause instanceof Error ? cause.message : String(cause);
    return { kind: "network", message: /net::\w+/.exec(text)?.[0] ?? text.split("\n")[0]! };
  }

  /** Decides on one request and records the ones that are blocked. */
  #allow(url: string, ownPage: boolean, isDocument: boolean): boolean {
    if (ownPage && isAllowedRequest(url, this.hostname)) {
      if (/^https?:/.test(url)) this.#origins.add(new URL(url).origin);
      return true;
    }
    this.#blockedRequests++;
    if (isDocument) this.#blockedNavigation = URL.canParse(url) ? new URL(url).host : url;
    return false;
  }

  async #blockRedirects(page: Page): Promise<void> {
    const cdp: CDPSession = await this.context.newCDPSession(page);
    const { frameTree } = await cdp.send("Page.getFrameTree");
    cdp.on("Fetch.requestPaused", ({ requestId, request, resourceType, frameId }) => {
      const isDocument = resourceType === "Document" && frameId === frameTree.frame.id;
      const reply = this.#allow(request.url, true, isDocument)
        ? cdp.send("Fetch.continueRequest", { requestId })
        : cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      reply.catch(() => {}); // the page may have closed or cancelled the request
    });
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  }

  #ownPage(request: Request): boolean {
    try {
      return request.frame().page() === this.#page;
    } catch {
      return false; // a popup whose page does not exist yet
    }
  }

  #isDocument(request: Request): boolean {
    try {
      return request.isNavigationRequest() && request.frame() === this.#page.mainFrame();
    } catch {
      return false;
    }
  }
}

/** Service workers are blocked because their requests bypass the host guard. */
export const CONTEXT_OPTIONS = { serviceWorkers: "block", acceptDownloads: false } as const;

function once(action: () => Promise<void>): () => Promise<void> {
  let result: Promise<void> | undefined;
  return () => (result ??= action());
}

/** A guest browser: a temporary profile, emptied between iterations and deleted at the end. */
export async function openGuestBrowser(
  hostname: string,
  headless: boolean,
  tmpDir: string,
): Promise<BrowserSession> {
  const profile = await createTempProfile(tmpDir);
  let context: BrowserContext | undefined;
  const close = once(async () => {
    try {
      await context?.close();
    } finally {
      await removeDir(profile);
    }
  });

  try {
    context = await chromium.launchPersistentContext(profile, { ...CONTEXT_OPTIONS, headless });
    const guarded = await GuardedPage.create(context, hostname);
    return {
      visit: (url, timeoutMs) => guarded.visit(url, timeoutMs),
      reset: async () => {
        await guarded.openFreshPage();
        await guarded.context.clearCookies();
        const cdp = await guarded.context.newCDPSession(guarded.page);
        for (const origin of guarded.origins) {
          await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
        }
        await cdp.detach();
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

/** A browser signed in with a recorded session. Its storage is kept between iterations. */
export async function openSavedBrowser(
  hostname: string,
  headless: boolean,
  storageState: StorageState,
): Promise<BrowserSession> {
  const browser = await chromium.launch({ headless });
  const close = once(() => browser.close());
  try {
    const context = await browser.newContext({ ...CONTEXT_OPTIONS, storageState });
    const guarded = await GuardedPage.create(context, hostname);
    return {
      visit: (url, timeoutMs) => guarded.visit(url, timeoutMs),
      reset: () => guarded.openFreshPage(),
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
