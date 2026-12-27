"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { accountsHere, hasPasskey, loggedIn, type OwnAccount } from "@/lib/device";
import { addPasskey, type Code, codeInLink, logIn, makeCode, openWithCode } from "@/lib/handover";
import { DeviceCode } from "./AddPhone";
import { useTask } from "./useTask";

/** Opens an account that was made earlier, on this device or on another one. */
export function LogInForm() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [known, setKnown] = useState<OwnAccount>();
  const [code, setCode] = useState<Code | null>(null);
  const [opened, setOpened] = useState("");
  const [link, setLink] = useState("");

  /** Whoever isn't logged in here has to show first that the account is theirs. */
  const showCode = useCallback(
    (account: OwnAccount) =>
      run("Making a code…", async () => {
        const isOpen = loggedIn() === account.address || !hasPasskey(account.address);
        setLink(await makeCode(isOpen ? account.address : await logIn("That didn’t work. Please try again.")));
      }),
    [run],
  );

  useEffect(() => {
    const read = () => {
      const [account] = accountsHere();
      setKnown(account);
      if (account && location.hash === "#new") {
        history.replaceState(null, "", location.pathname);
        showCode(account);
      }
      setCode((before) => codeInLink() ?? before);
    };
    read();
    // Scanning a second code while this page is open changes only the part after the #.
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, [showCode]);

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

  if (link) {
    return (
      <div className="login">
        <h1>Log in on a new device</h1>
        <DeviceCode link={link} onEnd={() => setLink("")} />
      </div>
    );
  }

  return (
    <div className="login">
      <h1>Log in</h1>
      <button disabled={busy !== null} onClick={() => logInTo(known)}>
        {known ? `Log in as ${known.name}` : "Use your face or fingerprint"}
      </button>
      {known ? (
        <>
          <button className="plain" disabled={busy !== null} onClick={() => showCode(known)}>
            Log in on a new device
          </button>
          <button className="link" disabled={busy !== null} onClick={() => setKnown(undefined)}>
            Not {known.name}?
          </button>
        </>
      ) : (
        <>
          <p>
            On a device where you’re logged in, press <b>Log in on a new device</b>.
          </p>
          <Link href="/#try">Create your account</Link>
        </>
      )}
      {status}
    </div>
  );
}
