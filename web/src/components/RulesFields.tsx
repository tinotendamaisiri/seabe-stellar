"use client";

import { useEffect, useRef, useState } from "react";
import { BUY, INVEST, NEVER } from "@/lib/rules";
import type { Rules } from "@/lib/types";
import { Suggest } from "./Suggest";

const DAILY = [5, 10, 25];
const OFF_LIMITS = "Nothing is off limits";

/** What the form holds. The parts that no field shows are empty. */
export function readRules(form: FormData): Rules {
  const text = (name: string) => String(form.get(name) ?? "").replace(/[\s,]+$/, "").trim();
  const daily = text("daily");
  return {
    invest: text("invest") as Rules["invest"],
    above: Number(text("above")),
    dailyMax: Number(daily === "other" ? text("dailyOther") : daily),
    buy: text("buy") as Rules["buy"],
    companies: text("companies"),
    never: form.getAll("never").map(String).filter((kind) => kind !== OFF_LIMITS),
    neverCompanies: text("neverCompanies"),
  };
}

type ChoiceProps<T extends string> = {
  name: string;
  title: string;
  options: Record<T, string>;
  chosen?: T;
  onChoose: (value: T) => void;
};

/** One question with an answer to tap. The browser asks for it if it is left open. */
function Choice<T extends string>({ name, title, options, chosen, onChoose }: ChoiceProps<T>) {
  return (
    <fieldset className="choice">
      <legend>{title}</legend>
      {(Object.keys(options) as T[]).map((value) => (
        <label key={value}>
          <input type="radio" name={name} value={value} required checked={chosen === value} onChange={() => onChoose(value)} />
          <span>{options[value]}</span>
        </label>
      ))}
    </fieldset>
  );
}

function Dollars({ name, label, value, min }: { name: string; label: string; value?: number; min: number }) {
  return (
    <label className="dollars">
      {label}
      <input name={name} type="number" min={min} max={1000} step="0.01" required defaultValue={value} inputMode="decimal" />
    </label>
  );
}

/** What someone allows their agent to do with their tips. Nothing is filled in for them. */
export function RulesFields({ rules }: { rules?: Rules }) {
  const [invest, setInvest] = useState(rules?.invest);
  const usual = rules && DAILY.includes(rules.dailyMax) ? String(rules.dailyMax) : "other";
  const [daily, setDaily] = useState(rules && usual);
  const [buy, setBuy] = useState(rules?.buy);
  const [companies, setCompanies] = useState(rules?.companies ?? "");
  const [never, setNever] = useState(() =>
    rules && rules.never.length === 0 && !rules.neverCompanies ? [OFF_LIMITS] : (rules?.never ?? []),
  );
  const [banned, setBanned] = useState(rules?.neverCompanies ?? "");

  const firstKind = useRef<HTMLInputElement>(null);
  const isOpen = never.length === 0 && !banned.trim();
  useEffect(() => firstKind.current?.setCustomValidity(isOpen ? "Choose at least one of these." : ""), [isOpen]);

  function tick(kind: string) {
    if (kind === OFF_LIMITS) {
      setBanned("");
      return setNever(never.includes(kind) ? [] : [kind]);
    }
    const others = never.filter((other) => other !== OFF_LIMITS && other !== kind);
    setNever(never.includes(kind) ? others : [...others, kind]);
  }

  return (
    <>
      <Choice name="invest" title="How much of your tips should it invest?" options={INVEST} chosen={invest} onChoose={setInvest} />
      {invest === "above" && (
        <Dollars name="above" label="Always leave this much in my account, in dollars" value={rules?.above || undefined} min={1} />
      )}
      <Choice
        name="daily"
        title="What is the most it may invest in a day?"
        options={{ ...Object.fromEntries(DAILY.map((dollars) => [String(dollars), `$${dollars}`])), other: "Another amount" }}
        chosen={daily}
        onChoose={setDaily}
      />
      {daily === "other" && (
        <Dollars name="dailyOther" label="Most in a day, in dollars" value={rules?.dailyMax} min={0.5} />
      )}
      <Choice name="buy" title="What should it buy?" options={BUY} chosen={buy} onChoose={setBuy} />
      {buy === "named" && (
        <label>
          Companies you want
          <Suggest from="companies" name="companies" value={companies} onChange={setCompanies} many required placeholder="Any you know" />
        </label>
      )}
      <fieldset className="choice">
        <legend>What should it never buy?</legend>
        {[OFF_LIMITS, ...NEVER].map((kind, i) => (
          <label key={kind}>
            <input
              ref={i === 0 ? firstKind : undefined}
              type="checkbox"
              name="never"
              value={kind}
              checked={never.includes(kind)}
              onChange={() => tick(kind)}
            />
            <span>{kind}</span>
          </label>
        ))}
      </fieldset>
      {!never.includes(OFF_LIMITS) && (
        <label>
          Companies it should never buy
          <Suggest from="companies" name="neverCompanies" value={banned} onChange={setBanned} many placeholder="If there are any" />
        </label>
      )}
    </>
  );
}
