"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { accountsHere, hasPasskey, type OwnAccount } from "@/lib/device";
import { addPasskey, type Code, codeInLink, logIn, openWithCode } from "@/lib/handover";
import { useTask } from "./useTask";

/** Opens an account that was made earlier, on this device or on another one. */
export function LogInForm() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [known, setKnown] = useState<OwnAccount>();
  const [code, setCode] = useState<Code | null>(null);
  const [opened, setOpened] = useState("");
  useEffect(() => {
    const read = () => {
      setKnown(accountsHere()[0]);
      setCode((before) => codeInLink() ?? before);
    };
    read();
    // Scanning a second code while this page is open changes only the part after the #.
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);

  const enter = (address: string) => router.push(`/w/${address}`);
  const status = (
    <>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );

  if (opened) {
    return (
      <div className="login">
        <h1>Your account is open</h1>
        <p>Save it on this phone, so you can always log in here with your face or fingerprint.</p>
        <button
          disabled={busy !== null}
          onClick={() =>
            run("Saving…", async () => {
              await addPasskey(opened, "My Seabe account");
              enter(opened);
            })
          }
        >
          Save it on this phone
        </button>
        <button className="plain" disabled={busy !== null} onClick={() => enter(opened)}>
          Not now
        </button>
        {status}
      </div>
    );
  }

  if (code) {
    return (
      <div className="login">
        <h1>Open your account on this phone</h1>
        <button
          disabled={busy !== null}
          onClick={() => run("Opening your account…", async () => setOpened(await openWithCode(code)))}
        >
          Open my account
        </button>
        {status}
      </div>
    );
  }

  // One button: the account that was open here last, or whichever the passkey opens.
  const logInTo = (account?: OwnAccount) =>
    run("Opening your account…", async () => {
      if (account && !hasPasskey(account.address)) return enter(account.address);
      enter(await logIn(account ? "That didn’t work. Please try again." : "No Seabe account found on this device."));
    });

  return (
    <div className="login">
      <h1>Log in</h1>
      <button disabled={busy !== null} onClick={() => logInTo(known)}>
        {known ? `Log in as ${known.name}` : "Use your face or fingerprint"}
      </button>
      {known ? (
        <button className="link" disabled={busy !== null} onClick={() => setKnown(undefined)}>
          Not {known.name}?
        </button>
      ) : (
        <Link href="/#try">Create your account</Link>
      )}
      {status}
    </div>
  );
}
