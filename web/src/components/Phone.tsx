/** Bars of a day's screen time. The part you own is in Seabe's orange. */
const BARS = [
  { time: "2 h 40 min", width: 200, mine: 46 },
  { time: "1 h 55 min", width: 150, mine: 34 },
  { time: "48 min", width: 82, mine: 18 },
  { time: "31 min", width: 58, mine: 12 },
];

export function Phone() {
  return (
    <svg viewBox="0 0 420 560" className="phone" role="img" aria-label="A phone showing a day of screen time. A slice of every bar is yours.">
      <rect x="70" y="20" width="280" height="560" rx="38" fill="var(--ink)" />
      <rect x="84" y="34" width="252" height="546" rx="26" fill="var(--paper)" />
      <text x="110" y="92" className="phone-title">Yesterday</text>
      <text x="110" y="122" className="phone-text">5 h 54 min on this phone</text>
      {BARS.map(({ time, width, mine }, i) => (
        <g key={time} transform={`translate(110 ${156 + i * 84})`}>
          <rect width={width} height="34" rx="8" fill="var(--field)" />
          <path d={`M${width - mine} 0h${mine - 8}a8 8 0 0 1 8 8v18a8 8 0 0 1-8 8h${8 - mine}z`} fill="var(--mine)" />
          <text y="56" className="phone-text">{time}</text>
        </g>
      ))}
      <g transform="translate(262 400)">
        <rect width="140" height="58" rx="12" fill="var(--mine)" />
        <text x="70" y="25" textAnchor="middle" className="phone-tag">This slice</text>
        <text x="70" y="45" textAnchor="middle" className="phone-tag">is yours now</text>
      </g>
    </svg>
  );
}
