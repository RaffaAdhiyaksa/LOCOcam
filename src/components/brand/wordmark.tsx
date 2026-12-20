import Link from "next/link";

export function Wordmark({ href, className = "" }: { href?: string; className?: string }) {
  const inner = (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className="display text-2xl text-festival">Insight</span>
      <span className="eyebrow text-white/70">Memory</span>
    </span>
  );
  return href ? (
    <Link href={href} aria-label="INSIGHT MEMORY — beranda" className="inline-flex">
      {inner}
    </Link>
  ) : (
    inner
  );
}
