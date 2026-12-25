// Displays the measured application-level round trip, not an ICMP ping.
// Reuses race clock probes and never transmits additional network traffic.
export function pingIndicator(rtt) {
    if (!Number.isFinite(rtt) || rtt < 0) return { text: "PING --", quality: "unknown", title: "Waiting for a server response" };
    const ms = Math.max(1, Math.round(rtt));
    const quality = rtt <= 60 ? "good" : rtt <= 120 ? "fair" : "poor";
    return { text: "PING " + ms + " ms", quality,
        title: "Latest server round-trip latency: " + ms + " ms (" + quality + ")" };
}
