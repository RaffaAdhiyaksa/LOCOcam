import type { PhotoStatus } from "@/lib/types";

const LABEL: Record<PhotoStatus, string> = {
  pending: "Menunggu",
  approved: "Tayang",
  rejected: "Ditolak",
};

const STYLE: Record<PhotoStatus, string> = {
  pending: "bg-festival text-midnight",
  approved: "bg-electric text-midnight",
  rejected: "bg-hotpink text-white",
};

export function StatusBadge({ status, className = "" }: { status: PhotoStatus; className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[0.625rem] font-bold tracking-wider uppercase ${STYLE[status]} ${className}`}
    >
      {LABEL[status]}
    </span>
  );
}
