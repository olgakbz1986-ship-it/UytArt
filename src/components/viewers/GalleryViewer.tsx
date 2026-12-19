import { useState } from "react";

interface Props {
  urls: string[];
  compact?: boolean;
}

export function GalleryViewer({ urls, compact = false }: Props) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  
  // Состояния для свайпов
  const [touchStart, setTouchStart] = useState(0);
  const [touchEnd, setTouchEnd] = useState(0);
  const minSwipeDistance = 50;

  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(0);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;
    if (isLeftSwipe) goTo(selectedIndex + 1);
    if (isRightSwipe) goTo(selectedIndex - 1);
  };

  if (!urls || urls.length === 0) return <div className="text-ink-mute text-sm">Галерея пуста</div>;

  const goTo = (index: number) => {
    const next = (index + urls.length) % urls.length;
    setSelectedIndex(next);
  };

  const sizeClass = compact ? "max-h-[200px]" : "max-h-[400px]";

  return (
    <div className="space-y-2">
      {/* Основное изображение */}
      <div 
        className="relative bg-surface rounded-xl overflow-hidden border border-line-soft cursor-pointer touch-pan-y" 
        onClick={() => setLightboxOpen(true)}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <img
          src={urls[selectedIndex]}
          alt={`Gallery ${selectedIndex + 1}`}
          className={`w-full ${sizeClass} object-contain bg-cream`}
          onError={(e) => (e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Crect fill='%23ddd' width='200' height='200'/%3E%3Ctext x='50%25' y='50%25' text-anchor='middle' dy='.3em' fill='%23999'%3EОшибка загрузки%3C/text%3E%3C/svg%3E")}
        />
        {urls.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); goTo(selectedIndex - 1); }}
              className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/60 text-white rounded-full w-8 h-8 flex items-center justify-center hover:bg-black/80"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); goTo(selectedIndex + 1); }}
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/60 text-white rounded-full w-8 h-8 flex items-center justify-center hover:bg-black/80"
            >
              ›
            </button>
          </>
        )}
        <div className="absolute bottom-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded pointer-events-none">
          {selectedIndex + 1} / {urls.length}
        </div>
      </div>

      {/* Миниатюры */}
      {urls.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-2">
          {urls.map((url, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSelectedIndex(i)}
              className={`shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-colors ${i === selectedIndex ? "border-accent" : "border-transparent hover:border-line-soft"}`}
            >
              <img src={url} alt={`Thumb ${i + 1}`} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
