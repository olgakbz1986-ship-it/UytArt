import { ImageViewer } from "./ImageViewer";
import { VideoViewer } from "./VideoViewer";
import { AudioViewer } from "./AudioViewer";
import { Model3DViewerWrapper } from "./Model3DViewerWrapper";
import { IframeViewer } from "./IframeViewer";
import { GalleryViewer } from "./GalleryViewer";
import { ChatSimulator } from "./ChatSimulator";
import { TableViewer } from "./TableViewer";
import { ComboViewer } from "./ComboViewer";
import { ReaderViewer } from "./ReaderViewer";

export type ViewerKind = "image" | "video" | "audio" | "model3d" | "iframe" | "gallery" | "chat" | "table" | "combo" | "reader";

interface Props {
  kind: ViewerKind;
  url?: string;
  filename?: string;         /* для проверки расширения и статуса */
  status?: string;           /* 'ready' | 'needsConversion' | 'needsWaveform' | 'needsRasterization' | 'processing' */
  urls?: string[];           /* для gallery */
  rows?: { label: string; value: string }[];  /* для table */
  items?: { title: string; description?: string; price?: number }[];  /* для combo */
  productId?: string;        /* для chat */
  exampleInputs?: string[];  /* для chat */
  exampleOutputs?: string[]; /* для chat */
  compact?: boolean;
}

export function DigitalViewer({ kind, url, filename, status, urls, rows, items, productId, exampleInputs, exampleOutputs, compact = false }: Props) {
  // Извлекаем расширение файла из filename или url
  const name = filename || url || "";
  const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() : "";

  // 1. Проверка на исполняемые/опасные файлы (только скачивание)
  if (["exe", "bat", "cmd", "sh", "msi", "dmg", "apk", "deb", "rpm"].includes(ext || "")) {
    return (
      <div className="flex flex-col items-center justify-center p-8 bg-line-soft rounded-xl border border-line-soft text-center">
        <div className="text-4xl mb-3">📦</div>
        <h3 className="font-bold text-ink mb-1">Файл доступен только для скачивания</h3>
        <p className="text-sm text-ink-mute max-w-xs">
          Исполняемые файлы и установщики не поддерживают предварительный просмотр в браузере из соображений безопасности.
        </p>
      </div>
    );
  }

  // 2. Проверка статуса обработки (из digital-assets.cjs)
  if (status === "needsConversion" || ["blend", "fbx", "max", "ma", "mb", "skp"].includes(ext || "")) {
    return (
      <div className="flex flex-col items-center justify-center p-8 bg-amber-50 rounded-xl border border-amber-200 text-center">
        <div className="text-4xl mb-3">⚙️</div>
        <h3 className="font-bold text-amber-800 mb-1">Требуется конвертация на сервере</h3>
        <p className="text-sm text-amber-700 max-w-xs">
          Этот формат ({ext || "3D-исходник"}) требует преобразования в веб-формат (GLB/OBJ). 
          {status === "processing" ? " Обработка正在执行..." : " Ожидает обработки владельцем или фоновой задачей."}
        </p>
      </div>
    );
  }

  if (status === "needsWaveform" || ["mp3", "wav", "ogg", "flac", "m4a"].includes(ext || "")) {
     if (status !== "ready" && status !== "processing") {
       return (
        <div className="flex flex-col items-center justify-center p-8 bg-blue-50 rounded-xl border border-blue-200 text-center">
          <div className="text-4xl mb-3">🎵</div>
          <h3 className="font-bold text-blue-800 mb-1">Генерация превью</h3>
          <p className="text-sm text-blue-700 max-w-xs">Для этого аудиофайла генерируется волновая форма для удобного предпросмотра.</p>
        </div>
       );
     }
  }

  if (status === "needsRasterization" || ["psd", "ai", "indd", "cdr"].includes(ext || "")) {
     if (status !== "ready" && status !== "processing") {
       return (
        <div className="flex flex-col items-center justify-center p-8 bg-purple-50 rounded-xl border border-purple-200 text-center">
          <div className="text-4xl mb-3">🎨</div>
          <h3 className="font-bold text-purple-800 mb-1">Требуется растеризация</h3>
          <p className="text-sm text-purple-700 max-w-xs">Исходный файл дизайна будет преобразован в изображение для предпросмотра.</p>
        </div>
       );
     }
  }

  // Если всё ок или это стандартный случай, рендерим как обычно
  switch (kind) {
    case "image":
      return <ImageViewer url={url || ""} compact={compact} />;
    case "video":
      return <VideoViewer url={url || ""} compact={compact} />;
    case "audio":
      return <AudioViewer url={url || ""} compact={compact} />;
    case "model3d":
      return <Model3DViewerWrapper url={url || ""} filename={filename} compact={compact} />;
    case "iframe":
      return <IframeViewer url={url || ""} compact={compact} />;
    case "gallery":
      return <GalleryViewer urls={urls || []} compact={compact} />;
    case "chat":
      return <ChatSimulator productId={productId} exampleInputs={exampleInputs} exampleOutputs={exampleOutputs} compact={compact} />;
    case "table":
      return <TableViewer rows={rows || []} compact={compact} />;
    case "combo":
      return <ComboViewer items={items || []} compact={compact} />;
    case "reader":
      return <ReaderViewer url={url || ""} compact={compact} />;
    default:
      return <div className="text-ink-mute text-sm p-4">Неизвестный тип вьювера: {kind}</div>;
  }
}
