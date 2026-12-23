import type { VerifyTokenResponse } from "@loadpilot/shared";
import { useState } from "react";
import { api } from "../lib/api";

/** Ownership steps for one host. Give it `key={host}` so that a new host starts over. */
export function VerifyPanel({ host }: { host: string }) {
  const [token, setToken] = useState<VerifyTokenResponse | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const attempt = async (action: () => Promise<void>) => {
    setBusy(true);
    setResult(null);
    try {
      await action();
    } catch (error) {
      setResult({ ok: false, message: (error as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const getToken = () => attempt(async () => setToken(await api.createToken(host)));
  const check = () =>
    attempt(async () => {
      const { verified, message } = await api.checkHost(host);
      setResult({ ok: verified, message });
    });

  return (
    <div className="rounded-md border border-accent-200 bg-accent-50 p-4 text-sm">
      <p className="font-medium">Verify that you own {host}</p>
      {token ? (
        <>
          <p className="mt-2">
            Publish a file at <code className="break-all">{token.url}</code> that contains exactly this
            token, with no line break after it:
          </p>
          <code className="mt-2 block select-all break-all rounded bg-white p-2">{token.token}</code>
        </>
      ) : (
        <p className="mt-1 text-slate-600">
          Only sites you own can be tested. LoadPilot checks a token file on the site before every run.
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" className="button" disabled={busy} onClick={getToken}>
          Get token
        </button>
        <button type="button" className="button" disabled={busy} onClick={check}>
          Check now
        </button>
      </div>
      {result && (
        <p role="status" className={`mt-3 break-words ${result.ok ? "text-green-700" : "text-red-700"}`}>
          {result.message}
        </p>
      )}
    </div>
  );
}
