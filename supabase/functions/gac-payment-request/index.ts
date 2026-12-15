import { createPaymentRequestHandler } from "./handler.mjs";
Deno.serve(createPaymentRequestHandler({ env: (name: string) => Deno.env.get(name) }));
