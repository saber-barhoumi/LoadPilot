import { DEFAULT_RUN_CONFIG } from "@loadpilot/shared";
import { expect, it } from "vitest";
import { parseDraft, toDraft } from "../src/lib/configDraft";

const draft = toDraft(DEFAULT_RUN_CONFIG);

it("turns the default configuration into a draft and back", () => {
  const { config, errors } = parseDraft(draft);
  expect(errors).toEqual({});
  expect(config).toEqual({ ...DEFAULT_RUN_CONFIG, sessionName: undefined });
});

it.each([
  ["targetUrl", "localhost:3000"],
  ["iterations", ""],
  ["iterations", "1.5"],
  ["intervalSec", "1"],
  ["jitterSec", "abc"],
])("reports %s = %j", (field, value) => {
  expect(Object.keys(parseDraft({ ...draft, [field]: value }).errors)).toEqual([field]);
});

it("needs a session name only in saved mode", () => {
  expect(parseDraft({ ...draft, sessionMode: "saved" }).errors).toHaveProperty("sessionName");
});
