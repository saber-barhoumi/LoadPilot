import type { ApiErrorBody } from "@loadpilot/shared";
import type { ErrorRequestHandler } from "express";
import { z } from "zod";
import { GuardError } from "../worker/guard.js";
import { RunConflictError } from "../worker/runner.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

/** Parses a request body, or throws a 400 with one message per invalid field. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    fields[issue.path.join(".") || "body"] ??= issue.message;
  }
  throw new HttpError(400, "Some values are not valid.", fields);
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  if (error instanceof GuardError) return new HttpError(400, error.message);
  if (error instanceof RunConflictError) return new HttpError(409, error.message);
  // body-parser errors, such as malformed JSON
  if (error instanceof Error && "status" in error && typeof error.status === "number") {
    if (error.status >= 400 && error.status < 500) return new HttpError(error.status, error.message);
  }
  console.error(error);
  return new HttpError(500, "Something went wrong. See the server console for details.");
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const { status, message, fields } = toHttpError(error);
  res.status(status).json({ error: message, fields } satisfies ApiErrorBody);
};
