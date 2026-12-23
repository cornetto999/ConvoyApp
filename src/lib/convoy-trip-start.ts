import { supabase } from "@/integrations/supabase/client";
import { CONVOY_EVENTS, type Convoy } from "@/types/convoy";

export async function startConvoyTrip(id: string, userId: string): Promise<Convoy> {
  const { data, error } = await supabase.from("convoys")
    .update({ status: "active" }).eq("id", id).eq("status", "forming").select("*").maybeSingle();
  if (error) throw error;

  if (!data) {
    const { data: current, error: readError } = await supabase.from("convoys").select("*").eq("id", id).single();
    if (readError) throw readError;
    if (current.status !== "active") throw new Error("This convoy can no longer be started.");
    return current;
  }

  // The trip has started even if recording its event fails.
  try {
    const { error: eventError } = await supabase.from("trip_events").insert({
      convoy_id: id, event_type: CONVOY_EVENTS.CONVOY_STARTED, user_id: userId,
    });
    if (eventError) console.warn("Could not record trip start:", eventError.message);
  } catch (eventError) {
    console.warn("Could not record trip start:", eventError);
  }
  return data;
}
