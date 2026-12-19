import { useEffect } from "react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Trash2, Minus, Plus, ShoppingBag, ShieldCheck, CreditCard, Smartphone, Wallet, CheckCircle2 } from "lucide-react";
import { fmt } from "../data/seed";
import { useMarketProducts } from "../lib/market";
import { useAppStore } from "../lib/store";
import { useSubStore, buyerLimits } from "../lib/subscriptions";
import { Badge, Btn, ProductImg } from "../components/ui";
import { DeliveryPicker, type DeliverySelection } from "../components/DeliveryPicker";

const DELIVERY = [
  { id: "sdek", label: "СДЭК до пункта выдачи", price: 350, days: "2–5 дней" },
  { id: "sdek-courier", label: "СДЭК курьером", price: 500, days: "1–3 дня" },
  { id: "post", label: "Почта России", price: 200, days: "5–14 дней" },
  { id: "boxberry", label: "Boxberry", price: 300, days: "3–7 дней" },
];

/* Письменная информация о порядке и сроках возврата (Итерация два, Пункт В) */
export const RETURN_NOTICE_TEXT =
  "Товар надлежащего качества подлежит возврату в течение 7 дней с момента передачи; " +
  "изделие на заказ надлежащего качества возврату не подлежит; " +
  "при обнаружении недостатков действуют статьи 18–29 Закона о защите прав потребителей; " +
  "порядок заявки описан в политике возвратов";

function ReturnNoticeBlock() {
  return (
    <div className="bg-cream border border-line rounded-[10px] px-4 py-3">
      <p className="text-[12.5px] font-bold text-ink mb-1">Порядок и сроки возврата</p>
      <p className="text-[12px] text-ink-soft leading-relaxed">
        {RETURN_NOTICE_TEXT}.{" "}
        <Link to="/legal/return_policy" className="font-bold text-accent-deep underline">Политика возвратов</Link>
      </p>
    </div>
  );
}

