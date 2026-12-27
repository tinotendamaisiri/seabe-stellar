"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { accountsHere, type OwnAccount } from "@/lib/device";
import { addPasskey, type Code, codeInLink, logIn, openWithCode } from "@/lib/handover";
import { useTask } from "./useTask";

/** Opens an account that was made earlier, on this device or on another one. */
export function LogInForm() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [mine, setMine] = useState<OwnAccount[]>([]);
  const [code, setCode] = useState<Code | null>(null);
  const [opened, setOpened] = useState("");
  useEffect(() => {
    const read = () => {
      setMine(accountsHere());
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

  return (
    <div className="login">
      <h1>Log in</h1>
      {mine.map(({ address, name }) => (
        <Link key={address} className="button plain" href={`/w/${address}`}>
          Open {name}’s account
        </Link>
      ))}
      <button disabled={busy !== null} onClick={() => run("Opening your account…", async () => enter(await logIn()))}>
        Use your face or fingerprint
      </button>
      <p>
        Account on another device? Open it there, go to <b>Settings</b>, press <b>Open on your phone</b> and
        scan the code with this phone’s camera.
      </p>
      <Link href="/#try">Create your account</Link>
      {status}
    </div>
  );
}
