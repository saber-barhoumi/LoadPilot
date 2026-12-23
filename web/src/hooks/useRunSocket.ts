import type { RunSnapshot, ServerEvent } from "@loadpilot/shared";
import { useEffect, useReducer, useState } from "react";
import { EMPTY_RUN, runReducer } from "./runReducer";

const MAX_RETRY_MS = 10_000;

/**
 * Follows the current run, reconnecting with growing delays when the server
 * goes away. `connected` becomes true once the first snapshot has arrived.
 */
export function useRunSocket(): { run: RunSnapshot; connected: boolean } {
  const [run, dispatch] = useReducer(runReducer, EMPTY_RUN);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let socket: WebSocket;
    let timer: number | undefined;
    let retryMs = 500;
    let disposed = false;

    const connect = () => {
      const scheme = location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${scheme}://${location.host}/ws`);
      socket.onmessage = (message) => {
        if (disposed) return;
        const event = JSON.parse(message.data as string) as ServerEvent;
        dispatch(event);
        if (event.type === "snapshot") {
          retryMs = 500;
          setConnected(true);
        }
      };
      socket.onclose = () => {
        if (disposed) return;
        setConnected(false);
        timer = window.setTimeout(connect, retryMs);
        retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
      };
    };

    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      socket.close();
    };
  }, []);

  return { run, connected };
}
