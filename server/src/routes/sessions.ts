import type { SessionsResponse } from "@loadpilot/shared";
import { Router } from "express";
import { z } from "zod";
import { HttpError, parseBody } from "../lib/httpError.js";
import { assertSessionName, type SessionStore } from "../lib/sessionStore.js";
import type { TokenStore } from "../lib/tokenStore.js";
import { parseTargetUrl } from "../worker/guard.js";
import type { SessionRecorder } from "../worker/recorder.js";
import { requireOwnership, type CheckOwnership } from "./verify.js";

const recordBody = z.object({ name: z.string(), url: z.string() });

export function sessionRoutes(
  store: SessionStore,
  recorder: SessionRecorder,
  tokens: TokenStore,
  check?: CheckOwnership,
): Router {
  const router = Router();
  const list = async (): Promise<SessionsResponse> => ({
    sessions: await store.list(),
    recording: recorder.current,
  });

  router.get("/", async (_req, res) => {
    res.json(await list());
  });

  router.post("/", async (req, res) => {
    const { name, url } = parseBody(recordBody, req.body);
    assertSessionName(name);
    const target = parseTargetUrl(url);
    if (await store.exists(name)) {
      throw new HttpError(409, `A session named ${name} already exists. Delete it first.`);
    }
    await requireOwnership(target.hostname, tokens, check);
    await recorder.start(name, target);
    res.status(201).json(await list());
  });

  router.post("/recording/save", async (_req, res) => {
    await recorder.save((name, host, state) => store.save(name, host, state));
    res.json(await list());
  });

  router.post("/recording/cancel", async (_req, res) => {
    await recorder.cancel();
    res.json(await list());
  });

  router.delete("/:name", async (req, res) => {
    await store.delete(req.params.name);
    res.json(await list());
  });

  return router;
}
