/** Hand-drawn festival motifs: blooms and sparkles. Decorative only. */

interface BloomProps {
  petal: string;
  center?: string;
  size?: number;
  className?: string;
}

export function Bloom({ petal, center = "#FFD34F", size = 40, className }: BloomProps) {
  return (
    <svg viewBox="-20 -20 40 40" width={size} height={size} className={className} aria-hidden>
      {[0, 72, 144, 216, 288].map((deg) => (
        <ellipse key={deg} cx="0" cy="-9" rx="6.2" ry="9.5" fill={petal} transform={`rotate(${deg})`} />
      ))}
      <circle r="5" fill={center} />
      <circle r="1.6" fill="#210D35" />
    </svg>
  );
}

export function Sparkle({ color = "#48C8D8", size = 18, className }: { color?: string; size?: number; className?: string }) {
  return (
    <svg viewBox="-10 -10 20 20" width={size} height={size} className={className} aria-hidden>
      <path d="M0-10 C1 -2 2 -1 10 0 C2 1 1 2 0 10 C-1 2 -2 1 -10 0 C-2 -1 -1 -2 0 -10Z" fill={color} />
    </svg>
  );
}
