import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { DigitalProductWizard } from "../components/DigitalProductWizard";
import { useDigitalStore } from "../lib/digital";
import type { DigitalProduct } from "../types/digital";

export function DigitalProductEditorPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const cachedProduct = useDigitalStore((state) => id ? state.products.find((product) => product.id === id) : undefined);
  const upsertLocalProduct = useDigitalStore((state) => state.upsertLocalProduct);
  const [loadError, setLoadError] = useState<{ id: string; message: string } | null>(null);

  useEffect(() => {
    if (!id || cachedProduct) return;
    let active = true;
    fetch(`/api/digital/products/${encodeURIComponent(id)}`, { credentials: "include" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.product) {
          throw new Error(data.error || `product_load_failed_${response.status}`);
        }
        if (active) upsertLocalProduct(data.product as DigitalProduct);
      })
      .catch((error) => {
        console.error("[digital editor] product loading failed", { id, error });
        if (active) setLoadError({ id, message: error instanceof Error ? error.message : "Не удалось загрузить цифровой товар." });
      });
    return () => { active = false; };
  }, [id, cachedProduct, upsertLocalProduct]);

  if (id && !cachedProduct && loadError?.id !== id) return <div className="p-8 text-center text-ink-mute">Загрузка цифрового товара…</div>;
  if (id && loadError?.id === id) return <div role="alert" className="p-8 text-center text-error">{loadError.message}</div>;
  return (
    <DigitalProductWizard
      open={true}
      editId={id || null}
      onClose={() => navigate("/seller/dashboard")}
    />
  );
}
