// Клиент API Quantiform (StartTechPro): dev — vite-proxy на :8787, prod — тот же origin
export interface ApiProfile {
  id: string; email: string; name: string; phone: string;
  role: string; legal_type: string; tier: string; avatar_url: string | null;
}

export interface PublicSellerResponse {
  ok: boolean;
  error?: string;
  seller?: {
    sellerId: string;
    ownerId: string;
    type: string;
    slug: string;
    name: string;
    city: string;
    avatarUrl: string | null;
    description: string;
    legalType: string | null;
    profile: Record<string, any>;
  };
}

async function publicReq<T = any>(path: string): Promise<T> {
  const res = await fetch("/api" + path, {
    method: "GET",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
  });
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("json")) return { ok: false, error: "server" } as T;
  return res.json() as Promise<T>;
}

/* Серверный тариф (§1.3). Infinity сериализуется как строка "Infinity". */
export interface ApiTariff {
  accountId: string;
  legalType: string;
  sellerPlanId: string;
  buyerPlanId: string;
  commissionRate: number | null;
  limits: {
    seller: { maxProducts: number | string; aiCardGens: number | string };
    buyer: { aiGens: number | string; marketOrders: number | string; priceWatches: number | string };
  };
  updatedAt?: string;
}

/* ---------- §1.3: тихое обновление сессии ----------
   Access-кука живёт 15 минут, refresh-кука qf_refresh — 7 дней.
   Любой 401 сначала тихо обновляет сессию и повторяет запрос один раз.
   Однопоточный промис: параллельные 401 ждут один и тот же refresh. */
let refreshInFlight: Promise<boolean> | null = null;
export async function silentRefresh(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const r = await fetch("/api/auth/refresh", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
      return r.ok;
    } catch { return false; }
  })();
  try { return await refreshInFlight; } finally { refreshInFlight = null; }
}

async function authedFetch(path: string, opts: RequestInit = {}): Promise<Response> {
  const doFetch = () => fetch("/api" + path, { credentials: "include", headers: { "Content-Type": "application/json" }, ...opts });
  let res = await doFetch();
  if (res.status === 401) {
    const ok = await silentRefresh();
    if (ok) res = await doFetch();
  }
  return res;
}

