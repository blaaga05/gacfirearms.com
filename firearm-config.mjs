// Picks the database the firearm checkout talks to. The live site always uses production;
// any other address (preview or test site) uses the Payment Sandbox so tests never touch live data.
const PRODUCTION_HOSTS = ["gacfirearms.com", "www.gacfirearms.com"];
export const isProduction = PRODUCTION_HOSTS.includes(location.hostname);
export const SUPABASE_URL = isProduction ? "https://yuuagwxqhxiiybwjhome.supabase.co" : "https://egrsgfukkramgbibqsbx.supabase.co";
export const KEY = isProduction ? "sb_publishable_iYZBPKMeGQlAnst_uXBsRA_V0UL4z8L" : "sb_publishable_Vttu1L2cnuQhkrJw0V4rvA_ax4k1S7H";
export const money = (cents) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
export async function callCheckout(body) {
  const response = await fetch(SUPABASE_URL + "/functions/v1/gac-firearm-checkout", {
    method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Something went wrong. Please try again."), { status: response.status });
  return data;
}
