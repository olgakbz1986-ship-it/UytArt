import { create } from "zustand";
import { persist } from "zustand/middleware";
import { applyServerTariff } from "./tariff";

export type SellerType = "self_employed" | "ip" | "ooo";
export type UserRole = "buyer" | "seller";

export interface User {
  id: string; name: string; email: string; phone?: string;
  role: UserRole;
  sellerType?: SellerType;
  avatar?: string;
  city?: string;
  birth?: string;
  about?: string;
  region?: string;
  tariff?: string;
}

export interface ActiveSession {
  userId: string;
  role: UserRole;
  sellerType?: SellerType;
  name: string;
  email: string;
  phone?: string;
  region?: string;
  tariff?: string;
  avatar?: string;
}

export interface Address { id: string; label: string; city: string; street: string; zip: string; isDefault?: boolean; }
export interface CartItem { productId: string; qty: number; }
export interface BonusEntry { id: string; date: string; amount: number; reason: string; sellerId?: string; sellerName?: string; }
export type OrderStatus = "paid" | "shipped" | "delivered" | "received";
export interface Order {
  id: string;
  number: string;
  date: string;
  status: OrderStatus;
  items: { productId: string; qty: number; price: number }[];
  total: number;
  delivery: number;
  deliveryMethod: string;
  address: string;
  hasCustom: boolean;
  payMethod: string;
}

/* Реестр согласий (Итерация два, Пункт А) */
export interface ConsentRecord {
  document: string;
  version: string;
  timestamp: string;
}

/* Cookie-баннер с категориями (Итерация два, Пункт Б) */
export interface CookieConsentCategories {
  necessary: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
}
export interface CookieConsent {
  categories: CookieConsentCategories;
  timestamp: string;
}

export const NEXT_STATUS: Record<OrderStatus, OrderStatus> = {
  paid: "shipped",
  shipped: "delivered",
  delivered: "received",
  received: "received",
};

interface AppState {
  accounts: Record<string, User[]>;
  session: ActiveSession | null;
  cart: CartItem[];
  cartEvents: { productId: string; ts: string }[];
  favorites: string[];
  viewerCity: string | null;
  addresses: Address[];
  orders: Order[];
  bonusBalance: number;
  bonusBySeller: Record<string, number>;
  bonusHistory: BonusEntry[];
  consents: ConsentRecord[];
  cookieConsent: CookieConsent | null;

  addConsent: (c: Omit<ConsentRecord, "timestamp"> & { timestamp?: string }) => ConsentRecord;
  setCookieConsent: (categories: Omit<CookieConsentCategories, "necessary"> & { necessary?: true }) => CookieConsent;

