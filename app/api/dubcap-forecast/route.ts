import { fetchGameEvents } from "../../../lib/dubcap-events";
import { forecastDubcaps } from "../../../lib/dubcap-forecast";

export const dynamic = "force-dynamic";

/** The likely next regular dubcaps from the game's event history ({ forecast: null } when it can't be read). */
export async function GET(): Promise<Response> {
  const events = await fetchGameEvents();
  const forecast = events ? forecastDubcaps(events, Date.now()) : null;
  return new Response(JSON.stringify({ forecast }), {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "public, max-age=600" },
  });
}
