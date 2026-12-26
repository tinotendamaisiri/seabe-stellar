import type { ReactNode } from "react";
import type { Step } from "@/lib/agent";
import { COMPANIES, type Ticker, TICKERS } from "@/lib/companies";
import type { Investigation } from "@/lib/investigator";
import { money, shares } from "@/lib/format";

type Props = {
  steps: Step[];
  busy: boolean;
  onAnswer: (pending: string, ticker: Ticker | null) => void;
};

/** Steps that only say what is under way; dropped once the next one arrives. */
const WORKING: Partial<Record<Step["type"], string>> = {
  reading: "Reading the message…",
  investigating: "Searching the web for who owns this shop…",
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
    case "read":
      return (
        <>
          <h3>
            Mom paid {money(step.dollars)} at {step.shop}
          </h3>
          {step.triesToInstruct && (
            <p>This message also tries to give the agent orders. The agent ignored them.</p>
          )}
        </>
      );
    case "remembered":
      return (
        <p>
          {step.by === "family"
            ? "You told the agent about this shop before, so it didn’t need to ask."
            : "The agent has already proven who owns this shop."}
        </p>
      );
    case "finding":
      return <Finding finding={step.finding} />;
    case "ask":
      return (
        <>
          <h3>Which company is this?</h3>
          <p>
            The agent isn’t sure who owns {step.shop}, so it won’t guess with your money. It will
            remember your answer for your family only.
          </p>
          <div className="choices">
            {TICKERS.map((ticker) => (
              <button key={ticker} className="plain" disabled={busy} onClick={() => onAnswer(step.pending, ticker)}>
                <strong>{COMPANIES[ticker].name}</strong>
                <span>{ticker === step.guess ? "the agent’s best guess" : COMPANIES[ticker].does}</span>
              </button>
            ))}
            <button className="plain" disabled={busy} onClick={() => onAnswer(step.pending, null)}>
              <strong>None of these</strong>
              <span>don’t buy anything</span>
            </button>
          </div>
        </>
      );
    case "invested":
      return (
        <>
          <h3>
            Bought {shares(step.shares)} of a share in {COMPANIES[step.ticker].name} for{" "}
            {money(step.amount)}
          </h3>
          <a href={step.url} target="_blank" rel="noreferrer">
            See the purchase on Stellar
          </a>
          <figure>
            <figcaption>The message Mom gets</figcaption>
            <p lang="sn">{step.note.sn}</p>
            <p>{step.note.en}</p>
          </figure>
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
    case "arrived":
      return (
        <>
          <h3>{money(step.dollars)} landed in Mom’s plan on Stellar</h3>
          <a href={step.url} target="_blank" rel="noreferrer">
            See it arrive
          </a>
        </>
      );
    case "paused":
      return (
        <>
          <h3>The agent paused your plan</h3>
          <p>
            The broker holds fewer {COMPANIES[step.ticker].name} shares than families were promised.
            Nothing was spent.
          </p>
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

const VERDICT: Record<Investigation["verdict"], string> = {
  sure: "Found the owner",
  unsure: "Not sure who owns it",
  not_listed: "Found the owner, but the broker doesn’t sell it",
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
