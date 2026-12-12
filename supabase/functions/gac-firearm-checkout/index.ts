import { createFirearmCheckoutHandler } from "./handler.mjs";
Deno.serve(createFirearmCheckoutHandler({ env: (name: string) => Deno.env.get(name) }));
