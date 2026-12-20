import { EVENT_SLUG } from "@/lib/config";

/** The event slug is known at build time, so every event page gets a prerendered shell. */
export function generateStaticParams() {
  return [{ slug: EVENT_SLUG }];
}

export default function EventLayout({ children }: LayoutProps<"/event/[slug]">) {
  return children;
}
