/* ============================================================
   Дубликат ALLOWED_FILE_FORMATS из src/types/digital.ts
   (сервер — .cjs, не может импортировать .ts)
   Используется для серверной валидации форматов при загрузке.
   ============================================================ */
module.exports = {
  site: ["zip", "glb", "mp4"],
  prompt: ["txt", "json", "yaml"],
  skill: ["json", "yaml", "zip"],
  agent: ["json", "yaml", "zip", "py"],
  subscription: ["json"],
  "3d_model": ["stl", "3mf", "obj", "blend", "fbx"],
  software: ["zip", "exe", "msi", "dmg", "appimage", "py", "js", "ts"],
  game: ["zip", "apk", "exe", "dmg"],
  graphics: ["svg", "ai", "psd", "png", "jpg", "pdf"],
  music: ["mp3", "wav", "flac", "ogg", "aac"],
  book: ["epub", "pdf", "mobi", "azw3", "mp3"],
  course: ["zip", "mp4", "pdf", "html"],
  ecosystem: ["json", "yaml", "zip"],
};
