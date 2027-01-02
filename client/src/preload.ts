// 메뉴 그림을 교체할 때 이전 캐시와 구분한다.
export function lunchArt(name: string) {
  return "/lunch/" + name + ".svg?v=2";
}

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
    image.src = lunchArt(name);
  }
  if ("requestIdleCallback" in window) window.requestIdleCallback(next);
  else setTimeout(next, 100);
}
