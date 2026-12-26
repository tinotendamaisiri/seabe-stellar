/** The opening picture: a corner shop with one stripe of the awning in orange. */
export function Shop() {
  const stripe = 56;
  return (
    <svg viewBox="0 0 560 440" className="shop" role="img" aria-label="A shop with a striped awning. One stripe is orange and labelled Mom's share.">
      <rect x="0" y="392" width="560" height="48" fill="var(--ground)" />
      <rect x="40" y="96" width="480" height="300" fill="var(--wall)" />
      <rect x="430" y="96" width="90" height="300" fill="var(--wall-shade)" />
      <rect x="40" y="58" width="480" height="58" rx="6" fill="var(--ink)" />
      <text x="280" y="98" textAnchor="middle" fill="var(--paper)" className="shop-sign">Chips & Chicken</text>
      <rect x="72" y="214" width="236" height="130" rx="4" fill="var(--glass)" />
      <path d="M72 344 180 214h64L136 344z" fill="var(--paper)" opacity=".35" />
      <rect x="72" y="318" width="236" height="26" fill="var(--wall-shade)" />
      {[104, 150, 196].map((x) => (
        <path key={x} d={`M${x} 318v-34l6-8h22l6 8v34z`} fill="var(--stripe-a)" />
      ))}
      <path d="M250 318c0-24 40-24 40 0z" fill="var(--mine)" />
      <rect x="346" y="214" width="104" height="182" rx="4" fill="var(--ink)" />
      <rect x="360" y="230" width="76" height="92" rx="3" fill="var(--glass)" />
      <circle cx="434" cy="344" r="5" fill="var(--mine)" />
      <path d="M28 196h504v18H28z" fill="var(--ink)" opacity=".16" />
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          d={`M${28 + i * stripe} 116h${stripe}v68a28 24 0 0 1-${stripe} 0z`}
          fill={i === 6 ? "var(--mine)" : i % 2 ? "var(--stripe-b)" : "var(--stripe-a)"}
        />
      ))}
      <path d="M392 208V262" stroke="var(--mine)" strokeWidth="3" />
      <rect x="318" y="256" width="150" height="38" rx="19" fill="var(--mine)" />
      <text x="393" y="281" textAnchor="middle" fill="var(--on-mine)" className="shop-tag">Mom’s share</text>
    </svg>
  );
}
