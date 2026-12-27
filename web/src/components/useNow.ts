import { useEffect, useState } from "react";

/** The time, once every so many milliseconds. Null until the page runs in a browser. */
export function useNow(every: number): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