async function req<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await authedFetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("json")) return { ok: false, error: "server" } as T;
  return res.json() as Promise<T>;
}
export const api = {
  health: () => req("/health"),
  sellerPublicGet: (slug: string) =>
    publicReq<PublicSellerResponse>(`/seller/public/${encodeURIComponent(slug)}`),
  register: (p: { name: string; email: string; password: string; role?: string; legalType?: string; legalInfo?: { inn?: string; ogrn?: string; kpp?: string; bankDetails?: string }; consents?: { document: string; version: string; timestamp: string }[]; sellerProfile?: Record<string, unknown> }) =>
    req<{ ok: boolean; needConfirm?: boolean; devConfirmUrl?: string; error?: string; message?: string; userId?: string; name?: string; email?: string; role?: string; legal_type?: string }>("/auth/register", { method: "POST", body: JSON.stringify(p) }),
  login: (email: string, password: string) =>
    req<{ ok: boolean; profile?: ApiProfile; tariff?: ApiTariff; error?: string; message?: string }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => req("/auth/logout", { method: "POST" }),
  me: () => req<{ ok: boolean; profile?: ApiProfile; tariff?: ApiTariff; error?: string }>("/auth/me"),
  resend: (email: string) => req("/auth/resend", { method: "POST", body: JSON.stringify({ email }) }),
  updateProfile: (p: { name?: string; phone?: string }) =>
    req<{ ok: boolean; profile?: ApiProfile }>("/profile", { method: "PATCH", body: JSON.stringify(p) }),

  /* Серверный профиль продавца: анкета из регистрации видна в кабинете */
  sellerProfileGet: () =>
    req<{ ok: boolean; profile?: Record<string, any> | null; legal_info?: Record<string, string> | null; error?: string }>("/seller/profile"),
  sellerProfilePatch: (p: Record<string, any>) =>
    req<{ ok: boolean; profile?: Record<string, any>; error?: string }>("/seller/profile", { method: "PATCH", body: JSON.stringify(p) }),

  sellerLegalInfoPatch: (p: {
    inn?: string;
    ogrn?: string;
    kpp?: string;
    bankDetails?: string;
    legalName?: string;
    legalAddress?: string;
  }) =>
    req<{ ok: boolean; legal_info?: Record<string, string>; error?: string }>(
      "/seller/legal-info",
      { method: "PATCH", body: JSON.stringify(p) }
    ),

  sellerProfileCompletePatch: (p: {
    profile?: Record<string, any>;
    legalInfo?: {
      inn?: string;
      ogrn?: string;
      kpp?: string;
      bankDetails?: string;
      legalName?: string;
      legalAddress?: string;
    };
  }) =>
    req<{
      ok: boolean;
      profile?: Record<string, any> | null;
      legal_info?: Record<string, string> | null;
      error?: string;
    }>("/seller/profile/complete", {
      method: "PATCH",
      body: JSON.stringify(p),
    }),

  /* ---------- ТАРИФЫ (ЭТАП 1) ---------- */
  tariff: () => req<{ ok: boolean; tariff?: ApiTariff }>("/tariff"),
  setTariff: (p: { kind: "seller" | "buyer"; planId: string; legalType?: string }) =>
    req<{ ok: boolean; tariff?: ApiTariff; error?: string }>("/tariff/set", { method: "POST", body: JSON.stringify(p) }),
  tariffFees: () => req<{ ok: boolean; fees: Record<string, number>; commissions: Record<string, Record<string, number>> }>("/tariffs/fees"),

  /* ---------- ЛИМИТЫ: серверная проверка/потребление (§1.5) ---------- */
  limitCheck: (action: string, meta?: Record<string, unknown>) =>
    req<{ ok: boolean; allowed?: boolean; limit?: number; used?: number; reason?: string | null }>(
      "/limits/check?action=" + encodeURIComponent(action) + (meta ? "&meta=" + encodeURIComponent(JSON.stringify(meta)) : "")
    ),
  limitConsume: (action: string, meta?: Record<string, unknown>) =>
    req<{ ok: boolean; consumed?: boolean; limit?: number; used?: number; error?: string; reason?: string; offer?: { packId: string; title: string; price: number; slots: number } | null }>(
      "/limits/consume", { method: "POST", body: JSON.stringify({ action, meta: meta || {} }) }),

  /* Подписка продавца: цена и зачёт остатка рассчитываются только сервером. */
  createSellerSubscription: (planId: string, period: "month" | "year", method: "card" | "sbp") =>
    req<{
      ok: boolean;
      quote?: { planId: string; period: string; listPrice: number; amount: number; creditApplied: number };
      payment?: { id: string; amount: number; status: string; confirmation_url?: string | null; provider?: string };
      error?: string;
    }>("/subscriptions/seller/create", {
      method: "POST",
      body: JSON.stringify({ planId, period, method }),
    }),

  /* Разовый пакет сверх лимита с hosted checkout. */
  createOverlimitPack: (packId: string, method: "card" | "sbp") =>
    req<{
      ok: boolean;
      pack?: { id: string; title: string; slots: number; price: number };
      payment?: { id: string; amount: number; status: string; confirmation_url?: string | null; provider?: string };
      error?: string;
    }>("/packs/create", {
      method: "POST",
      body: JSON.stringify({ packId, method }),
    }),

  /* Совместимый маршрут покупки дополнительных слотов. */
  buyLimitPack: (packType: "products" | "generations", quantity = 1, method: "card" | "sbp" = "card") =>
    req<{
      ok: boolean;
      payment?: { id: string; amount: number; status: string; confirmation_url?: string | null; provider?: string };
      newLimit?: number;
      slots?: number;
      receipt?: any;
      error?: string;
    }>("/limits/buy-pack", {
      method: "POST",
      body: JSON.stringify({ packType, quantity, method }),
    }),

  /* ---------- РАЗОВЫЙ ВЗНОС 5/10/15 тыс. ₽ (§1.4) ---------- */
  /* Hosted redirect ЮKassa: карта и СБП обрабатываются на стороне провайдера. */
  createFeePayment: (legalType: string, method: string, planId?: string) =>
    req<{ ok: boolean; payment?: { id: string; amount: number; status: string; confirmation_url?: string | null; provider?: string }; error?: string }>(
      "/payments/registration-fee", { method: "POST", body: JSON.stringify({ legalType, method, planId }) }),
  confirmFeePayment: (id: string) =>
    req<{ ok: boolean; payment?: { id: string; status: string }; receipt?: any; error?: string }>("/payments/" + id + "/confirm", { method: "POST" }),
  failFeePayment: (id: string) =>
    req<{ ok: boolean; payment?: { id: string; status: string }; error?: string }>("/payments/" + id + "/fail", { method: "POST" }),
  feePaymentStatus: (id: string) =>
    req<{
      ok: boolean;
      payment?: {
        id: string;
        status: string;
        amount?: number;
        confirmation_url?: string | null;
        provider?: string;
      };
      receipt?: any;
      error?: string;
    }>("/payments/" + id),
  registrationStatus: (legalType: string) =>
    req<{ ok: boolean; active?: boolean }>("/seller/registration-status", { method: "POST", body: JSON.stringify({ legalType }) }),
  financeLedger: () => req<{ ok: boolean; ledger: any[]; receipts: any[] }>("/finance/ledger"),
};
