import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Retired (Dec 2026). This was the old "request a firearm" form from before online firearm checkout.
// Nothing on the site uses it anymore, so it now refuses every request and never touches the database.
Deno.serve(() =>
  new Response(JSON.stringify({ error: "This form has been retired. Use firearm checkout on gacfirearms.com." }), {
    status: 410,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  })
);
