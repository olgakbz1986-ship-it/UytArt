import { useState } from "react";

interface Props {
  url: string;
  compact?: boolean;
}

export function AudioViewer({ url, compact = false }: Props) {
  const [error, setError] = useState(false);

  if (!url) return <div className="text-ink-mute text-sm">Аудио не загружено</div>;
  if (error) return <div className="text-red-600 text-sm p-2 border border-red-200 rounded">Не удалось загрузить аудио</div>;

  return (
    <div className="bg-surface rounded-xl p-4 border border-line-soft">
      <div className="flex items-center gap-3">
        <span className="text-2xl">🎵</span>
        <div className="flex-1">
          <audio
            src={url}
            controls
            className="w-full"
            onError={() => setError(true)}
          >
            Ваш браузер не поддерживает аудио.
          </audio>
        </div>
      </div>
    </div>
  );
}
