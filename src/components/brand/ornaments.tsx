/** Hand-drawn event motifs: the hourglass (time, memory) and festival blooms. Decorative only. */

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

const GLASS = "M74 46 H166 C166 112 131 142 124 172 C131 202 166 232 166 298 H74 C74 232 109 202 116 172 C109 142 74 112 74 46 Z";

export function Hourglass({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 344" className={className} aria-hidden>
      <defs>
        <clipPath id="hg-glass">
          <path d={GLASS} />
        </clipPath>
        <linearGradient id="hg-shine" x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* glass + sand */}
      <path d={GLASS} fill="#43165F" fillOpacity="0.55" />
      <g clipPath="url(#hg-glass)">
        <path d="M60 104 H180 V180 H60 Z" fill="#F58B24" />
        <path d="M60 104 C100 96 140 112 180 104 V112 H60Z" fill="#FFD34F" />
        <path d="M70 300 C88 258 108 246 120 242 C132 246 152 258 170 300 Z" fill="#FFD34F" />
        <path d="M96 300 C104 276 114 268 120 266 C126 268 136 276 144 300 Z" fill="#F58B24" />
        <line x1="120" y1="170" x2="120" y2="246" stroke="#FFD34F" strokeWidth="2.4" className="sand-stream" />
        <rect x="74" y="46" width="92" height="252" fill="url(#hg-shine)" />
      </g>
      <path d={GLASS} fill="none" stroke="#F04B9A" strokeWidth="3" />

      {/* frame */}
      <rect x="40" y="24" width="160" height="22" rx="11" fill="#FFD34F" />
      <rect x="40" y="298" width="160" height="22" rx="11" fill="#FFD34F" />
      <rect x="50" y="46" width="9" height="252" rx="4.5" fill="#FFD34F" />
      <rect x="181" y="46" width="9" height="252" rx="4.5" fill="#FFD34F" />
      <circle cx="54.5" cy="35" r="4" fill="#210D35" />
      <circle cx="185.5" cy="35" r="4" fill="#210D35" />
      <circle cx="54.5" cy="309" r="4" fill="#210D35" />
      <circle cx="185.5" cy="309" r="4" fill="#210D35" />

      {/* blooms climbing the frame */}
      <g transform="translate(40 300) scale(1.25)">
        <Petals petal="#F04B9A" />
      </g>
      <g transform="translate(204 268) scale(0.95)">
        <Petals petal="#48C8D8" />
      </g>
      <g transform="translate(196 30) scale(0.8)">
        <Petals petal="#F58B24" />
      </g>
      <g transform="translate(26 150) scale(0.6)">
        <Petals petal="#48C8D8" />
      </g>
      <path d="M40 300 C20 270 30 230 26 150" fill="none" stroke="#48C8D8" strokeWidth="2" strokeLinecap="round" />
      <path d="M204 268 C222 210 214 90 196 30" fill="none" stroke="#F04B9A" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="22" cy="226" rx="5" ry="10" fill="#48C8D8" transform="rotate(-35 22 226)" />
      <ellipse cx="216" cy="160" rx="5" ry="10" fill="#F04B9A" transform="rotate(30 216 160)" />
    </svg>
  );
}

function Petals({ petal }: { petal: string }) {
  return (
    <>
      {[0, 72, 144, 216, 288].map((deg) => (
        <ellipse key={deg} cx="0" cy="-9" rx="6.2" ry="9.5" fill={petal} transform={`rotate(${deg})`} />
      ))}
      <circle r="5" fill="#FFD34F" />
      <circle r="1.6" fill="#210D35" />
    </>
  );
}
