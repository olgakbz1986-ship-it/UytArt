import { useEffect, useRef, useState } from "react";
import { useParams, Link, useSearchParams } from "react-router-dom";
import type { DigitalProduct } from "../types/digital";
import { digitalFormatByType } from "../types/digital";
import { Btn } from "../components/ui";
import { useAppStore } from "../lib/store";
import { ProductViewCore } from "../components/ProductViewCore";

export function DigitalProductView() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const testDriveRef = useRef<HTMLDivElement | null>(null);
  const [product, setProduct] = useState<DigitalProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [purchased, setPurchased] = useState(false);
  const [downloadToken, setDownloadToken] = useState<string | null>(null);
  const [maxDownloads, setMaxDownloads] = useState<number>(-1);
  const [downloadCount, setDownloadCount] = useState<number>(0);
  const [downloadExpiresAt, setDownloadExpiresAt] = useState<number | null>(null);
  const session = useAppStore((s) => s.session);
  const [testDriveResult, setTestDriveResult] = useState<string>("");
  const [testDriveInput, setTestDriveInput] = useState("");
  const [testDriveLoading, setTestDriveLoading] = useState(false);

  useEffect(() => {
    const _fetchTimer = setTimeout(() => {
      if (!id) return;
      setLoading(true);
      fetch(`/api/digital/products/${encodeURIComponent(id)}`, { credentials: "include" })
        .then((r) => r.json())
        .then((data) => {
          if (data.product) {
            setProduct(data.product);
            setPurchased(!!data.hasAccess);
          }
          setLoading(false);
        })
        .catch((error) => {
          console.error("[digital view] product loading failed", { id, error });
          setLoading(false);
        });
    }, 0);
  }, [id]);

  const handlePurchase = async () => {
    if (!id || !product || !session?.userId) {
      alert("Необходимо войти в систему для покупки.");
      return;
    }
    try {
      // 1. Создаём заказ
      const createRes = await fetch(`/api/orders/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          productId: id,
          buyerId: session.userId,
          price: product.price,
          licenseType: product.licenseType,
          deliveryConfig: product.deliveryConfig,
          downloadToken,
          limitInfo,
        }),
      });
      if (!createRes.ok) {
        const err = await createRes.json().catch(() => null);
        throw new Error(`create_failed: ${err?.error || createRes.status}`);
      }
      const { orderId } = await createRes.json();

      // 2. Имитируем оплату (в dev-режиме) — в продакшене здесь webhook от YooKassa
      const confirmRes = await fetch(`/api/orders/confirm-payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ orderId, paymentId: `test_${Date.now()}` }),
      });
      if (!confirmRes.ok) {
        const err = await confirmRes.json().catch(() => null);
        throw new Error(`confirm_failed: ${err?.error || confirmRes.status}`);
      }
      const { downloadToken: token } = await confirmRes.json();

      // 3. Сохраняем данные заказа
      setDownloadToken(token);
      setMaxDownloads(product.deliveryConfig?.maxDownloads ?? -1);
      setDownloadCount(0);
      const lifetime = product.deliveryConfig?.linkLifetime || "lifetime";
      if (lifetime === "24h") setDownloadExpiresAt(Date.now() + 24 * 60 * 60 * 1000);
      else if (lifetime === "7d") setDownloadExpiresAt(Date.now() + 7 * 24 * 60 * 60 * 1000);
      else if (lifetime === "30d") setDownloadExpiresAt(Date.now() + 30 * 24 * 60 * 60 * 1000);
      else setDownloadExpiresAt(null);

      setPurchased(true);
      alert("✓ Покупка оформлена! Токен скачивания получен.");
    } catch (error) {
      console.error("[digital view] purchase failed", { id, error });
      alert(`Не удалось оформить покупку: ${error instanceof Error ? error.message : "unknown"}`);
    }
  };
  const handleDownload = async () => {
    if (!downloadToken) {
      alert("Токен скачивания отсутствует. Сначала оформите покупку.");
      return;
    }
    if (downloadExpiresAt && Date.now() > downloadExpiresAt) {
      alert("Срок действия ссылки истёк.");
      return;
    }
    if (maxDownloads !== -1 && downloadCount >= maxDownloads) {
      alert("Лимит скачиваний исчерпан.");
      return;
    }
    try {
      const response = await fetch(`/api/orders/download/${downloadToken}`, { credentials: "include" });
      if (!response.ok) {
        const err = await response.json().catch(() => null);
        if (err?.error === "link_expired") throw new Error("Срок действия ссылки истёк.");
        if (err?.error === "download_limit_reached") throw new Error("Лимит скачиваний исчерпан.");
        throw new Error(err?.error || "download_failed");
      }
      const data = await response.json();
      if (data.fileUrl) {
        window.location.assign(data.fileUrl);
        setDownloadCount((c) => c + 1);
      }
    } catch (error) {
      console.error("[digital view] download failed", { id, error });
      alert(error instanceof Error ? `Не удалось скачать файл (${error.message}).` : "Не удалось скачать файл.");
    }
  };

  const handleTestDrive = async () => {
    if (!id || !testDriveInput.trim()) return;
    setTestDriveLoading(true);
    setTestDriveResult("");
    try {
      const res = await fetch(`/api/digital/${id}/test-drive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ input: testDriveInput }),
      });
      const data = await res.json();
      if (res.ok) {
        setTestDriveResult(data.result || "Тест выполнен");
      } else {
        setTestDriveResult(`Ошибка: ${data.error || "лимит исчерпан"}`);
      }
    } catch {
      setTestDriveResult("Ошибка сети");
    }
    setTestDriveLoading(false);
  };

  useEffect(() => {
    if (!loading && product && searchParams.get("section") === "test-drive" && testDriveRef.current) {
      testDriveRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      const ta = testDriveRef.current.querySelector("textarea");
      if (ta) setTimeout(() => ta.focus(), 350);
    }
  }, [loading, product, searchParams]);

  if (loading) return <div className="max-w-[1280px] mx-auto px-4 py-16">Загрузка...</div>;
  if (!product) return <div className="max-w-[1280px] mx-auto px-4 py-16">Товар не найден</div>;

  const limitInfo = downloadToken ? {
    maxDownloads,
    downloadCount,
    downloadExpiresAt,
  } : null;

  const showTestDrive = digitalFormatByType[product.type]?.hasTestDrive === true && !purchased;
  const previewMode = product.previewMode || "image";
  const previewType: "image" | "video" | "3d" | "demo" = previewMode === "3d" ? "3d" : previewMode === "demo" ? "demo" : previewMode === "video" ? "video" : "image";

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <Link to="/catalog" className="text-accent-deep hover:text-accent mb-4 inline-block font-semibold transition-colors">← Назад в каталог</Link>

      <ProductViewCore
        name={product.title}
        price={product.price}
        media={product.previewUrl ? [{ type: previewType, url: product.previewUrl }] : []}
        description={product.description}
        categoryName={product.type}
        kind="digital"
        digitalMeta={{
          fileRequired: digitalFormatByType[product.type]?.fileRequired,
          previewUrl: product.previewUrl,
          previewMode,
          testDriveLimit: product.testDriveLimit,
          version: product.version,
          licenseType: product.licenseType,
        }}
        interactive={true}
        purchased={purchased}
        onPurchase={handlePurchase}
        onDownload={handleDownload}
        onTestDrive={() => {
          testDriveRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          const ta = testDriveRef.current?.querySelector("textarea");
          if (ta) setTimeout(() => ta.focus(), 350);
        }}
      />

      {showTestDrive && (
        <div ref={testDriveRef} className="mt-6 p-4 bg-accent-soft border border-accent/30 rounded-lg max-w-[600px]">
          <h3 className="font-bold mb-2">Тест-драйв (бесплатно, {product.testDriveLimit} попытки)</h3>
          <textarea
            value={testDriveInput}
            onChange={(e) => setTestDriveInput(e.target.value)}
            placeholder="Введите запрос для теста..."
            className="w-full p-2 border rounded mb-2"
            rows={3}
          />
          <Btn variant="outline" onClick={handleTestDrive} disabled={testDriveLoading}>
            {testDriveLoading ? "Выполняется..." : "Запустить тест"}
          </Btn>
          {testDriveResult && (
            <div className="mt-2 p-2 bg-white rounded border">
              <strong>Результат:</strong>
              <pre className="whitespace-pre-wrap text-sm">{testDriveResult}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
