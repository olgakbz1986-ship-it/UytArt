import { useEffect, useRef, useState } from "react";
import { useParams, Link, useSearchParams } from "react-router-dom";
import { useAppStore } from "../lib/store";
import type { DigitalProduct } from "../types/digital";
import { Btn } from "../components/ui";
import { ProductViewCore } from "../components/ProductViewCore";

export function DigitalProductView() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const testDriveRef = useRef<HTMLDivElement | null>(null);
  const session = useAppStore((s) => s.session);
  const [product, setProduct] = useState<DigitalProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [purchased, setPurchased] = useState(false);
  const [testDriveResult, setTestDriveResult] = useState<string>("");
  const [testDriveInput, setTestDriveInput] = useState("");
  const [testDriveLoading, setTestDriveLoading] = useState(false);

  useEffect(() => {
    const _fetchTimer = setTimeout(() => {
      if (!id) return;
      setLoading(true);
      fetch(`/api/digital/products/${id}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.product) setProduct(data.product);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    }, 0);
  }, [id]);

  useEffect(() => {
    if (!id || !session?.userId) return;
    fetch("/api/digital/my/purchases")
      .then((r) => r.json())
      .then((data) => {
        if (data.purchases) {
          const found = data.purchases.find((p: any) => p.productId === id);
          setPurchased(!!found);
        }
      })
      .catch(() => {});
  }, [id, session?.userId]);

  const handlePurchase = async () => {
    if (!id) return;
    const res = await fetch(`/api/digital/${id}/purchase`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (res.ok) {
      setPurchased(true);
      alert("Покупка успешна!");
    } else {
      alert("Ошибка покупки");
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
        body: JSON.stringify({ input: testDriveInput }),
      });
      const data = await res.json();
      if (res.ok) {
        setTestDriveResult(data.output || "Тест выполнен");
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

  const isPrompt = product.type === "prompt";
  const isAgent = product.type === "agent";
  const showTestDrive = (isPrompt || isAgent) && !purchased;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
      <Link to="/catalog" className="text-accent-deep hover:text-accent mb-4 inline-block font-semibold transition-colors">← Назад в каталог</Link>

      <ProductViewCore
        name={product.title}
        price={product.price}
        media={product.previewUrl ? [{ type: "image" as const, url: product.previewUrl }] : []}
        description={product.description}
        categoryName={product.type}
        kind="digital"
        digitalMeta={{
          previewUrl: product.previewUrl,
          previewMode: (product as any).previewMode,
          testDriveLimit: product.testDriveLimit,
          version: product.version,
          licenseType: product.licenseType,
        }}
        interactive={true}
        purchased={purchased}
        onPurchase={handlePurchase}
        onDownload={() => window.open(`/api/digital/${id}/download`, "_blank")}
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
