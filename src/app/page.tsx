import { redirect } from "next/navigation";
import { EVENT_SLUG } from "@/lib/config";

export default function Home() {
  redirect(`/event/${EVENT_SLUG}`);
}
