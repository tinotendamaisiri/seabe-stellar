"use client";

import { useEffect, useState } from "react";
import { makeCode } from "@/lib/handover";
import { QrCode } from "./QrCode";
import { useTask } from "./useTask";

/** As long as the server holds what the code opens. */
const SHOWN_MS = 5 * 60_000;

/** A code that opens an account on another device, until it runs out. */
export function DeviceCode({ link, onEnd }: { link: string; onEnd: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onEnd, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [link, onEnd]);
  return (
    <div className="device-code">
      <h4>Scan this with your phone’s camera</h4>
      <QrCode text={link} label="Code that opens this account on another phone" />
      <p>It works once, for five minutes. It opens your account, so show it to nobody else.</p>
      {!link.startsWith(location.origin) && (
        <a className="button" href={link}>
          Or open it on the main site, on this device
        </a>
      )}
    </div>
  );
}

/** Opens the account on another device of the same person. */
export function AddPhone({ address }: { address: string }) {
  const [link, setLink] = useState("");
  const { busy, error, run } = useTask();

  if (link) return <DeviceCode link={link} onEnd={() => setLink("")} />;
  return (
    <div>
      <button type="button" disabled={busy !== null} onClick={() => run("Making a code…", async () => setLink(await makeCode(address)))}>
        Log in on a new device
      </button>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
