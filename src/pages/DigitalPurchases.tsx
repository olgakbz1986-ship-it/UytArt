import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAppStore } from "../lib/store";
import { Btn } from "../components/ui";
import { FilePreviewModal } from "../components/viewers";
import digitalCatalog from "../../shared/digital-catalog.json";
import type { DigitalProduct } from "../types/digital";

interface OrderPurchase {
  id: string;
  productId: string;
  productTitle: string;
  productType: string;
  price: number;
  purchasedAt: string;
  downloadToken: string | null;
  maxDownloads: number;
  downloadCount: number;
  downloadExpiresAt: number | null;
  canDownload: boolean;
  product?: DigitalProduct;
}

export function DigitalPurchasesPage() {
  const session = useAppStore((s) => s.session);
  const [orders, setOrders] = useState<OrderPurchase[]>([]);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewModalKind, setPreviewModalKind] = useState<string>("image");
  const [previewModalUrl, setPreviewModalUrl] = useState<string>("");

  const [loading, setLoading] = useState(!!session?.userId);

  useEffect(() => {
    if (!session?.userId) {
      return;
    }

    
    const fetchOrders = async () => {
      try {
        const res = await fetch(`/api/orders/my-purchases?userId=${session.userId}`);
        if (res.ok) {
          const data = await res.json();
          setOrders(data.orders || []);
        }
      } catch (e) {
        console.error("Failed to fetch orders", e);
      } finally {
        setLoading(false);
      }
    };
    
    fetchOrders();
  }, [session?.userId]);

  const handleDownload = async (order: OrderPurchase) => {
    if (!order.downloadToken) {
      alert("Токен скачивания отсутствует. Обратитесь в поддержку.");
      return;
    }

    if (!order.canDownload) {
      alert("Срок действия ссылки истёк или лимит скачиваний исчерпан.");
      return;
    }

    try {
      const res = await fetch(`/api/orders/download/${order.downloadToken}`);
      if (!res.ok) {
        const err = await res.json();
        if (err.error === 'link_expired') alert("Срок действия ссылки истёк.");
        else if (err.error === 'download_limit_reached') alert("Лимит скачиваний исчерпан.");
        else alert("Ошибка скачивания: " + (err.error || 'unknown'));
        return;
      }
      const data = await res.json();
      if (data.fileUrl) {
        window.location.assign(data.fileUrl);
      }
    } catch (e) {
      console.error("Download failed", e);
      alert("Не удалось начать загрузку.");
    }
  };

  const handleView = (order: any) => {
    const p = order.product;
    if (!p) return;
    const viewerKind = (digitalCatalog.types as any)[p.type]?.viewerKind || "image";
    setPreviewModalKind(viewerKind);
    setPreviewModalUrl(p.previewUrl || p.fileUrl || "");
    setPreviewModalOpen(true);
  };

  const handleViewContent = (productId: string) => {
    window.open(`/api/digital/${productId}/content`, "_blank");
  };

  if (!session) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 py-16 text-center">
        <p className="text-lg mb-4">Войдите, чтобы просмотреть покупки</p>
        <Link to="/auth"><Btn variant="primary">Войти</Btn></Link>
      </div>
    );
  }

  if (loading) {
    return <div className="max-w-[1280px] mx-auto px-4 py-16">Загрузка...</div>;
  }

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <h1 className="font-display font-bold text-[28px] text-ink mb-6">Мои цифровые покупки</h1>

      {orders.length === 0 ? (
        <div className="qf-glow-hover bg-surface border border-dashed border-line rounded-2xl p-10 text-center">
          <p className="text-[40px] mb-2">🛒</p>
          <p className="font-display font-bold text-[18px] text-ink mb-1">Пока нет покупок</p>
          <p className="text-[13px] text-ink-soft mb-5">Перейдите в каталог цифровых товаров, чтобы найти что-то интересное.</p>
          <Link to="/catalog"><Btn variant="primary">Перейти в каталог</Btn></Link>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div key={order.id} className="qf-glow-hover bg-surface border border-line-soft rounded-2xl shadow-card p-4 flex gap-4 flex-wrap sm:flex-nowrap items-start">
              <div className="w-20 h-20 shrink-0 rounded-xl overflow-hidden bg-line-soft flex items-center justify-center text-[26px]">
                {order.product?.previewUrl ? (
                  <img src={order.product.previewUrl} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span>📦</span>
                )}
              </div>
              <div className="flex-1 min-w-[220px]">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                    {order.product?.type === "site" && "Сайт / шаблон"}
                    {order.product?.type === "prompt" && "Промт"}
                    {order.product?.type === "skill" && "Скилл для ИИ"}
                    {order.product?.type === "agent" && "ИИ-агент"}
                    {order.product?.type === "subscription" && "Подписка"}
                  </span>
                  <span className="text-[11px] text-ink-mute">v{order.product?.version || "1.0"}</span>
                </div>
                <Link to={`/digital/${order.productId}`} className="font-display font-bold text-[15px] text-ink hover:underline leading-snug break-words">
                  {order.product?.title || "Товар удалён"}
                </Link>
                <p className="text-[12px] text-ink-mute mt-1">
                  Куплено: {new Date(order.purchasedAt).toLocaleDateString("ru-RU")} · {order.product?.price} ₽
                </p>
                {order.downloadToken && (
                  <p className={`text-[11px] mt-1 ${order.maxDownloads !== -1 ? "text-amber-600" : "text-green-600"}`}>
                    {order.maxDownloads === -1 
                      ? "∞ Безлимитные скачивания" 
                      : `Скачиваний: ${order.downloadCount} из ${order.maxDownloads}`}
                    {order.downloadExpiresAt && ` · До ${new Date(order.downloadExpiresAt).toLocaleDateString("ru-RU")}`}
                  </p>
                )}
              </div>
              <div className="flex gap-2 flex-wrap items-start w-full sm:w-auto">
                <Btn size="sm" variant="primary" onClick={() => handleDownload(order)}>
                  Скачать
                </Btn>
                <Btn size="sm" variant="outline" onClick={() => handleView(order)} disabled={!order.product?.previewUrl && !order.product?.fileUrl}>
                  Просмотр
                </Btn>
                {(order.product?.type === "prompt" || order.product?.type === "agent") && (
                  <Btn size="sm" variant="outline" onClick={() => handleViewContent(order.productId)}>
                    Открыть доступ
                  </Btn>
                )}
                <Link to={`/digital/${order.productId}`}>
                  <Btn size="sm" variant="ghost">Подробнее</Btn>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
      <FilePreviewModal
        open={previewModalOpen}
        onClose={() => setPreviewModalOpen(false)}
        kind={previewModalKind as any}
        url={previewModalUrl}
      />
    </div>
  );
}
