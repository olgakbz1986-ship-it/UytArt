import { useState } from "react";

interface Props {
  url: string;
  poster?: string;
  compact?: boolean;
}

export function VideoViewer({ url, poster, compact = false }: Props) {
  const [error, setError] = useState(false);

  if (!url) return <div className="text-ink-mute text-sm">Видео не загружено</div>;
  if (error) return <div className="text-red-600 text-sm p-2 border border-red-200 rounded">Не удалось загрузить видео</div>;

  const sizeClass = compact ? "max-h-[200px]" : "max-h-[500px]";

  return (
    <div className="bg-black rounded-xl overflow-hidden border border-line-soft">
      <video
        src={url}
        poster={poster}
        controls
        className={`w-full ${sizeClass} object-contain`}
        onError={() => setError(true)}
      >
        Ваш браузер не поддерживает видео.
      </video>
    </div>
  );
}
