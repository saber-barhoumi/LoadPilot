import { RUN_LIMITS, type RunConfig } from "@loadpilot/shared";

export type NumberField = keyof typeof RUN_LIMITS;

/** Number fields hold the typed text, so a half-typed value is kept as it is. */
export type ConfigDraft = Omit<RunConfig, NumberField | "sessionName"> &
  Record<NumberField, string> & { sessionName: string };

export type FieldErrors = Partial<Record<string, string>>;

export const NUMBER_FIELDS = Object.keys(RUN_LIMITS) as NumberField[];
const WHOLE_NUMBERS = new Set<NumberField>(["iterations", "slowThresholdMs", "maxConsecutiveFailures"]);

export function toDraft(config: RunConfig): ConfigDraft {
  const numbers = Object.fromEntries(NUMBER_FIELDS.map((field) => [field, String(config[field])]));
  return {
    ...config,
    ...(numbers as Record<NumberField, string>),
    sessionName: config.sessionName ?? "",
  };
}

export function parseUrl(text: string): URL | null {
  const url = URL.parse(text.trim());
  return url && /^https?:$/.test(url.protocol) ? url : null;
}

export function isLoopback(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/** Quick feedback only; the server applies the same limits and has the last word. */
export function parseDraft(draft: ConfigDraft): { config: RunConfig; errors: FieldErrors } {
  const errors: FieldErrors = {};
  if (!parseUrl(draft.targetUrl)) {
    errors.targetUrl = "Enter a full http or https URL, such as http://localhost:3000.";
  }
  const numbers = {} as Record<NumberField, number>;
  for (const field of NUMBER_FIELDS) {
    const { min, max } = RUN_LIMITS[field];
    const whole = WHOLE_NUMBERS.has(field);
    const value = draft[field].trim() === "" ? NaN : Number(draft[field]);
    numbers[field] = value;
    if (!(value >= min && value <= max) || (whole && !Number.isInteger(value))) {
      errors[field] = `Enter ${whole ? "a whole number" : "a number"} from ${min} to ${max}.`;
    }
  }
  const saved = draft.sessionMode === "saved";
  if (saved && !draft.sessionName) errors.sessionName = "Choose a saved session.";
  return {
    config: {
      ...draft,
      ...numbers,
      targetUrl: draft.targetUrl.trim(),
      sessionName: saved ? draft.sessionName : undefined,
    },
    errors,
  };
}
