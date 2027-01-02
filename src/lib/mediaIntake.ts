/* ============================================================
   Единый мультимодальный реестр медиа (Фаза 0).
   Контракт артефакта + чистые функции классификации и маппинга
   между физическим media[] и цифровыми полями.
   Пока не подключён к UI — фундамент для Фаз 1-3.
   ============================================================ */

export type MediaModality = "image" | "video" | "model3d";
export type MediaRole = "cover" | "gallery" | "video" | "model3d" | "product";
export type MediaSource = "local" | "server";
export type MediaPrivacy = "public" | "private";

export interface MediaArtifact {
  id: string;
  modality: MediaModality;
  role: MediaRole;
  url: string;
  name: string;
  source: MediaSource;
  privacy: MediaPrivacy;
}

export const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp"];
export const VIDEO_EXTS = ["mp4", "webm"];
export const MODEL3D_EXTS = ["glb", "gltf", "stl", "3mf", "obj", "blend", "fbx"];
export const RENDERABLE_3D_EXTS = ["glb", "gltf", "stl", "3mf", "obj"];

export function extOf(name: string): string {
  return (name.split(".").pop() || "").toLowerCase();
}

export function classifyFile(f: File): { modality: MediaModality; role: MediaRole } | null {
  const ext = extOf(f.name);
  if (IMAGE_EXTS.includes(ext) || f.type.startsWith("image")) return { modality: "image", role: "cover" };
  if (VIDEO_EXTS.includes(ext) || f.type.startsWith("video")) return { modality: "video", role: "video" };
  if (MODEL3D_EXTS.includes(ext)) return { modality: "model3d", role: "product" };
  return null;
}

let seq = 0;
export function artifactId(): string {
  seq += 1;
  return "ma-" + Date.now().toString(36) + "-" + seq;
}

export function makeArtifact(f: File, url: string, source: MediaSource): MediaArtifact | null {
  const c = classifyFile(f);
  if (!c) return null;
  const privacy: MediaPrivacy = c.modality === "model3d" ? "private" : "public";
  return { id: artifactId(), modality: c.modality, role: c.role, url, name: f.name, source, privacy };
}

/* Раскладка ролей: первое изображение = обложка, остальные = галерея;
   видео = видео-превью; 3D = приватный товар (+превью если рендерится). */
export function assignRoles(artifacts: MediaArtifact[]): MediaArtifact[] {
  let coverTaken = false;
  return artifacts.map((a) => {
    if (a.modality === "image") {
      if (!coverTaken) { coverTaken = true; return { ...a, role: "cover" as MediaRole }; }
      return { ...a, role: "gallery" as MediaRole };
    }
    if (a.modality === "video") return { ...a, role: "video" as MediaRole };
    return { ...a, role: "product" as MediaRole };
  });
}

export interface PhysicalMedia { type: "image" | "video"; url: string; name: string; }

export function artifactsToPhysicalMedia(artifacts: MediaArtifact[]): PhysicalMedia[] {
  return artifacts
    .filter((a) => a.modality === "image" || a.modality === "video")
    .map((a) => ({ type: a.modality === "video" ? ("video" as const) : ("image" as const), url: a.url, name: a.name }));
}

export function physicalMediaToArtifacts(media: PhysicalMedia[]): MediaArtifact[] {
  return assignRoles(media.map((m) => ({
    id: artifactId(),
    modality: (m.type === "video" ? "video" : "image") as MediaModality,
    role: "gallery" as MediaRole,
    url: m.url,
    name: m.name,
    source: "local" as MediaSource,
    privacy: "public" as MediaPrivacy,
  })));
}

export interface DigitalMediaFields {
  fileUrl?: string; fileName?: string;
  previewUrl?: string; previewName?: string; previewMode?: "image" | "video" | "demo" | "3d";
  preview3dUrl?: string; preview3dName?: string;
  videoPreviewUrl?: string;
  gallery?: string[];
}

export function artifactsToDigitalFields(artifacts: MediaArtifact[], galleryMax = 10): DigitalMediaFields {
  const out: DigitalMediaFields = {};
  const gallery: string[] = [];
  for (const a of artifacts) {
    if (a.role === "cover" && a.modality === "image") { out.previewUrl = a.url; out.previewName = a.name; out.previewMode = "image"; }
    else if (a.role === "gallery" && a.modality === "image") { if (gallery.length < galleryMax) gallery.push(a.url); }
    else if (a.role === "video") { out.videoPreviewUrl = a.url; }
    else if (a.modality === "model3d") {
      out.fileUrl = a.url; out.fileName = a.name;
      if (RENDERABLE_3D_EXTS.includes(extOf(a.name))) { out.preview3dUrl = a.url; out.preview3dName = a.name; }
    }
  }
  if (gallery.length) out.gallery = gallery;
  return out;
}
