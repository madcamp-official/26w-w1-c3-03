// Warm only assets visible on the first wheel, and only after user intent.
let started = false;
export function preloadLunch() {
  if (started) return;
  started = true;
  const names = ["pin", "burger", "pizza", "sushi", "noodles"];
  function next() {
    const name = names.shift();
    if (!name) return;
    const image = new Image();
    image.fetchPriority = "low";
    image.onload = image.onerror = next;
    image.src = "/lunch/" + name + ".svg";
  }
  if ("requestIdleCallback" in window) window.requestIdleCallback(next);
  else setTimeout(next, 100);
}
