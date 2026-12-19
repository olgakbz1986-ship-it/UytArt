import { useState } from "react";

interface Props {
  url: string;
  compact?: boolean;
}

export function ReaderViewer({ url, compact = false }: Props) {
  const [error, setError] = useState(false);

  if (!url) return <div className="text-ink-mute text-sm">Книга не загружена</div>;
  if (error) return <div className="text-red-600 text-sm p-2 border border-red-200 rounded">Не удалось загрузить книгу</div>;

  const heightClass = compact ? "h-[200px]" : "h-[500px]";

  return (
    <div className="bg-surface rounded-xl border border-line-soft overflow-hidden">
      <iframe
        src={url}
        className={`w-full ${heightClass} border-0`}
        title="Книга"
        onError={() => setError(true)}
      />
      <div className="bg-cream px-3 py-2 text-xs text-ink-mute border-t border-line-soft">
        Предпросмотр книги. Полный текст доступен после покупки.
      </div>
    </div>
  );
}
