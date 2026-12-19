import { useState } from "react";

interface Props {
  urls: string[];
  compact?: boolean;
}

export function GalleryViewer({ urls, compact = false }: Props) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  if (!urls || urls.length === 0) return <div className="text-ink-mute text-sm">Галерея пуста</div>;

  const goTo = (index: number) => {
    const next = (index + urls.length) % urls.length;
    setSelectedIndex(next);
  };

  const sizeClass = compact ? "max-h-[200px]" : "max-h-[400px]";

  return (
    <div className="space-y-2">
      {/* Основное изображение */}
      <div className="relative bg-surface rounded-xl overflow-hidden border border-line-soft cursor-pointer" onClick={() => setLightboxOpen(true)}>
        <img
          src={urls[selectedIndex]}
          alt={`Gallery ${selectedIndex + 1}`}
          className={`w-full ${sizeClass} object-contain bg-cream`}
          onError={(e) => (e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Crect fill='%23ddd' width='200' height='200'/%3E%3Ctext x='50%25' y='50%25' text-anchor='middle' dy='.3em' fill='%23999'%3EОшибка загрузки%3C/text%3E%3C/svg%3E")}
        />
        {urls.length > 1 && (
          <>
            <button
              onClick={(e) => { e.stopPropagation(); goTo(selectedIndex - 1); }}
              className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/60 text-white rounded-full w-8 h-8 flex items-center justify-center hover:bg-black/80"
            >
              ‹
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); goTo(selectedIndex + 1); }}
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/60 text-white rounded-full w-8 h-8 flex items-center justify-center hover:bg-black/80"
            >
              ›
            </button>
          </>
        )}
        <div className="absolute bottom-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded">
          {selectedIndex + 1} / {urls.length}
        </div>
      </div>

      {/* Миниатюры */}
      {urls.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-2">
          {urls.map((url, i) => (
            <button
              key={i}
              onClick={() => setSelectedIndex(i)}
              className={`shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-colors ${i === selectedIndex ? "border-accent" : "border-transparent hover:border-line-soft"}`}
            >
              <img src={url} alt={`Thumb ${i + 1}`} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Лайтбокс */}
      {lightboxOpen && (
        <div
          className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 right-4 text-white text-3xl hover:text-gray-300"
          >
            ×
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); goTo(selectedIndex - 1); }}
            className="absolute left-4 top-1/2 -translate-y-1/2 text-white text-4xl hover:text-gray-300"
          >
            ‹
          </button>
          <img
            src={urls[selectedIndex]}
            alt={`Gallery ${selectedIndex + 1}`}
            className="max-w-full max-h-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            onClick={(e) => { e.stopPropagation(); goTo(selectedIndex + 1); }}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-white text-4xl hover:text-gray-300"
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}