  login: (u: User, makeActive?: boolean) => void;
  logout: () => void;
  authRegister: (p: { name: string; email: string; password: string; role?: string; legalType?: string; legalInfo?: { inn?: string; ogrn?: string; kpp?: string; bankDetails?: string }; consents?: ConsentRecord[]; sellerProfile?: Record<string, unknown> }) => Promise<{ ok: boolean; needConfirm?: boolean; devConfirmUrl?: string; error?: string; message?: string; userId?: string; name?: string; email?: string; role?: string; legal_type?: string }>;
  authLogin: (email: string, password: string) => Promise<{ ok: boolean; error?: string; message?: string; role?: string }>;
  restoreSession: () => Promise<void>;
  setActiveAccount: (email: string, role: UserRole, sellerType?: SellerType) => void;
  updateUser: (patch: Partial<User>) => void;
  addToCart: (productId: string, qty?: number) => void;
  setQty: (productId: string, qty: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  toggleFav: (productId: string) => void;
  addAddress: (a: Omit<Address, "id">) => void;
  removeAddress: (id: string) => void;
  placeOrder: (o: Omit<Order, "id" | "number" | "date" | "status">) => Order;
  advanceStatus: (id: string) => void;
  confirmReceipt: (id: string) => void;
  setViewerCity: (c: string | null) => void;
  addBonus: (amount: number, reason: string, sellerId?: string, sellerName?: string) => void;
  spendBonuses: (entries: { sellerId: string; amount: number }[]) => void;
}

import { api } from "./api";
import { silentRefresh } from "./api";

export const useAppStore = create<AppState>()(
  persist(
    (set, _get) => ({
      accounts: {},
      session: null,
      cart: [],
      cartEvents: [],
      favorites: [],
      viewerCity: null,
      addresses: [
        { id: "a1", label: "Дом", city: "Москва", street: "ул. Пятницкая, 18, кв. 47", zip: "115035", isDefault: true },
      ],
      orders: [],
      bonusBalance: 0,
      bonusBySeller: {},
      bonusHistory: [],
      consents: [],
      cookieConsent: null,

      setCookieConsent: (categories) => {
        const rec: CookieConsent = {
          categories: { necessary: true, functional: !!categories.functional, analytics: !!categories.analytics, marketing: !!categories.marketing },
          timestamp: new Date().toISOString(),
        };
        set({ cookieConsent: rec });
        return rec;
      },

      addConsent: (c) => {
        const rec: ConsentRecord = { document: c.document, version: c.version, timestamp: c.timestamp || new Date().toISOString() };
        set((s) => {
          const exists = s.consents.some((x) => x.document === rec.document && x.version === rec.version);
          return exists ? s : { consents: [...s.consents, rec] };
        });
        return rec;
      },

      login: (u, makeActive = true) => set((s) => {
        const emailKey = u.email.toLowerCase();
        const existing = s.accounts[emailKey] || [];
        const existsIdx = existing.findIndex((x) => x.id === u.id);
        let updatedAccounts: Record<string, User[]>;
        if (existsIdx >= 0) {
          updatedAccounts = { ...s.accounts, [emailKey]: [...existing.slice(0, existsIdx), u, ...existing.slice(existsIdx + 1)] };
        } else {
          updatedAccounts = { ...s.accounts, [emailKey]: [...existing, u] };
        }
        let newSession: ActiveSession | null = s.session;
        if (makeActive) {
          newSession = {
            userId: u.id,
            role: u.role,
            sellerType: u.sellerType,
            name: u.name,
            email: u.email,
            phone: u.phone,
            region: u.region,
            tariff: u.tariff,
            avatar: u.avatar,
          };
        }
        return { accounts: updatedAccounts, session: newSession };
      }),

      logout: () => { api.logout().catch(() => {}); set({ session: null }); },

      authRegister: async (p) => api.register(p),
      authLogin: async (email, password) => {
        const r = await api.login(email, password);
        if (!r.ok || !r.profile) return { ok: false, error: r.error, message: r.message };
        const pr = r.profile;
        applyServerTariff(r.tariff);
        /* ИСПРАВЛЕНИЕ «ВЫШЕЛ → ВШЕЛ ПО ТЕМ ЖЕ ДАННЫМ — НЕ ПУСКАЕТ / СБРОС РОЛИ»:
           активный аккаунт выбирается по СЕРВЕРНЫМ данным (role + legal_type),
           а не по угадыванию из локального кэша. sellerType синхронизируется с
           серверным legal_type — самозанятый/ИП/ООО сохраняются после выхода и
           повторного входа. */
        const serverRole: UserRole = pr.role === "seller" ? "seller" : "buyer";
        const serverLegal: SellerType | undefined = (pr.legal_type === "self_employed" || pr.legal_type === "ip" || pr.legal_type === "ooo") ? pr.legal_type : undefined;
        const loginEmailKey = String(pr.email || "").toLowerCase();
        const localList = useAppStore.getState().accounts[loginEmailKey] || [];
        /* локальная запись с тем же id — richest source имени/аватара/города */
        const sameIdLocal = localList.find((a) => a.id === pr.id);
        const fallbackName = pr.name || pr.email.split("@")[0];
        const user: User = {
          id: pr.id,
          name: sameIdLocal?.name || fallbackName,
          email: pr.email,
          phone: pr.phone || sameIdLocal?.phone || "",
          role: serverRole,
          sellerType: serverRole === "seller" ? (serverLegal || sameIdLocal?.sellerType) : undefined,
          avatar: sameIdLocal?.avatar ?? undefined,
          city: sameIdLocal?.city,
          birth: sameIdLocal?.birth,
          about: sameIdLocal?.about,
          region: sameIdLocal?.region,
          tariff: sameIdLocal?.tariff,
        } as User;
        /* нормализуем хранилище под единым серверным id (чистим дубликаты
           вида "seller-<timestamp>" без password_hash, накопленные старыми
           версиями мастера регистрации) и сразу делаем аккаунт активным. */
        if (serverRole === "seller") {
          try {
            const sr = await fetch("/api/shops", { credentials: "include" }).then((x) => x.json());
            const sarr: any[] = Array.isArray(sr) ? sr : ((sr && (sr.shops || sr.items)) || []);
            const shopRec = sarr.find((x) => String(x.id) === String(pr.id) || String(x.owner_id || x.user_id || x.userId || "") === String(pr.id));
            if (shopRec && shopRec.name) user.name = String(shopRec.name);
          } catch { /* оставляем имя из профиля */ }
        }
        useAppStore.getState().login(user, true);
        return { ok: true, role: serverRole } as { ok: true; role: string };
      },
      restoreSession: async () => {
        try {
          let r = await api.me();
          /* Access-кука истекла: тихий refresh (живёт 7 дней) и один повтор /me.
             Не удался — честный «гость», сервер остаётся источником правды. */
          if (!r.ok) {
            const refreshed = await silentRefresh();
            if (refreshed) r = await api.me();
          }
          if (r.ok && r.profile) {
            const pr = r.profile;
            applyServerTariff(r.tariff);
            /* те же правила, что и в authLogin: роль и юридический статус —
               с сервера; локальные поля дообогащают профиль. */
            const serverRole: UserRole = pr.role === "seller" ? "seller" : "buyer";
            const serverLegal: SellerType | undefined = (pr.legal_type === "self_employed" || pr.legal_type === "ip" || pr.legal_type === "ooo") ? pr.legal_type : undefined;
            const rsEmailKey = String(pr.email || "").toLowerCase();
            const rsLocal = (useAppStore.getState().accounts[rsEmailKey] || []).find((a) => a.id === pr.id);
            let rsName = rsLocal?.name || pr.name || pr.email.split("@")[0];
            if (serverRole === "seller") {
              try {
                const rr = await fetch("/api/shops", { credentials: "include" }).then((x) => x.json());
                const arr2: any[] = Array.isArray(rr) ? rr : ((rr && (rr.shops || rr.items)) || []);
                const shop2 = arr2.find((x) => String(x.id) === String(pr.id) || String(x.owner_id || x.user_id || x.userId || "") === String(pr.id));
                if (shop2 && shop2.name) rsName = String(shop2.name);
              } catch { /* оставляем имя из профиля */ }
            }
            useAppStore.getState().login({
              id: pr.id,
              name: rsName,
              email: pr.email,
              phone: pr.phone || rsLocal?.phone || "",
              role: serverRole,
              sellerType: serverRole === "seller" ? (serverLegal || rsLocal?.sellerType) : undefined,
              avatar: rsLocal?.avatar ?? undefined,
              city: rsLocal?.city,
              birth: rsLocal?.birth,
              about: rsLocal?.about,
              region: rsLocal?.region,
              tariff: rsLocal?.tariff,
            } as User, true);
          }
          else if (r && r.ok === false && r.error === "no_session") {
            /* Сервер — единственный источник правды о сессии.
               Ответ «гость» сбрасывает фантомный стейт из localStorage. */
            useAppStore.setState({ session: null } as any);
          }
        } catch { /* сервер недоступен */ }
        try {
          const m = await fetch("/api/admin/me", { credentials: "include" }).then((x) => x.json());
          if (m && m.ok && m.profile) {
            (window as any).__QF_ADMIN__ = m.profile;
            if (location.hash.startsWith("#/admin")) { /* уже в кабинете */ }
          }
        } catch { /* нет сервера — демо */ }
      },

      setActiveAccount: (email, role, sellerType) => set((s) => {
        const emailKey = email.toLowerCase();
        const list = s.accounts[emailKey] || [];
        const found = list.find((u) => u.role === role && (!sellerType || u.sellerType === sellerType));
        if (!found) return s;
        return {
          session: {
            userId: found.id,
            role: found.role,
            sellerType: found.sellerType,
            name: found.name,
            email: found.email,
            phone: found.phone,
            region: found.region,
            tariff: found.tariff,
            avatar: found.avatar,
          },
        };
      }),

      updateUser: (patch) => set((s) => {
        if (!s.session) return s;
        const emailKey = s.session.email.toLowerCase();
        const list = s.accounts[emailKey] || [];
        const idx = list.findIndex((u) => u.id === s.session!.userId);
        if (idx < 0) return s;
        const updatedUser = { ...list[idx], ...patch };
        const updatedList = [...list];
        updatedList[idx] = updatedUser;
        return {
          accounts: { ...s.accounts, [emailKey]: updatedList },
          session: { ...s.session, ...patch },
        };
      }),

      addToCart: (productId, qty = 1) =>
        set((s) => {
          const ex = s.cart.find((c) => c.productId === productId);
          const cartEvents = [...s.cartEvents.slice(-499), { productId, ts: new Date().toISOString() }];
          return ex
            ? { cart: s.cart.map((c) => (c.productId === productId ? { ...c, qty: c.qty + qty } : c)), cartEvents }
            : { cart: [...s.cart, { productId, qty }], cartEvents };
        }),
      setQty: (productId, qty) =>
        set((s) => ({
          cart: qty <= 0 ? s.cart.filter((c) => c.productId !== productId) : s.cart.map((c) => (c.productId === productId ? { ...c, qty } : c)),
        })),
      removeFromCart: (productId) => set((s) => ({ cart: s.cart.filter((c) => c.productId !== productId) })),
      clearCart: () => set({ cart: [] }),

      toggleFav: (productId) =>
        set((s) => ({
          favorites: s.favorites.includes(productId) ? s.favorites.filter((f) => f !== productId) : [...s.favorites, productId],
        })),

      setViewerCity: (c) => set({ viewerCity: c }),
      addAddress: (a) => set((s) => ({ addresses: [...s.addresses, { ...a, id: "a" + Date.now() }] })),
      removeAddress: (id) => set((s) => ({ addresses: s.addresses.filter((a) => a.id !== id) })),

      placeOrder: (o) => {
        const order: Order = {
          ...o,
          id: "ord-" + Date.now(),
          number: "UYA-" + Math.floor(1000 + Math.random() * 9000),
          date: new Date().toISOString(),
          status: "paid",
        };
        set((s) => ({ orders: [order, ...s.orders] }));
        return order;
      },
      advanceStatus: (id) =>
        set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, status: NEXT_STATUS[o.status] } : o)) })),
      confirmReceipt: (id) => set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, status: "received" } : o)) })),

      addBonus: (amount, reason, sellerId, sellerName) =>
        set((s) => ({
          bonusBalance: s.bonusBalance + amount,
          bonusBySeller: sellerId && amount > 0 ? { ...s.bonusBySeller, [sellerId]: (s.bonusBySeller[sellerId] || 0) + amount } : s.bonusBySeller,
          bonusHistory: [{ id: "b-" + Date.now(), date: new Date().toISOString(), amount, reason, sellerId, sellerName }, ...s.bonusHistory],
        })),
      spendBonuses: (entries) =>
        set((s) => {
          const bySeller = { ...s.bonusBySeller };
          let total = 0;
          entries.forEach((e) => { bySeller[e.sellerId] = Math.max(0, (bySeller[e.sellerId] || 0) - e.amount); total += e.amount; });
          return {
            bonusBalance: Math.max(0, s.bonusBalance - total),
            bonusBySeller: bySeller,
            bonusHistory: [{ id: "b-" + Date.now(), date: new Date().toISOString(), amount: -total, reason: "Списание бонусов при оплате заказа" }, ...s.bonusHistory],
          };
        }),
    }),
    { name: "uyutart-app-v3" }
  )
);
