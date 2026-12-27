import { useCallback, useState } from "react";

/** Runs one thing at a time, and keeps what went wrong for the person to read. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const run = useCallback(async (label: string, task: () => Promise<unknown>) => {
    setBusy(label);
    setError("");
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }, []);
  return { busy, error, run };
}
