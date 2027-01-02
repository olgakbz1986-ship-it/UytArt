import { Suspense } from "react";
import { Model3DViewer as OriginalModel3DViewer } from "../Model3DViewer";

interface Props {
  url: string;
  className?: string;
  compact?: boolean;
  filename?: string;
}

export function Model3DViewerWrapper({ url, className, compact = false, filename }: Props) {
  if (!url) return <div className="text-ink-mute text-sm">3D-модель не загружена</div>;

  const heightClass = compact ? "h-[320px]" : "h-[400px]";

  return (
    <div className={`rounded-xl overflow-hidden ${heightClass}`}>
      <Suspense fallback={<div className="flex items-center justify-center h-full text-ink-mute">Загрузка 3D-модели...</div>}>
        <OriginalModel3DViewer url={url} filename={filename} className="w-full h-full" />
      </Suspense>
    </div>
  );
}
