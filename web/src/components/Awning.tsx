/** Seabe's mark: a shop awning where one stripe is yours. */
export function Awning({ stripes = 5, mine = 3, className }: {
  stripes?: number;
  mine?: number;
  className?: string;
}) {
  const w = 100 / stripes;
  return (
    <svg viewBox="0 0 100 60" className={className} aria-hidden preserveAspectRatio="none">
      {Array.from({ length: stripes }, (_, i) => (
        <path
          key={i}
          d={`M${i * w} 0H${(i + 1) * w}V42a${w / 2} 16 0 0 1-${w} 0z`}
          fill={i === mine ? "var(--mine)" : i % 2 ? "var(--stripe-b)" : "var(--stripe-a)"}
        />
      ))}
    </svg>
  );
}
