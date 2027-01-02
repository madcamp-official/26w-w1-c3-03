import { useState } from "react";

// Include the small local drawings in the app so switching tabs needs no requests.
const files = import.meta.glob<string>(["../public/closet/*.svg", "!../public/closet/cat.svg", "!../public/closet/*-tile.svg"], {
  eager: true, query: "?raw", import: "default",
});
const images = new Map(Object.entries(files).map(([path, svg]) => [
  path.split("/").pop()!.slice(0, -4), "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
]));

export function closetImage(name: string) {
  return images.get(name) ?? "/closet/" + name + ".svg";
}

export function PieceImage({ name, className, piece }: { name: string; className: string; piece?: string }) {
  const [retry, setRetry] = useState(0);
  return <img className={className} data-piece={piece} alt="" draggable={false}
    src={retry === 0 ? closetImage(name) : retry === 1 ? "/closet/" + name + ".svg?retry=1" : closetImage("spark")}
    onError={retry < 2 ? () => setRetry(retry + 1) : undefined} />;
}
