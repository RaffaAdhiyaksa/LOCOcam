import Link from "next/link";

export function Wordmark({ href, className = "" }: { href?: string; className?: string }) {
  const inner = (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className="display text-xl whitespace-nowrap text-festival sm:text-2xl">Anniv Insight</span>
      <span className="eyebrow text-white/70">Memory</span>
    </span>
  );
  return href ? (
    <Link href={href} aria-label="Anniv INSIGHT Memory — beranda" className="inline-flex">
      {inner}
    </Link>
  ) : (
    inner
  );
}
