import { createOwnerRefundHandler } from "./handler.mjs";
Deno.serve(createOwnerRefundHandler({ env: (name: string) => Deno.env.get(name) }));
