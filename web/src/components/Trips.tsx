import { CHAINS } from "@/lib/chains";
import { showUsd } from "@/lib/money";
import type { Trip } from "@/lib/types";

type Props = { trips: Trip[]; me?: string };

/** The dollars that came to Stellar for tonight, and those that a person's rules held back. */
export function Trips({ trips, me }: Props) {
  if (trips.length === 0) return null;
  return (
    <ul className="trips" aria-live="polite">
      {trips.map(({ who, name, from, dollars, sent, landed, refused, isLate }) => {
        const whose = who === me ? "Your" : `${name}’s`;
        return (
          <li key={who + from} className={refused ? "held" : ""}>
            {refused ? (
              <p>
                <strong>Refused.</strong> The minimum is {showUsd(refused.asked)}. {whose} limit leaves{" "}
                {showUsd(refused.left)}. The money stays put.
              </p>
            ) : (
              <p>
                {whose} {showUsd(dollars)}, {CHAINS[from].name} to Stellar over {CHAINS[from].by}
              </p>
            )}
            <span>
              <a href={sent} target="_blank" rel="noopener">
                {refused ? "See the refusal" : "Sent"}
              </a>
              {landed && (
                <a href={landed} target="_blank" rel="noopener">
                  Arrived
                </a>
              )}
              {!refused && !landed && <small>{isLate ? "Arrives later" : "On its way"}</small>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
