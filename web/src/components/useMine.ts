import { useSyncExternalStore } from "react";
import { loggedIn, onLogIn } from "@/lib/device";

/** The address of whoever is logged in on this device, or nothing. */
export const useMine = (): string => useSyncExternalStore(onLogIn, loggedIn, () => "");
