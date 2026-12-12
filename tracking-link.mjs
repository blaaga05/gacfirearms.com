// Builds the carrier's public tracking page link from a tracking number (no API or keys needed).
export function trackingLink(carrier, number) {
  const n = String(number || "").replace(/\s+/g, "");
  if (!n || !/^[A-Za-z0-9]{6,40}$/.test(n)) return "";
  const c = String(carrier || "").toUpperCase();
  if (c === "USPS") return "https://tools.usps.com/go/TrackConfirmAction?tLabels=" + encodeURIComponent(n);
  if (c === "UPS") return "https://www.ups.com/track?tracknum=" + encodeURIComponent(n);
  if (c === "FEDEX") return "https://www.fedex.com/fedextrack/?trknbr=" + encodeURIComponent(n);
  return "";
}
