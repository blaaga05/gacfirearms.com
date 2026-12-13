// Picks the database by web address. gacfirearms.com always uses the live project; any other address
// (the payment-sandbox preview, other previews, localhost) uses the Payment Sandbox, so tests never touch live data.
const PRODUCTION_HOSTS = ["gacfirearms.com", "www.gacfirearms.com"];
export const isProduction = PRODUCTION_HOSTS.includes(globalThis.location?.hostname || "");
export const SUPABASE_URL = isProduction ? "https://yuuagwxqhxiiybwjhome.supabase.co" : "https://egrsgfukkramgbibqsbx.supabase.co";
export const SUPABASE_KEY = isProduction ? "sb_publishable_iYZBPKMeGQlAnst_uXBsRA_V0UL4z8L" : "sb_publishable_Vttu1L2cnuQhkrJw0V4rvA_ax4k1S7H";
