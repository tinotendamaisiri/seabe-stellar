"use client";

import { useEffect, useRef } from "react";
import { explorerAccount, explorerWallet } from "@/lib/explorer";
import type { AccountView } from "@/lib/types";
import { AddPhone } from "./AddPhone";
import { WishesForm } from "./AgentForms";
import { Jobs } from "./Jobs";
import { RulesForm } from "./RulesForm";
import { usePrivate } from "./usePrivate";

type Props = { view: AccountView; onChange: () => Promise<void>; onClose: () => void; onSignOut: () => void };

/** Everything someone can change about their account, on top of their own page. */
export function Settings({ view: { me, shifts, rules, ethereum }, onChange, onClose, onSignOut }: Props) {
  const { address, reach } = me;
  const { view, load, busy, error, run } = usePrivate(address);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const forms = view && { address, view, load, busy, run };

  return (
    <dialog className="settings" ref={dialog} aria-label="Settings" onClose={onClose}>
      <header>
        <h2>Settings</h2>
        <button type="button" className="plain" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </header>
      <section>
        <h3>Your devices</h3>
        <AddPhone address={address} />
      </section>
      <section>
        <h3>Your rules</h3>
        <RulesForm address={address} rules={rules} onChange={onChange} />
      </section>
      <section>
        <h3>Your wallets</h3>
        <dl className="wallets">
          <dt>Stellar</dt>
          <dd><a href={explorerAccount(address)} target="_blank" rel="noopener">{address}</a></dd>
          {ethereum && (
            <>
              <dt>Ethereum</dt>
              <dd><a href={explorerWallet(ethereum)} target="_blank" rel="noopener">{ethereum}</a></dd>
            </>
          )}
        </dl>
      </section>
      <section>
        <h3>Your jobs</h3>
        <Jobs address={address} shifts={shifts} onChange={onChange} />
      </section>
      <section>
        <h3>Your agent</h3>
        {forms && <WishesForm {...forms} reach={reach} />}
        {busy && <p className="working" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
      <section>
        <h3>This account</h3>
        <button type="button" className="plain" onClick={onSignOut}>
          Sign out
        </button>
      </section>
    </dialog>
  );
}
