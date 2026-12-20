import { json, route } from "@/lib/server/http";
import { getPublicEvent } from "@/lib/server/photos";

export const GET = route(async (_req, ctx: RouteContext<"/api/events/[slug]">) => {
  const { slug } = await ctx.params;
  return json(await getPublicEvent(slug));
});
