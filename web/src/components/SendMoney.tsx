"use client";

import { type FormEvent, useState } from "react";
import { sendOut } from "@/lib/device";
import { shortWallet } from "@/lib/explorer";
import type { Left } from "@/lib/leaving";
import { showUsd } from "@/lib/money";
import { useTask } from "./useTask";

type Props = { address: string; balance: number; onChange: () => Promise<void> };

const WALLET = /^G[A-Z2-7]{55}$/;

/** Sends money that isn't invested to another wallet, which its owner approves on this device. */
export function SendMoney({ address, balance, onChange }: Props) {
  const [isOpen, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [left, setLeft] = useState<Left & { to: string }>();
  const { busy, error, run } = useTask();

  const dollars = Math.round(Number(amount) * 100) / 100;
  const wallet = to.trim();
  const isReady = WALLET.test(wallet) && dollars > 0 && dollars <= balance;

  function submit(event: FormEvent) {
    event.preventDefault();
    run(`Sending ${showUsd(dollars)}…`, async () => {
      const done = await sendOut(address, wallet, dollars);
      // The new balance shows together with the news.
      await onChange();
      setLeft({ ...done, to: wallet });
      setOpen(false);
      setAmount("");
    });
  }

  if (!isOpen) {
    return (
      <div className="send">
        {left && (
          <p role="status">
            {showUsd(left.dollars)} {left.isComing ? "is on its way to" : "is now in"} the wallet {shortWallet(left.to)}.{" "}
            {left.links.map((url, i) => (
              <a key={url} href={url} target="_blank" rel="noopener">
                {left.links.length === 1 ? "See it on Stellar" : `See part ${i + 1} on Stellar`}{" "}
              </a>
            ))}
          </p>
        )}
        <button className="plain" disabled={balance <= 0} onClick={() => setOpen(true)}>
          Send my money out
        </button>
      </div>
    );
  }
  return (
    <form className="send" onSubmit={submit}>
      <h3>Send my money out</h3>
      <label>
        How much
        <input
          type="number"
          inputMode="decimal"
          min="0.01"
          max={balance}
          step="0.01"
          placeholder="1.00"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <button type="button" className="plain" onClick={() => setAmount(balance.toFixed(2))}>
        All of it, {showUsd(balance)}
      </button>
      <label>
        To which wallet
        <input
          autoComplete="off"
          spellCheck={false}
          placeholder="Stellar address, starts with G"
          required
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      {wallet !== "" && !WALLET.test(wallet) && <small>A Stellar address starts with G and has 56 characters.</small>}
      <small>This is test money. It goes to a wallet, not to a bank, and can’t be taken back.</small>
      <div className="row">
        <button disabled={!isReady || busy !== null}>
          {isReady ? `Send ${showUsd(dollars)} to ${shortWallet(wallet)}` : "Send"}
        </button>
        <button type="button" className="plain" disabled={busy !== null} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {busy && <p className="working" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
