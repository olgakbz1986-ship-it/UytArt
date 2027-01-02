export type AICardStatus = "idle" | "pending" | "processing" | "ready" | "error";

export interface AICardAssets {
  hero_image: string;
  info_slides: string[];
  video_15s: string;
}
