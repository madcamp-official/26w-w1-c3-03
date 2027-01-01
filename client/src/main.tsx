import type { AlbumFailure } from "./request";
import { StrictMode, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { preloadAfterHome } from "./preload";

declare global {
  interface Window {
    flowBoot?: { mounted(): void; fatal(): void; report(kind: "session" | "album" | "achievement" | "account" | "queue", event?: undefined, album?: AlbumFailure): void };
  }
}

function Startup() {
  useLayoutEffect(() => { window.flowBoot?.mounted(); }, []);
  return <App />;
}

createRoot(document.getElementById("root")!, {
  onUncaughtError(error) {
    console.error(error);
    window.flowBoot?.fatal();
  },
}).render(
  <StrictMode>
    <Startup />
  </StrictMode>,
);
preloadAfterHome();