export function CartPage() {
  const cart = useAppStore((s) => s.cart);
  const setQty = useAppStore((s) => s.setQty);
  const removeFromCart = useAppStore((s) => s.removeFromCart);
  const bonusBalance = useAppStore((s) => s.bonusBalance);
  const accountId = useAppStore((s) => s.session?.userId || "guest");
  const buyerPlan = useSubStore((s) => s.getBuyerPlan(accountId));
  const lim = buyerLimits(buyerPlan);

  const market = useMarketProducts();
  const rows = cart.map((c) => ({ ...c, p: market.find((x) => x.id === c.productId) })).filter((r) => r.p);
  const subtotal = rows.reduce((s, r) => s + (r.p!.price * r.qty), 0);
  const discount = Math.round((subtotal * lim.discountPct) / 100);
  const hasCustom = rows.some((r) => r.p!.is_non_returnable);

  if (rows.length === 0) {
    return (
      <div className="max-w-[700px] mx-auto px-4 py-24 text-center">
        <p className="text-[56px] mb-3">🛒</p>
        <h1 className="font-display font-bold text-[28px] text-ink mb-2">Корзина пуста</h1>
        <p className="text-[14px] text-ink-soft mb-7">Добавьте что-нибудь из каталога.</p>
        <Link to="/catalog" className="inline-flex items-center justify-center h-[52px] px-7 rounded-[10px] bg-dark text-cream text-[15px] font-semibold hover:bg-dark-deep transition-colors">В каталог</Link>
      </div>
    );
  }

  return (
    <div className="max-w-[980px] mx-auto px-4 sm:px-6 py-10">
      <h1 className="font-display font-bold text-[clamp(26px,3vw,34px)] text-ink mb-7">Корзина</h1>
      <div className="space-y-3.5">
        {rows.map((r) => (
          <div key={r.productId} className="qf-glow-hover bg-surface rounded-2xl shadow-card p-4 flex items-center gap-3 sm:gap-4">
            <Link to={`/product/${r.p!.slug}`} className="w-[64px] h-[56px] xs:w-[84px] xs:h-[72px] rounded-[10px] overflow-hidden shrink-0 group">
              <ProductImg p={r.p!} />
            </Link>
            <div className="flex-1 min-w-0">
              <Link to={`/product/${r.p!.slug}`} className="text-[14px] font-semibold text-ink hover:text-accent-deep transition-colors line-clamp-1">{r.p!.name}</Link>
              <p className="text-[12px] text-ink-mute mt-0.5">{fmt(r.p!.price)}</p>
              {r.p!.is_non_returnable && <Badge tone="error" className="mt-1.5">На заказ · без возврата</Badge>}
            </div>
            <div className="flex items-center border border-line rounded-[10px] bg-surface overflow-hidden shrink-0">
              <button onClick={() => setQty(r.productId, r.qty - 1)} aria-label="Меньше" className="w-11 h-11 flex items-center justify-center text-ink-soft active:bg-line-soft cursor-pointer transition-colors"><Minus size={14} /></button>
              <span className="w-9 text-center font-bold text-[14px] text-ink">{r.qty}</span>
              <button onClick={() => setQty(r.productId, r.qty + 1)} aria-label="Больше" className="w-11 h-11 flex items-center justify-center text-ink-soft active:bg-line-soft cursor-pointer transition-colors"><Plus size={14} /></button>
            </div>
            <span className="hidden xs:block font-display font-bold text-[16px] text-ink w-[90px] text-right shrink-0">{fmt(r.p!.price * r.qty)}</span>
            <button onClick={() => removeFromCart(r.productId)} aria-label="Удалить" className="w-11 h-11 rounded-[10px] flex items-center justify-center text-ink-mute active:text-error active:bg-error-soft cursor-pointer transition-colors shrink-0"><Trash2 size={16} /></button>
          </div>
        ))}
      </div>

      <div className="qf-glow-hover mt-7 bg-surface rounded-2xl shadow-card p-6 md:max-w-[420px] md:ml-auto">
        {lim.discountPct > 0 && discount > 0 && (
          <p className="flex justify-between text-[13.5px] mb-2 text-[#4d7327] font-semibold">
            <span>Скидка тарифа {lim.discountPct}%</span><span>−{fmt(discount)}</span>
          </p>
        )}
        <p className="flex justify-between text-[14px] mb-1"><span className="text-ink-soft">Товары</span><span className="font-bold">{fmt(subtotal)}</span></p>
        <div className="border-t border-line-soft pt-3 mt-3 flex justify-between items-center">
          <span className="font-bold">Итого</span>
          <span className="font-display font-extrabold text-[26px] text-ink">{fmt(subtotal - discount)}</span>
        </div>
        {bonusBalance > 0 && <p className="text-[12px] text-ink-mute mt-2">Доступно {bonusBalance} бонусов — списываются при оплате только в магазинах, где вы их заработали</p>}
        {hasCustom && (
          <p className="text-[12px] text-error font-semibold mt-3">В корзине есть товар на заказ — он не подлежит возврату.</p>
        )}
        <Link to="/checkout" className="hidden md:flex mt-4 w-full h-[52px] rounded-[10px] bg-accent text-ink font-semibold hover:bg-accent-deep hover:text-cream transition-colors items-center justify-center gap-2">
          <ShoppingBag size={18} /> Оформить заказ
        </Link>
      </div>

      <div className="md:hidden fixed bottom-0 left-0 right-0 z-[80] bg-cream/95 backdrop-blur-md border-t border-line px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] shadow-lift">
        <div className="flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-ink-mute font-bold">Итого</p>
            <p className="font-display font-extrabold text-[20px] text-ink leading-tight">{fmt(subtotal - discount)}</p>
          </div>
          <Link to="/checkout" className="flex-1 h-12 rounded-[10px] bg-accent text-ink font-semibold active:bg-accent-deep active:text-cream transition-colors flex items-center justify-center gap-2">
            <ShoppingBag size={18} /> Оформить заказ
          </Link>
        </div>
      </div>
      <div className="md:hidden h-[92px]" aria-hidden="true" />
    </div>
  );
}

/* ============================================================
   Одностраничный чекаут: адрес + доставка + оплата + юр. согласия
   ============================================================ */
