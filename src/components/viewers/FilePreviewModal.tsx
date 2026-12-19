import { useEffect } from "react";
import { DigitalViewer, ViewerKind } from "./DigitalViewer";

interface Props {
  open: boolean;
  onClose: () => void;
  kind: ViewerKind;
  url?: string;
  urls?: string[];
  rows?: { label: string; value: string }[];
  items?: { title: string; description?: string; price?: number }[];
  productId?: string;
  exampleInputs?: string[];
  exampleOutputs?: string[];
  fileName?: string;
  fileSize?: number;
  mime?: string;
}

export function FilePreviewModal({ open, onClose, kind, url, urls, rows, items, productId, exampleInputs, exampleOutputs, fileName, fileSize, mime }: Props) {
  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handleEsc);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleEsc);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  const formatSize = (bytes?: number) => {
    if (!bytes) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="qf-glow-hover bg-surface rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        {/* Шапка */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-line-soft bg-cream/50">
          <div>
            {fileName && <div className="font-bold text-ink text-sm">{fileName}</div>}
            <div className="text-xs text-ink-mute mt-0.5">
              {mime && <span>{mime}</span>}
              {fileSize && <span className="ml-2">{formatSize(fileSize)}</span>}
            </div>
          </div>
          <div className="flex gap-2">
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline px-2 py-1">
                Открыть в новом окне
              </a>
            )}
            <button onClick={onClose} className="text-2xl text-ink-mute hover:text-ink px-2">×</button>
          </div>
        </div>
        {/* Контент */}
        <div className="flex-1 overflow-y-auto p-4">
          <DigitalViewer
            kind={kind}
            url={url}
            urls={urls}
            rows={rows}
            items={items}
            productId={productId}
            exampleInputs={exampleInputs}
            exampleOutputs={exampleOutputs}
          />
        </div>
      </div>
    </div>
  );
}
