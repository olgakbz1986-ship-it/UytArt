import { useState } from "react";

interface Props {
  url: string;
  compact?: boolean;
  sandbox?: string;
}

export function IframeViewer({ url, compact = false, sandbox = "allow-scripts allow-same-origin" }: Props) {
  const [error, setError] = useState(false);

  if (!url) return <div className="text-ink-mute text-sm">Демо не загружено</div>;
  if (error) return <div className="text-red-600 text-sm p-2 border border-red-200 rounded">Не удалось загрузить демо</div>;

  const heightClass = compact ? "h-[200px]" : "h-[500px]";

  return (
    <div className="bg-surface rounded-xl overflow-hidden border border-line-soft">
      <iframe
        src={url}
        sandbox={sandbox}
        className={`w-full ${heightClass} border-0`}
        title="Демо"
        onError={() => setError(true)}
      />
    </div>
  );
}
