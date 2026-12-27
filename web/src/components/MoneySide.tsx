"use client";

import { type ReactNode, useState } from "react";

const HIDDEN = "seabe-money-hidden";

/**
 * What someone owns, which they can fold away while clients scan their code.
 * The phone remembers it. This only ever renders on the owner's own device.
 */
export function MoneySide({ children }: { children: ReactNode }) {
  const [isHidden, setHidden] = useState(() => localStorage.getItem(HIDDEN) !== null);

  function toggle() {
    if (isHidden) localStorage.removeItem(HIDDEN);
    else localStorage.setItem(HIDDEN, "yes");
    setHidden(!isHidden);
  }

  return (
    <section className="panel money">
      <header>
        <h2>Your money</h2>
        <button className="plain" aria-expanded={!isHidden} onClick={toggle}>
          {isHidden ? "Show" : "Hide"}
        </button>
      </header>
      {!isHidden && children}
    </section>
  );
}
