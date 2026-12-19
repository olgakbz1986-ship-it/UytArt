import { useState } from "react";
import { useViewerState } from "./useViewerState";

interface Props {
  url: string;
  alt?: string;
  compact?: boolean;
}

export function ImageViewer({ url, alt = "", compact = false }: Props) {
  const { zoom, zoomIn, zoomOut, resetZoom, error } = useViewerState();
  const [imgError, setImgError] = useState(false);

  if (!url) return <div className="text-ink-mute text-sm">Изображение не загружено</div>;
  if (imgError) return <div className="text-red-600 text-sm p-2 border border-red-200 rounded">Не удалось загрузить изображение</div>;

  const sizeClass = compact ? "max-h-[200px]" : "max-h-[500px]";

  return (
    <div className="relative bg-surface rounded-xl overflow-hidden border border-line-soft">
      <img
        src={url}
        alt={alt}
        className={`w-full ${sizeClass} object-contain bg-cream transition-transform duration-200`}
        style={{ transform: `scale(${zoom})` }}
        onError={() => setImgError(true)}
      />
      {!compact && (
        <div className="absolute bottom-2 right-2 flex gap-1 bg-black/60 rounded-lg px-2 py-1">
          <button onClick={zoomOut} className="text-white text-xs px-2 hover:bg-white/20 rounded">−</button>
          <button onClick={resetZoom} className="text-white text-xs px-2 hover:bg-white/20 rounded">{Math.round(zoom * 100)}%</button>
          <button onClick={zoomIn} className="text-white text-xs px-2 hover:bg-white/20 rounded">+</button>
        </div>
      )}
    </div>
  );
}
