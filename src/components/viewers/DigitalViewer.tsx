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
  urls?: string[];           /* для gallery */
  rows?: { label: string; value: string }[];  /* для table */
  items?: { title: string; description?: string; price?: number }[];  /* для combo */
  productId?: string;        /* для chat */
  exampleInputs?: string[];  /* для chat */
  exampleOutputs?: string[]; /* для chat */
  compact?: boolean;
}

export function DigitalViewer({ kind, url, urls, rows, items, productId, exampleInputs, exampleOutputs, compact = false }: Props) {
  switch (kind) {
    case "image":
      return <ImageViewer url={url || ""} compact={compact} />;
    case "video":
      return <VideoViewer url={url || ""} compact={compact} />;
    case "audio":
      return <AudioViewer url={url || ""} compact={compact} />;
    case "model3d":
      return <Model3DViewerWrapper url={url || ""} compact={compact} />;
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
