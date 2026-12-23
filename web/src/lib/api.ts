import type {
  ApiErrorBody,
  RunConfig,
  RunSnapshot,
  SessionsResponse,
  VerifyCheckResponse,
  VerifyTokenResponse,
} from "@loadpilot/shared";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("The LoadPilot server is not reachable.");
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data as ApiErrorBody | null;
    throw new ApiError(error?.error ?? `The server returned HTTP ${response.status}.`, error?.fields);
  }
  return data as T;
}

export const api = {
  startRun: (config: RunConfig) => call<RunSnapshot>("POST", "/runs", config),
  controlRun: (action: "pause" | "resume" | "stop") =>
    call<RunSnapshot>("POST", `/runs/current/${action}`),
  createToken: (host: string) => call<VerifyTokenResponse>("POST", "/verify/token", { host }),
  checkHost: (host: string) => call<VerifyCheckResponse>("POST", "/verify/check", { host }),
  listSessions: () => call<SessionsResponse>("GET", "/sessions"),
  recordSession: (name: string, url: string) =>
    call<SessionsResponse>("POST", "/sessions", { name, url }),
  finishRecording: (action: "save" | "cancel") =>
    call<SessionsResponse>("POST", `/sessions/recording/${action}`),
  deleteSession: (name: string) =>
    call<SessionsResponse>("DELETE", `/sessions/${encodeURIComponent(name)}`),
};
