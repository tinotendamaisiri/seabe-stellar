"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { accountsHere, call, keep, type OwnAccount } from "@/lib/device";
import { readPasskey } from "@/lib/passkey";
import type { AccountView } from "@/lib/types";
import { useTask } from "./useTask";

/** Opens an account that was made earlier, on this device or on another one. */
export function LogInForm() {
  const router = useRouter();
  const { busy, error, run } = useTask();
  const [mine, setMine] = useState<OwnAccount[]>([]);
  useEffect(() => setMine(accountsHere()), []);

  function logIn(event: FormEvent) {
    event.preventDefault();
    run("Opening your account…", async () => {
      const key = await readPasskey();
      const address = key.publicKey();
      keep([key]);
      await call<AccountView>(`accounts/${address}`, "GET", undefined, address);
      router.push(`/w/${address}`);
    });
  }

  return (
    <form className="login" onSubmit={logIn}>
      <h1>Log in</h1>
      {mine.map(({ address, name }) => (
        <Link key={address} className="button plain" href={`/w/${address}`}>
          Open {name}’s account
        </Link>
      ))}
      <button disabled={busy !== null}>Use your face or fingerprint</button>
      <Link href="/#try">Create your account</Link>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
