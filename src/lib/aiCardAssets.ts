import type { AICardAssets } from "../types/aiCard";

const slideColors = [
  ["#2d3748", "#fff"],
  ["#4a5568", "#fff"],
  ["#718096", "#fff"],
  ["#a0aec0", "#fff"],
  ["#cbd5e0", "#333"],
  ["#e2e8f0", "#333"],
  ["#ed8936", "#fff"],
  ["#38a169", "#fff"],
  ["#3182ce", "#fff"],
  ["#805ad5", "#fff"],
];

const svgDataUrl = (label: string, background: string, foreground: string) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect fill="${background}" width="800" height="800"/><text fill="${foreground}" font-size="48" x="50%" y="50%" text-anchor="middle" dominant-baseline="middle">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

export function createAICardAssets(): AICardAssets {
  return {
    hero_image: svgDataUrl("HERO", "#1a1a1a", "#fff"),
    info_slides: slideColors.map(([background, foreground], index) =>
      svgDataUrl(String(index + 1), background, foreground)
    ),
    video_15s: "https://www.w3schools.com/html/mov_bbb.mp4",
  };
}
