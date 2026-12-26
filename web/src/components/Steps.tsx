import type { FormEvent, ReactNode } from "react";
import type { Step } from "@/lib/agent";
import type { Investigation } from "@/lib/investigator";
import { money, shares, when } from "@/lib/format";
import { PEOPLE } from "@/lib/people";
import { addDays, amountOf, localToday } from "@/lib/usage";

/** A share the family picked, null to skip, or words that may help the agent. */
export type Answer = { share: string | null } | { hint: string };

type Props = {
  steps: Step[];
  busy: boolean;
  onAnswer: (pending: string, answer: Answer) => void;
};

/** Steps that only say what is under way; dropped once the next one arrives. */
const WORKING: Partial<Record<Step["type"], string>> = {
  investigating: "Searching the web for who owns this app…",
  investing: "Asking the contract to buy…",
  sending: "Sending dollars from your wallet on Arc…",
};

export function Steps({ steps, busy, onAnswer }: Props) {
  return (
    <ol className="steps">
      {steps.map((step, i) => {
        const working = WORKING[step.type];
        if (working && (i < steps.length - 1 || !busy)) return null;
        return (
          <li key={i} className={step.type}>
            {working ? <p className="working">{working}</p> : <Detail {...{ step, busy, onAnswer }} last={i === steps.length - 1} />}
          </li>
        );
      })}
    </ol>
  );
}

function Detail({
  step,
  last,
  busy,
  onAnswer,
}: Omit<Props, "steps"> & { step: Step; last: boolean }): ReactNode {
  switch (step.type) {
    case "using":
      return (
        <h3>
          {PEOPLE[step.person]}: {amountOf(step)} {step.kind === "SCREEN" ? "in" : "with"} {step.app}
          {dayName(step.date)}
        </h3>
      );
    case "counted":
      return (
        <h3>
          {PEOPLE[step.person]}: {amountOf(step)} with {step.company}
          {dayName(step.date)}, all devices together
        </h3>
      );
    case "collected":
      return (
        <>
          <p>{money(step.dollars)} of token payments went into the pot.</p>
          <a href={step.url} target="_blank" rel="noreferrer">
            See it on Stellar
          </a>
        </>
      );
    case "remembered":
      return <p>You told the agent about this app before, so it didn’t need to ask.</p>;
    case "finding":
      return <Finding finding={step.finding} />;
    case "ask":
      return <Ask {...{ step, busy, onAnswer }} />;
    case "invested":
      return (
        <>
          <h3>
            Bought {shares(step.shares)} of a share in {step.share.name} for{" "}
            {money(step.amount)}
          </h3>
          <a href={step.url} target="_blank" rel="noreferrer">
            See the purchase on Arc
          </a>
          <p>
            {step.person === "you" ? "You own" : `${PEOPLE[step.person]} owns`} a piece of the company
            behind {step.app} now.
          </p>
        </>
      );
    case "sent":
      return (
        <>
          <h3>{money(step.dollars)} left your wallet on Arc</h3>
          <a href={step.url} target="_blank" rel="noreferrer">
            See it leave
          </a>
          {last && busy && (
            <p className="working">Waiting for Circle to confirm it, then it lands on Stellar…</p>
          )}
        </>
      );
    case "waiting":
      return (
        <>
          <h3>
            {step.opensAt
              ? `The ${step.share.exchange} is closed, so this one waits`
              : `${step.share.name} has no price yet, so this one waits`}
          </h3>
          <p>
            The agent will buy {money(step.dollars)} of {step.share.name}{" "}
            {step.opensAt ? `once it opens, ${when(step.opensAt)}` : "as soon as there is a price"}.
            Until then the money stays where it is.
          </p>
        </>
      );
    case "ordered":
      return (
        <>
          <h3>
            {money(step.dollars)} left the pot with an order for {step.share.name}
          </h3>
          <p>The contract on Stellar wrote the order, so nobody can change it on the way.</p>
          <a href={step.url} target="_blank" rel="noreferrer">
            See it leave
          </a>
          {last && busy && (
            <p className="working">Waiting for Circle to confirm it, then the broker on Arc fills it…</p>
          )}
        </>
      );
    case "returned":
      return (
        <>
          <h3>The broker sent {money(step.dollars)} back</h3>
          <p>It couldn’t fill the order for {step.share.name}, most likely because the price moved.</p>
          <a href={step.url} target="_blank" rel="noreferrer">
            See it leave Arc
          </a>
          {last && busy && <p className="working">On its way back to the pot…</p>}
        </>
      );
    case "arrived":
      return (
        <>
          <h3>{money(step.dollars)} landed in the pot on Stellar</h3>
          <a href={step.url} target="_blank" rel="noreferrer">
            See it arrive
          </a>
        </>
      );
    case "stopped":
      return (
        <>
          <h3>Nothing was bought</h3>
          <p>{step.reason}</p>
        </>
      );
    default:
      return null;
  }
}

/** Nothing for today, so that the usual case stays short. */
function dayName(date: string) {
  const today = localToday();
  if (date === today) return "";
  return date === addDays(today, -1) ? " yesterday" : ` on ${date}`;
}

const VERDICT: Record<Investigation["verdict"], string> = {
  listed: "Found the owner",
  private: "Found the owner, and it doesn’t sell shares to the public",
  unsure: "Not sure who owns it",
};

function Finding({ finding }: { finding: Investigation }) {
  return (
    <>
      <h3>{VERDICT[finding.verdict]}</h3>
      {finding.chain.length > 1 && (
        <ol className="chain">
          {finding.chain.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ol>
      )}
      <p>{finding.reason}</p>
      {finding.evidence.length > 0 && (
        <details>
          <summary>
            {finding.evidence.length === 1 ? "The page" : `The ${finding.evidence.length} pages`} it
            relied on
          </summary>
          <ul className="evidence">
            {finding.evidence.map((e) => (
              <li key={e.url}>
                <a
                  href={/^https?:/.test(e.url) ? e.url : undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  {e.title}
                </a>
                <span>{e.shows}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

type AskProps = Omit<Props, "steps"> & { step: Extract<Step, { type: "ask" }> };

function Ask({ step, busy, onAnswer }: AskProps) {
  const { why, app, choices, pending } = step;
  const hint = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onAnswer(pending, { hint: String(new FormData(event.currentTarget).get("hint")) });
  };
  return (
    <>
      <h3>
        {why === "part"
          ? `Nobody can buy ${app} itself. Do you want a share of a company that owns part of it?`
          : "Do you know which company this is?"}
      </h3>
      <p>
        {why === "part"
          ? "These companies hold a part today, and do most of their business elsewhere."
          : "The agent can’t prove who owns it, so it won’t guess with your money."}{" "}
        It remembers your choice for your family only.
      </p>
      <div className="choices">
        {choices.map((share) => (
          <button key={share.id} className="plain" disabled={busy} onClick={() => onAnswer(pending, { share: share.id })}>
            <strong>{share.name}</strong>
            <span>{share.holds ? `Holds ${share.holds}` : share.exchange}</span>
          </button>
        ))}
        <button className="plain" disabled={busy} onClick={() => onAnswer(pending, { share: null })}>
          <strong>Skip it</strong>
          <span>the money stays in the pot</span>
        </button>
      </div>
      {why === "unsure" && (
        <form className="hint" onSubmit={hint}>
          <label htmlFor="hint">Or tell the agent what you know</label>
          <div className="row">
            <input id="hint" name="hint" minLength={2} maxLength={80} required autoComplete="off" />
            <button className="plain" disabled={busy}>Look again</button>
          </div>
        </form>
      )}
    </>
  );
}
