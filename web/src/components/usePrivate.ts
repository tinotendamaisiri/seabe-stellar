import { useCallback, useEffect, useState } from "react";
import { call } from "@/lib/device";
import type { PrivateView } from "@/lib/types";
import { useTask } from "./useTask";

/** What only the worker may see, and one task at a time to change it. `version` loads it anew. */
export function usePrivate(address: string, version = "") {
  const [view, setView] = useState<PrivateView>();
  const task = useTask();
  const { run } = task;
  const load = useCallback(
    async () => setView(await call<PrivateView>(`workers/${address}`, "GET", undefined, address)),
    [address],
  );
  useEffect(() => {
    run("Opening…", load);
  }, [run, load, version]);
  return { view, load, ...task };
}