export function CheckoutPage() {
  const cart = useAppStore((s) => s.cart);
  const addresses = useAppStore((s) => s.addresses);
  const placeOrder = useAppStore((s) => s.placeOrder);
  const clearCart = useAppStore((s) => s.clearCart);
  const bonusBalance = useAppStore((s) => s.bonusBalance);
  const bonusBySeller = useAppStore((s) => s.bonusBySeller);
  const spendBonuses = useAppStore((s) => s.spendBonuses);
  const addBonus = useAppStore((s) => s.addBonus);
  const accountId2 = useAppStore((s) => s.session?.userId || "guest");
  const buyerPlan2 = useSubStore((s) => s.getBuyerPlan(accountId2));
  const lim = buyerLimits(buyerPlan2);
  const nav = useNavigate();
  const sess = useAppStore((s) => s.session);
  useEffect(() => { if (!sess) nav("/auth"); }, [sess, nav]);

  const [addrId, setAddrId] = useState(addresses[0]?.id || "");
  const [deliverySel, setDeliverySel] = useState<DeliverySelection>(() => {
    const d = DELIVERY[0];
    return { method: "pvz", deliveryId: d.id, label: d.label, price: d.price, days: d.days, carrier: "СДЭК", point: null };
  });
  const [pay, setPay] = useState("card");
  const [useBonuses, setUseBonuses] = useState(false);
  const [agreeTos, setAgreeTos] = useState(false);
  const [agreeEscrow, setAgreeEscrow] = useState(false);
  const [agreeCustom, setAgreeCustom] = useState(false);
  const [err, setErr] = useState("");
  /* Форма заявки на доставку/установку */
  const [buyerPhone, setBuyerPhone] = useState("");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [deliveryComment, setDeliveryComment] = useState("");
  const [_deliveryLoading, setDeliveryLoading] = useState(false);

  const [done, setDone] = useState<string | null>(null);

  const market = useMarketProducts();

  const rows = cart.map((c) => ({ ...c, p: market.find((x) => x.id === c.productId) })).filter((r) => r.p);
  const subtotal = rows.reduce((s, r) => s + (r.p!.price * r.qty), 0);
  const discount = Math.round((subtotal * lim.discountPct) / 100);
  const delivery = { price: deliverySel.price, label: deliverySel.label + (deliverySel.slot ? " · " + deliverySel.slot : "") };
  const perSeller: Record<string, number> = {};
  rows.forEach((r) => { const sid = r.productId.startsWith("sp-") ? "self-shop" : (r.p!.vendorId || "v1"); perSeller[sid] = (perSeller[sid] || 0) + r.p!.price * r.qty; });
  const usableBonuses = Object.entries(perSeller).reduce((s, [sid, sub]) => s + Math.min(bonusBySeller[sid] || 0, Math.round(sub * 0.3)), 0);
  const bonusDiscount = useBonuses ? Math.min(usableBonuses, Math.round((subtotal - discount) * 0.3)) : 0;
  const total = subtotal - discount + delivery.price - bonusDiscount;
  const hasCustom = rows.some((r) => r.p!.is_non_returnable);
  const addr = addresses.find((a) => a.id === addrId);

  const submit = () => {
    if (!addr) { setErr("Выберите адрес доставки."); return; }
    const needsDelivery = rows.some((r) => (r.p as any)?.deliverySettings?.hasInstallation || deliverySel.method !== "post");
    if (needsDelivery && !buyerPhone.trim()) { setErr("Укажите телефон для связи с курьером/установщиком."); return; }
    if ((deliverySel.method === "pvz" || deliverySel.method === "post") && !deliverySel.point) { setErr("Выберите пункт выдачи или отделение почты."); return; }
    const finalAddress = deliverySel.point ? deliverySel.point.name + " · " + deliverySel.point.address : addr.city + ", " + addr.street;
    if (!agreeTos || !agreeEscrow) { setErr("Примите Оферту и Регламент безопасной сделки."); return; }
    if (hasCustom && !agreeCustom) { setErr("Подтвердите, что товар на заказ не подлежит возврату."); return; }
    const order = placeOrder({
      items: rows.map((r) => ({ productId: r.productId, qty: r.qty, price: r.p!.price })),
      total,
      delivery: delivery.price,
      deliveryMethod: delivery.label + (deliverySel.point ? " · " + deliverySel.point.name : ""),
      address: finalAddress,
      hasCustom,
      payMethod: pay === "card" ? "Банковская карта (ЮKassa)" : pay === "sbp" ? "СБП" : "Электронный кошелёк",
    });
    if (bonusDiscount > 0) {
      let left = bonusDiscount;
      const entries: { sellerId: string; amount: number }[] = [];
      for (const [sid, sub] of Object.entries(perSeller)) {
        if (left <= 0) break;
        const take = Math.min(bonusBySeller[sid] || 0, Math.round(sub * 0.3), left);
        if (take > 0) { entries.push({ sellerId: sid, amount: take }); left -= take; }
      }
      spendBonuses(entries);
    }
    addBonus(50, "Кэшбэк за заказ");
    clearCart();
    
    /* Отправляем заявку на доставку/установку, если есть товары с installation */
    const itemsWithInstallation = rows.filter((r) => (r.p as any)?.deliverySettings?.hasInstallation);
    if (itemsWithInstallation.length > 0 && buyerPhone) {
      setDeliveryLoading(true);
      const shopId = itemsWithInstallation[0].p?.ownerId || "self-shop";
      const itemsSummary = itemsWithInstallation.map((r) => r.p!.name).join(", ");
      const totalPrice = itemsWithInstallation.reduce((s, r) => s + r.p!.price * r.qty, 0);
      
      fetch("/api/delivery-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          shopId,
          orderId: order.id,
          buyerName: sess?.name || "Покупатель",
          buyerPhone,
          buyerAddress: finalAddress,
          requestedDate: deliveryDate || new Date().toISOString().split('T')[0],
          itemsSummary,
          totalPrice,
          comment: deliveryComment,
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.ok) {
            console.log("✅ Заявка на доставку создана:", data.request.id);
          } else {
            console.error("❌ Ошибка создания заявки:", data.error);
          }
        })
        .catch((e) => console.error("Ошибка сети при создании заявки:", e))
        .finally(() => setDeliveryLoading(false));
    }

    setDone(order.number);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (done) {
    return (
      <div className="max-w-[640px] mx-auto px-4 py-24 text-center fade-up">
        <span className="inline-flex w-20 h-20 rounded-full bg-success-soft text-success items-center justify-center mb-6"><CheckCircle2 size={42} /></span>
        <h1 className="font-display font-bold text-[30px] text-ink mb-3">Заказ {done} оформлен</h1>
        <p className="text-[14.5px] text-ink-soft leading-relaxed max-w-md mx-auto mb-6">
          Деньги зарезервированы на транзитном счёте (безопасная сделка). Мастер получит их после отправки.
          Чек по 54-ФЗ придёт на email.
        </p>

        {/* Письменная информация о порядке и сроках возврата (Пункт В) */}
        <div className="max-w-md mx-auto mb-8 text-left">
          <ReturnNoticeBlock />
        </div>

        <div className="flex gap-3 justify-center flex-wrap">
          <Link to="/profile" className="h-[52px] px-7 rounded-[10px] bg-dark text-cream text-[15px] font-semibold hover:bg-dark-deep transition-colors flex items-center">Мои заказы</Link>
          <Link to="/catalog" className="h-[52px] px-7 rounded-[10px] border border-line bg-surface text-[15px] font-semibold hover:bg-cream transition-colors flex items-center">В каталог</Link>
        </div>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="max-w-[700px] mx-auto px-4 py-24 text-center">
        <p className="text-[56px] mb-3">🛒</p>
        <h1 className="font-display font-bold text-[28px] text-ink mb-2">Оформлять пока нечего</h1>
        <Link to="/catalog" className="text-[14px] font-bold text-accent-deep hover:text-accent transition-colors">В каталог →</Link>
      </div>
    );
  }

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-10">
      <h1 className="font-display font-bold text-[clamp(26px,3vw,34px)] text-ink mb-7">Оформление заказа</h1>
      <div className="grid lg:grid-cols-[1fr_380px] gap-8 items-start">
        <div className="space-y-6">
          {/* адрес */}
          <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-6">
            <h2 className="font-display font-bold text-[18px] text-ink mb-4">1. Адрес доставки</h2>
            <div className="space-y-2.5">
              {addresses.map((a) => (
                <label key={a.id} className={`flex items-center gap-3 border rounded-[10px] px-4 py-3 cursor-pointer transition-colors ${addrId === a.id ? "border-dark bg-cream" : "border-line hover:border-ink-mute"}`}>
                  <input type="radio" name="addr" checked={addrId === a.id} onChange={() => setAddrId(a.id)} />
                  <span className="flex-1">
                    <span className="block text-[13.5px] font-semibold text-ink">{a.label}</span>
                    <span className="block text-[12px] text-ink-mute">{a.city}, {a.street} · {a.zip}</span>
                  </span>
                </label>
              ))}
            </div>
            <Link to="/profile" className="inline-block mt-3 text-[13px] font-bold text-accent-deep hover:text-accent underline">Добавить адрес</Link>
          </div>

          {/* доставка */}
          <DeliveryPicker
            value={deliverySel}
            onChange={setDeliverySel}
            city={addr?.city}
            address={addr ? addr.city + ", " + addr.street : undefined}
          />

          {/* оплата */}
          <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-6">
            <h2 className="font-display font-bold text-[18px] text-ink mb-4">3. Оплата</h2>
            <div className="grid sm:grid-cols-3 gap-2.5">
              {([["card", "Карта (ЮKassa)", CreditCard], ["sbp", "СБП", Smartphone], ["wallet", "Кошелёк", Wallet]] as const).map(([id, label, Ic]) => (
                <label key={id} className={`flex items-center gap-2.5 border rounded-[10px] px-4 py-3 cursor-pointer transition-colors ${pay === id ? "border-dark bg-cream" : "border-line hover:border-ink-mute"}`}>
                  <input type="radio" name="pay" checked={pay === id} onChange={() => setPay(id)} />
                  <Ic size={17} className="text-accent-deep" />
                  <span className="text-[13px] font-semibold text-ink">{label}</span>
                </label>
              ))}
            </div>
            <p className="flex items-center gap-2 text-[12px] text-ink-mute mt-4"><ShieldCheck size={14} className="text-success" /> Безопасная сделка: деньги уходят мастеру только после отправки.</p>
          </div>

          
          {/* Телефон для доставки */}
          <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-6">
            <h2 className="font-display font-bold text-[18px] text-ink mb-4">3. Контакт для доставки</h2>
            <p className="text-[12px] text-ink-mute mb-3">Обязательно для связи с курьером или установщиком</p>
            <input 
              type="tel" 
              value={buyerPhone} 
              onChange={(e) => setBuyerPhone(e.target.value)} 
              placeholder="+7 (___) ___-__-__"
              className="w-full h-[48px] px-4 rounded-lg border border-line bg-surface text-[14px] text-ink placeholder:text-ink-mute focus:outline-none focus:border-dark focus:ring-1 focus:ring-dark transition-all"
            />
            {rows.some((r) => (r.p as any)?.deliverySettings?.hasInstallation) && !buyerPhone && (
              <p className="text-[12px] text-warning mt-2 flex items-center gap-1">⚠️ Для товаров с установкой телефон обязателен</p>
            )}
          </div>

          {/* Предупреждение о комплектующих */}
          {rows.some((r) => (r.p as any)?.itemsSummary?.includes("добор") || (r.p as any)?.itemsSummary?.includes("наличник")) && (
            <div className="bg-cream border border-accent/30 rounded-2xl p-4 flex items-start gap-3">
              <span className="text-[20px]">📦</span>
              <div>
                <p className="text-[13px] font-bold text-ink mb-1">Внимание: комплектующие</p>
                <p className="text-[12px] text-ink-soft">В вашей корзине есть товары, требующие доборов или наличников. Убедитесь, что они добавлены в заказ, или уточните у продавца в чате.</p>
              </div>
            </div>
          )}

          {/* юр. согласия */}
          <div className="qf-glow-hover bg-surface rounded-2xl shadow-card p-6 space-y-3">
            <h2 className="font-display font-bold text-[18px] text-ink mb-2">4. Согласия</h2>
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input type="checkbox" checked={agreeTos} onChange={(e) => setAgreeTos(e.target.checked)} className="mt-0.5" />
              <span className="text-[13px] text-ink-soft leading-relaxed">Принимаю условия <Link to="/legal/buyer_tos" className="font-bold text-accent-deep underline">Оферты</Link> и <Link to="/legal/privacy" className="font-bold text-accent-deep underline">Политики конфиденциальности</Link> <span className="text-error">*</span></span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input type="checkbox" checked={agreeEscrow} onChange={(e) => setAgreeEscrow(e.target.checked)} className="mt-0.5" />
              <span className="text-[13px] text-ink-soft leading-relaxed">Принимаю <Link to="/legal/escrow_rules" className="font-bold text-accent-deep underline">Регламент «Безопасной сделки»</Link> <span className="text-error">*</span></span>
            </label>
            {hasCustom && (
              <div className="bg-error-soft border border-error/30 rounded-[10px] px-4 py-3 fade-up">
                <p className="text-[12.5px] text-ink font-semibold mb-2">В заказе есть товар на заказ (custom-made). Он изготавливается по индивидуальным параметрам и возврату не подлежит (абз. 4 п. 4 ст. 26.1 ЗоЗПП).</p>
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input type="checkbox" checked={agreeCustom} onChange={(e) => setAgreeCustom(e.target.checked)} className="mt-0.5" />
                  <span className="text-[13px] text-ink font-bold">Понимаю, что товар на заказ не подлежит возврату <span className="text-error">*</span></span>
                </label>
              </div>
            )}
            {/* Письменная информация о порядке и сроках возврата (Пункт В) */}
            <ReturnNoticeBlock />
          </div>
        </div>

        {/* итог */}
        <aside className="qf-glow-hover bg-surface rounded-2xl shadow-card p-6 sticky top-24">
          <h2 className="font-display font-bold text-[18px] text-ink mb-4">Ваш заказ</h2>
          <div className="space-y-2.5 text-[14px]">
            {rows.map((r) => (
              <p key={r.productId} className="flex justify-between gap-3 text-[13px]">
                <span className="text-ink-soft line-clamp-1">{r.p!.name} × {r.qty}</span>
                <span className="font-bold shrink-0">{fmt(r.p!.price * r.qty)}</span>
              </p>
            ))}
            <div className="border-t border-line-soft pt-3 mt-3 space-y-1.5">
              {discount > 0 && <p className="flex justify-between text-[#4d7327] font-semibold text-[13px]"><span>Скидка тарифа {lim.discountPct}%</span><span>−{fmt(discount)}</span></p>}
              <p className="flex justify-between"><span className="text-ink-soft">Доставка</span><span className="font-bold">{fmt(delivery.price)}</span></p>
              {bonusDiscount > 0 && <p className="flex justify-between text-[#4d7327] font-semibold text-[13px]"><span>Бонусы</span><span>−{fmt(bonusDiscount)}</span></p>}
            </div>
            <div className="border-t border-line-soft pt-3 mt-3 flex justify-between items-center">
              <span className="font-bold">Итого</span>
              <span className="font-display font-extrabold text-[26px] text-ink">{fmt(total)}</span>
            </div>
          </div>
          {bonusBalance > 0 && (
            <label className="flex items-center justify-between mt-4 cursor-pointer select-none">
              <span className="text-[12.5px] font-semibold text-ink-soft">Списать бонусы ({usableBonuses}) — только в магазинах, где заработали</span>
              <input type="checkbox" checked={useBonuses} onChange={(e) => setUseBonuses(e.target.checked)} />
            </label>
          )}
          {err && <p className="text-[12.5px] font-semibold text-error mt-3">{err}</p>}
          
          {/* Блок заявки на доставку/установку */}
          {rows.some((r) => (r.p as any)?.deliverySettings?.hasInstallation) && (
            <div className="mt-6 p-4 rounded-xl border-2 border-accent/30 bg-accent/5">
              <h3 className="font-bold text-[15px] text-ink mb-3 flex items-center gap-2">
                🚚 Заявка на доставку и установку
              </h3>
              
              <div className="space-y-3">
                <div>
                  <label className="block text-[12px] font-bold text-ink-mute mb-1">
                    Телефон для связи * (обязательно)
                  </label>
                  <input
                    type="tel"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    placeholder="+7 (___) ___-__-__"
                    className="w-full px-3 py-2 rounded-lg border border-line bg-white text-[13px] focus:outline-none focus:border-accent"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-bold text-ink-mute mb-1">
                    Желаемая дата доставки/установки
                  </label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    min={new Date().toISOString().split('T')[0]}
                    className="w-full px-3 py-2 rounded-lg border border-line bg-white text-[13px] focus:outline-none focus:border-accent"
                  />
                  <p className="text-[11px] text-ink-mute mt-1">
                    Продавец подтвердит точную дату после получения заявки
                  </p>
                </div>

                <div>
                  <label className="block text-[12px] font-bold text-ink-mute mb-1">
                    Комментарий (необязательно)
                  </label>
                  <textarea
                    value={deliveryComment}
                    onChange={(e) => setDeliveryComment(e.target.value)}
                    placeholder="Домофон не работает, 3 этаж, лифт есть..."
                    rows={2}
                    className="w-full px-3 py-2 rounded-lg border border-line bg-white text-[13px] focus:outline-none focus:border-accent resize-none"
                  />
                </div>
              </div>
            </div>
          )}

          <Btn size="lg" className="w-full mt-4" onClick={submit}><CreditCard size={18} /> Оплатить {fmt(total)}</Btn>
          <p className="text-[11px] text-ink-mute text-center mt-3">Чеки по 54-ФЗ · возврат 7 дней (кроме custom-made)</p>
        </aside>
      </div>
    </div>
  );
}
