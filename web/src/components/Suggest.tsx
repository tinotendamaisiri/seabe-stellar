"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { Suggestion } from "@/lib/geography";

type Props = {
  from: "places" | "companies";
  value: string;
  onChange: (value: string) => void;
  /** Picking one leaves room for the next, after a comma. */
  many?: boolean;
  name?: string;
  required?: boolean;
  placeholder?: string;
};

/** Long enough that someone who types on doesn't ask for every letter. */
const PAUSE_MS = 180;

/** A text box that shows what fits while someone types. They may also write something else. */
export function Suggest({ from, value, onChange, many = false, ...input }: Props) {
  const [found, setFound] = useState<Suggestion[]>([]);
  const [at, setAt] = useState(-1);
  const [typed, setTyped] = useState("");
  const list = useId();
  const box = useRef<HTMLInputElement>(null);

  // Only what comes after the last comma is being looked for: "Blue Door Coffee, Bos".
  const start = value.lastIndexOf(",") + 1;

  useEffect(() => {
    setAt(-1);
    if (typed.length < 2) return setFound([]);
    const stop = new AbortController();
    const wait = setTimeout(async () => {
      try {
        const reply = await fetch(`/api/suggest/${from}?q=${encodeURIComponent(typed)}`, { signal: stop.signal });
        if (reply.ok) setFound(await reply.json());
      } catch {
        // The next letter asks again, and the box works without it.
      }
    }, PAUSE_MS);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [from, typed]);

  function close() {
    setTyped("");
    setFound([]);
  }

  function pick({ text }: Suggestion) {
    const before = value.slice(0, start);
    onChange(`${before}${before && " "}${text}${many ? ", " : ""}`);
    close();
    box.current?.focus();
  }

  function press(event: KeyboardEvent) {
    if (found.length === 0) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) setAt((at + step + found.length + (at < 0 && step < 0 ? 1 : 0)) % found.length);
    else if (event.key === "Enter" && at >= 0) pick(found[at]);
    else if (event.key === "Escape") close();
    else return;
    event.preventDefault();
  }

  return (
    <span className="suggest">
      <input
        {...input}
        ref={box}
        value={value}
        maxLength={160}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={found.length > 0}
        aria-controls={list}
        aria-activedescendant={at >= 0 ? `${list}-${at}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(e.target.value.slice(e.target.value.lastIndexOf(",") + 1).trim());
        }}
        onKeyDown={press}
        onBlur={close}
      />
      {found.length > 0 && (
        <ul id={list} role="listbox">
          {found.map((suggestion, i) => (
            <li
              key={suggestion.text + suggestion.note}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseEnter={() => setAt(i)}
              // The box would lose the cursor, and with it this list, before a click arrives.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(suggestion)}
            >
              {suggestion.text} <small>{suggestion.note}</small>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
