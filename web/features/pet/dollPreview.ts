// Transparent render of the same model at its initial yaw. Vite fingerprints
// this file so the hosted asset allowlist and offline cache include it.
export const dollPreview = new URL("./mochi-doll.webp", import.meta.url).href;

export function warmDoll() {
  void import("./doll3d").catch(() => { /* The room keeps the preview offline. */ });
}
