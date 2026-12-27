import { type Reach, REACHES } from "@/lib/types";

const REACH_WORDS: Record<Reach, string> = {
  counter: "Only people I share a counter with",
  block: "People on my street",
  city: "Anyone in my city",
  world: "Anyone, in any country",
};

export function GoalsField({ value }: { value?: string }) {
  return (
    <label>
      What should your agent know about you and your money?
      <textarea
        name="goals"
        rows={4}
        maxLength={800}
        required
        defaultValue={value}
        placeholder="What it’s for, when you need it, what you like and what you refuse. Any language."
      />
      <small>Only your own agent reads this.</small>
    </label>
  );
}

export function ReachField({ value = "city" }: { value?: Reach }) {
  return (
    <label>
      Whose agents may yours meet?
      <select name="reach" defaultValue={value}>
        {REACHES.map((reach) => (
          <option key={reach} value={reach}>
            {REACH_WORDS[reach]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function LimitFields({ dailyMax = 3, keep = 0 }: { dailyMax?: number; keep?: number }) {
  const amount = { type: "number", min: 0, max: 1000, step: "0.01", required: true } as const;
  return (
    <div className="pair">
      <label>
        Most it may spend in a day, in dollars
        <input name="dailyMax" defaultValue={dailyMax} {...amount} />
      </label>
      <label>
        Always leave this much in my account
        <input name="keep" defaultValue={keep} {...amount} />
      </label>
    </div>
  );
}
