import { create } from "zustand";
import { validateINN } from "./inn";
import { persist } from "zustand/middleware";
import { api } from "./api";
import { applyServerTariff } from "./tariff";
/* Единое тарифное ядро (shared/tariffs/core.mjs) — единственный источник
   истинных числовых таблиц комиссий/цен/взносов для клиента и сервера. */
import * as core from "../../shared/tariffs/core.mjs";

/* ============================================================
   Раздельные регистрации продавцов: самозанятый / ИП / ООО
   ============================================================ */

export type SellerLegalType = "self_employed" | "ip" | "ooo";

export interface DocReq { key: string; name: string; note: string; }
export interface SellerTypeInfo {
  type: SellerLegalType;
  short: string;
  label: string;
  fee: number;
  commission: number;
  docs: DocReq[];
}

export const SELLER_TYPES: SellerTypeInfo[] = [
  {
    type: "self_employed", short: "Самозанятый", label: "Самозанятые (НПД)", fee: core.REGISTRATION_FEES.self_employed, commission: core.COMMISSION_MATRIX.self_employed.free,
    docs: [
      { key: "passport", name: "Паспорт РФ", note: "Основная страница и прописка, JPG/PNG/PDF до 5 МБ" },
      { key: "nalog", name: "Справка о постановке на учёт", note: "Из приложения «Мой налог» или налогового органа" },
      { key: "card", name: "Реквизиты банковской карты", note: "Для выплат — номер карты и банк" },
    ],
  },
  {
    type: "ip", short: "ИП", label: "Индивидуальные предприниматели", fee: core.REGISTRATION_FEES.ip, commission: core.COMMISSION_MATRIX.ip.free,
    docs: [
      { key: "passport", name: "Паспорт РФ", note: "Основная страница и прописка" },
      { key: "egrip", name: "Выписка из ЕГРИП", note: "Не старше 30 дней" },
      { key: "account", name: "Реквизиты расчётного счёта ИП", note: "БИК, корр. счёт, расчётный счёт" },
      { key: "inn", name: "Свидетельство о постановке на учёт (ИНН)", note: "Скан или фото" },
    ],
  },
  {
    type: "ooo", short: "ООО", label: "Общества с ограниченной ответственностью", fee: core.REGISTRATION_FEES.ooo, commission: core.COMMISSION_MATRIX.ooo.free,
    docs: [
      { key: "passport", name: "Паспорт руководителя", note: "Или уполномоченного лица с доверенностью" },
      { key: "egrul", name: "Выписка из ЕГРЮЛ", note: "Не старше 30 дней" },
      { key: "charter", name: "Уставные документы", note: "Устав, решение о создании" },
      { key: "account", name: "Реквизиты расчётного счёта", note: "Банковские реквизиты организации" },
      { key: "order", name: "Протокол/приказ о назначении руководителя", note: "Подтверждение полномочий" },
    ],
  },
];
export const sellerTypeInfo = (t: SellerLegalType | null) => SELLER_TYPES.find((x) => x.type === t) || null;

/* ---------- тарифы продавцов по типу юрлица ---------- */
/* §3.2: годовая оплата со скидкой 20% — ЕДИНАЯ ФОРМУЛА для всех
   двенадцати тарифов продавцов: yearPrice = round(price*12*0.8/10)*10.
   §3.1: тексты фич приведены в соответствие таблице лимитов
   (SELLER_LIMITS в subscriptions.ts) — противоречий больше нет. */
export interface SellerPlan { id: string; name: string; price: number; legacyPrice?: number; features: string[]; }
/* §3.2/§4.2: единая формула годовой цены −20% — из тарифного ядра */
export const YEAR_DISCOUNT = 1 - core.YEAR_DISCOUNT; /* коэффициент годовой цены: −20% скидка */
export const yearPriceOf = core.yearPriceOf as (monthly: number) => number;

/* ============================================================
   ЭТАП 4 (§4.1–§4.3): РЕВИЗИЯ ЦЕН
   ------------------------------------------------------------
   · Новые цены действуют для НОВЫХ подписок.
   · legacyPrice — старая цена для «дедушкиной оговорки» (§4.3):
     действующие подписчики ИП сохраняют её 3 месяца, ЮЛ (ООО) —
     6 месяцев; самозанятые в перечне пересмотра не участвуют.
   · §4.6: цены покупателей (0/500/1000/1500) и самозанятых
     (0/300/600/1200) НЕ ИЗМЕНЕНЫ.
   ============================================================ */
export const GRANDFATHER_MONTHS: Partial<Record<SellerLegalType, number>> = { ip: 3, ooo: 6 };
export const PRICE_REVISION_NOTICE_DAYS = 30; /* уведомление об изменении цены за 30 дней (§4.3) */

export const SELLER_PLANS: Record<SellerLegalType, SellerPlan[]> = {
  /* §4.6: линейка самозанятых 0 / 300 / 600 / 1200 — без изменений */
  self_employed: [
    { id: "free", name: "Бесплатный", price: 0, features: ["AI-агент: диалог и правила сервиса", "До 50 товаров", "Ручное создание карточек", "Базовая статистика (просмотры)", "Биржа заказов — общая очередь"] },
    { id: "master", name: "Мастер", price: 300, features: ["AI-агент: рекомендации цен и скидок", "До 500 товаров", "AI-генерация карточек (100/мес)", "Расширенная статистика", "Небольшой приоритет на бирже", "Команда до 5 сотрудников", "Комиссия 9% вместо 10%"] },
    { id: "profi", name: "Профи", price: 600, features: ["AI-агент: мониторинг биржи и черновики откликов", "Еженедельный авто-отчёт агента: цены, топ товаров, прогноз продаж", "Закрытые B2B-заказы от бизнеса", "Сегментация клиентов и рассылки внутри платформы", "Импорт товаров из файлов", "До 2000 товаров", "Безлимитная AI-генерация", "Воронки продаж и рекомендации по ценам", "Приоритетный показ на бирже", "Комплекты товаров со скидкой", "Команда до 15 сотрудников", "Комиссия 8%"] },
    { id: "top", name: "Топ-мастер", price: 1200, features: ["AI-агент-партнёр: безлимит задач и авто-аналитика недели", "Еженедельный авто-отчёт агента: цены, топ товаров, прогноз продаж", "Мини-сайт мастерской на поддомене платформы", "Безлимит товаров", "Все AI-инструменты", "Прогнозы продаж", "Максимальный приоритет в поиске", "Бейдж «Проверенный мастер»", "Безлимитная команда", "Персональные подборки кураторов", "Комиссия 7%"] },
    { id: "legend", name: "Легенда", price: 2500, features: ["Всё из Топ-мастера", "Флагманская витрина мастерской с тёмной темой кабинета", "Приоритетная модерация карточек", "Персональный менеджер в чате", "Когортная аналитика покупателей", "Бейдж «Легенда платформы»", "Комиссия 6%"] },
  ],
  /* §4.1: Бизнес 999 ₽, Бизнес-Про 1 999 ₽, Бизнес-Премиум 4 999 ₽ */
  ip: [
    { id: "free", name: "Бесплатный", price: 0, features: ["AI-агент: диалог и правила сервиса", "До 50 товаров", "Ручное создание карточек", "Базовая статистика", "Биржа заказов — общая очередь"] },
    { id: "business", name: "Бизнес", price: 999, legacyPrice: 800, features: ["AI-агент: рекомендации цен и скидок", "До 500 товаров", "AI-генерация карточек (100/мес)", "Расширенная статистика", "Приоритет на бирже", "Массовое редактирование цен", "Команда до 5 сотрудников", "Комиссия 11% вместо 12%"] },
    { id: "business-pro", name: "Бизнес Про", price: 1999, legacyPrice: 1800, features: ["AI-агент: мониторинг биржи и черновики откликов", "До 2000 товаров", "Безлимитная AI-генерация", "Воронки и рекомендации", "Максимальный приоритет на бирже", "Команда до 15 сотрудников", "Комиссия 10%"] },
    { id: "business-premium", name: "Бизнес Премиум", price: 4999, legacyPrice: 4000, features: ["AI-агент-партнёр: безлимит задач и авто-аналитика недели", "Еженедельный авто-отчёт агента: цены, топ товаров, прогноз продаж", "Безлимит товаров", "A/B-тестирование карточек (замер конверсии 14 дней)", "Бейдж «Официальный бренд»", "Безлимитная команда", "Приоритет на главной и в категориях", "Персональный менеджер (ответ ≤ 2 ч в рабочее время)", "Закрытые B2B-заказы от бизнеса", "White-label магазина ИП", "Комиссия 9%"] },
    { id: "business-legend", name: "Бизнес Легенда", price: 9999, features: ["Всё из Бизнес Премиума", "Эксклюзивная витрина бренда на поддомене", "Персональный менеджер (ответ ≤ 30 мин)", "Приоритетная модерация карточек", "Когортная аналитика покупателей", "Бейдж «Легенда платформы»", "Комиссия 8%"] },
  ],
  /* §4.2: Корпоративный 4 999 ₽, Корпоративный-Про 14 999 ₽, Корпоративный-Премиум 49 999 ₽; годовые — по формуле −20% */
  ooo: [
    { id: "free", name: "Бесплатный", price: 0, features: ["AI-агент: диалог и правила сервиса", "До 50 товаров", "Ручное создание карточек", "Базовая статистика", "Биржа заказов — общая очередь", "Без командного доступа"] },
    { id: "corp", name: "Корпоративный", price: 4999, legacyPrice: 2500, features: ["AI-агент: рекомендации цен и скидок", "До 500 товаров", "AI-генерация карточек (100/мес)", "Расширенная статистика", "Приоритет на бирже", "Команда до 5 сотрудников", "Импорт товаров из файлов", "Бренд-витрина", "Комиссия 14% вместо 15%"] },
    { id: "corp-pro", name: "Корпоративный Про", price: 14999, legacyPrice: 6000, features: ["AI-агент: мониторинг биржи и черновики откликов", "До 2000 товаров", "Безлимитная AI-генерация", "Сегментация клиентов", "Максимальный приоритет на бирже", "Команда до 15 сотрудников", "B2B-программы и закрытые тендеры", "Комиссия 13%"] },
    { id: "corp-premium", name: "Корпоративный Премиум", price: 49999, legacyPrice: 15000, features: ["AI-агент-партнёр: безлимит задач и авто-аналитика недели", "Безлимит товаров", "Кастомные отчёты", "Бейдж «Официальный бренд»", "Безлимитная команда", "Менеджер и поддержка 24/7", "Топ-позиции категорий", "Промо в рассылках", "White-label с кастомным доменом", "Комиссия 11%"] },
    { id: "corp-legend", name: "Корпоративный Легенда", price: 99999, features: ["Всё из Корпоративного Премиума", "Эксклюзивные бренд-витрины", "Личный менеджер 24/7 с SLA 15 минут", "Приоритетная модерация карточек", "Когортная аналитика покупателей", "Бейдж «Легенда платформы»", "Комиссия 9%"] },
  ],
};

/* ---------- ЭТАП 4 (§4.3): ДЕДУШКИНА ОГОВОРКА ----------
   Для НОВОЙ подписки всегда новая цена; для действующего подписчика —
   старая цена (legacyPrice) до истечения grace-периода
   (ИП — 3 мес., ООО — 6 мес. с даты фиксации grandfatherFrom). */

/* Чистая функция расчёта цены со сроками дедушкиной оговорки. */
export function planPriceWithGrandfather(
  type: SellerLegalType,
  planId: string,
  sub: { activeSinceIso?: string | null; grandfatherFromIso?: string | null } | null,
  at: Date = new Date(),
): { amount: number; listPrice: number; grandfathered: boolean; grandfatherUntil: string | null; noticeAt: string | null; monthsLeft: number } {
  const plan = sellerPlanById(type, planId);
  const list = plan ? plan.price : 0;
  if (!plan || plan.price === 0 || !plan.legacyPrice || plan.legacyPrice === plan.price) {
    return { amount: list, listPrice: list, grandfathered: false, grandfatherUntil: null, noticeAt: null, monthsLeft: 0 };
  }
  const months = GRANDFATHER_MONTHS[type];
  if (!months || !sub || !sub.activeSinceIso) {
    return { amount: list, listPrice: list, grandfathered: false, grandfatherUntil: null, noticeAt: null, monthsLeft: 0 };
  }
  /* дата фиксации старой цены: момент вступления ревизии в силу или
     начало подписки — что раньше; если подписчик активен с более ранней
     даты, grace считается от даты ревизии (§4.3) */
  const from = new Date(Math.max(new Date(sub.activeSinceIso).getTime(), new Date(sub.grandfatherFromIso || sub.activeSinceIso).getTime()));
  const until = new Date(from.getTime());
  until.setMonth(until.getMonth() + months);
  if (at >= until) {
    return { amount: list, listPrice: list, grandfathered: false, grandfatherUntil: until.toISOString(), noticeAt: null, monthsLeft: 0 };
  }
  const notice = new Date(until.getTime());
  notice.setDate(notice.getDate() - PRICE_REVISION_NOTICE_DAYS); /* уведомление за 30 дней */
  const monthsLeft = Math.max(0, Math.ceil((until.getTime() - at.getTime()) / (1000 * 60 * 60 * 24 * 30.44)));
  return { amount: plan.legacyPrice, listPrice: list, grandfathered: true, grandfatherUntil: until.toISOString(), noticeAt: notice.toISOString(), monthsLeft };
}

/* ---------- ЭТАП 4 (§4.4): ПРОПОРЦИОНАЛЬНЫЙ ПЕРЕРАСЧЁТ ----------
   upgradeCredit: при апгрейде зачитывается неиспользованный остаток
   оплаченного периода (пропорционально дням).
   downgradeAccessUntil: при даунгрейде доступ до новой тарифной сетки
   фиксируется до конца уже оплаченного периода. */
export function periodRemainingFraction(periodStartIso: string, periodEndIso: string, at: Date = new Date()): number {
  const a = new Date(periodStartIso).getTime();
  const b = new Date(periodEndIso).getTime();
  if (!(b > a)) return 0;
  const t = Math.min(Math.max(at.getTime(), a), b);
  return Math.max(0, Math.min(1, (b - t) / (b - a)));
}
export function upgradeCredit(oldPrice: number, periodStartIso: string, periodEndIso: string, at: Date = new Date()): number {
  return Math.round(oldPrice * periodRemainingFraction(periodStartIso, periodEndIso, at));
}
export function proratedUpgradeCharge(oldPrice: number, newPrice: number, periodStartIso: string, periodEndIso: string, at: Date = new Date()): number {
  const credit = upgradeCredit(oldPrice, periodStartIso, periodEndIso, at);
  return Math.max(0, newPrice - credit);
}
export function downgradeAccessUntil(periodEndIso: string): string | null {
  const d = new Date(periodEndIso);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

/* ---------- ЭТАП 4 (§4.5): ПАКЕТЫ СВЕРХ ЛИМИТОВ ----------
   Числа (slots/price) — из единого тарифного ядра; UI-названия — локально. */
const CORE_PACKS = core.OVERLIMIT_PACKS;
export const OVERLIMIT_PACKS = {
  product_slots: { packId: "plus-products-50", action: "product_slots", slots: CORE_PACKS["plus-products-50"].slots, price: CORE_PACKS["plus-products-50"].price, title: "+50 слотов товаров", unit: "мес" },
  ai_gens: { packId: "plus-ai-gens-50", action: "ai_gen_packs", slots: CORE_PACKS["plus-ai-gens-50"].slots, price: CORE_PACKS["plus-ai-gens-50"].price, title: "+50 AI-генераций", unit: "мес" },
} as const;
/** Что предложить в момент отказа по лимиту (§4.5) — маппинг из ядра. */
export function overlimitOfferFor(action: string): { packId: string; title: string; price: number; slots: number } | null {
  const id = core.packForAction(action);
  if (!id) return null;
  const p = CORE_PACKS[id];
  if (!p) return null;
  return { packId: id, title: `Пакет ${p.title.replace(" на месяц", "")}`, price: p.price, slots: p.slots };
}
export const sellerPlanById = (t: SellerLegalType, id: string) => (SELLER_PLANS[t] || []).find((p) => p.id === id);

/* ---------- матрица комиссий по типу юрлица и тарифу ----------
   Единый источник истины — shared/tariffs/core.mjs (та же таблица,
   что использует сервер server/tariffs.cjs; рассинхрон устранён). */
export const COMMISSION_MATRIX: Record<SellerLegalType, Record<string, number>> = core.COMMISSION_MATRIX;

/* §1.1: 15% — резерв ТОЛЬКО при полном отсутствии данных о тарифе
   (нет типа юрлица / нет строки матрицы). Штатный вызов getCommissionRate
   всегда возвращает ставку ИЗ МАТРИЦЫ по идентификатору аккаунта и типу
   юрлица; базовая ставка типа не хранится «навсегда» (§1.2). */
export function getCommissionRate(type: SellerLegalType | null | undefined, planId: string): number {
  return core.commissionRateOf(type ?? "", planId) ?? 15;
}

/* §3.1: унификация бейджей — самозанятым «Проверенный мастер»,
   юридическим лицам (ИП/ООО) «Официальный бренд». Верхний тариф любой
   линейки выдаёт бейдж; на средних тарифах бейджа нет. */
export const BADGE_BY_LEGAL: Record<SellerLegalType, string> = {
  self_employed: "Проверенный мастер",
  ip: "Официальный бренд",
  ooo: "Официальный бренд",
};
export function sellerBadgeOf(type: SellerLegalType | null | undefined, planId: string): string | null {
  if (!type) return null;
  const list = SELLER_PLANS[type] || [];
  const idx = list.findIndex((p) => p.id === planId);
  if (idx < 0) return null;
  /* верхний тариф линейки (уровень 3) получает унифицированный бейдж */
  return idx === list.length - 1 ? BADGE_BY_LEGAL[type] : null;
}

export function getCurrentPlanKey(type: SellerLegalType | null | undefined, _accountId?: string): string {
  if (!type) return "free";
  // Эта функция должна вызываться из компонента, где доступен стейт
  // Для использования в extras.tsx передавайте accountId явно
  return "free"; // заглушка, реальное значение берётся в компоненте
}

/* ---------- состояние регистрации + реестр профилей по аккаунтам ---------- */
export type SellerRegStatus = "inactive" | "docs" | "moderation" | "rejected" | "payment" | "active" | "blocked";

/* ---------- аудит-лог изменений реквизитов ---------- */
export interface AuditEntry {
  timestamp: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason?: string;
  status: "pending" | "approved" | "rejected";
  approvedAt?: string;
}

/* ---------- предпросмотр смены правовой формы (чистая функция, без побочных эффектов) ---------- */
/* NOTE: дублирует матрицу уровней из getCommissionRate — техдолг: унифицировать при рефакторинге тарифов */
const PLAN_LEVEL: Record<string, number> = {
  free: 0, master: 1, business: 1, corp: 1,
  profi: 2, "business-pro": 2, "corp-pro": 2,
  top: 3, "business-premium": 3, "corp-premium": 3,
  legend: 4, "business-legend": 4, "corp-legend": 4, collector: 4,
};

export interface LegalTypePreview {
  newPlanId: string;
  newPlanName: string;
  newPrice: number;
  oldCommission: number;
  newCommission: number;
  docsRequired: DocReq[];
  warnings: string[];
}

export function previewLegalTypeChange(
  oldType: SellerLegalType | null,
  oldPlanId: string,
  newType: SellerLegalType,
): LegalTypePreview {
  const oldInfo = sellerTypeInfo(oldType);
  const newInfo = sellerTypeInfo(newType)!;
  const oldCommission = oldType ? getCommissionRate(oldType, oldPlanId) : 15;
  const oldLevel = PLAN_LEVEL[oldPlanId] ?? 0;
  const plans = SELLER_PLANS[newType];
  const target = plans.find((p) => (PLAN_LEVEL[p.id] ?? 0) === oldLevel)
    || plans.slice().sort((a, b) => Math.abs((PLAN_LEVEL[a.id] ?? 0) - oldLevel) - Math.abs((PLAN_LEVEL[b.id] ?? 0) - oldLevel))[0]
    || plans[0];
  const newCommission = getCommissionRate(newType, target.id);
  const warnings: string[] = [];
  if (oldInfo && newInfo.fee > oldInfo.fee) warnings.push(`Разовый сбор: ${oldInfo.fee} ₽ → ${newInfo.fee} ₽`);
  if (newCommission !== oldCommission) warnings.push(`Комиссия: ${oldCommission}% → ${newCommission}%`);
  const oldPlan = oldType ? sellerPlanById(oldType, oldPlanId) : null;
  if (oldPlan && oldPlan.price !== target.price) warnings.push(`Цена тарифа: ${oldPlan.price} ₽/мес → ${target.price} ₽/мес`);
  return {
    newPlanId: target.id,
    newPlanName: target.name,
    newPrice: target.price,
    oldCommission,
    newCommission,
    docsRequired: newInfo.docs,
    warnings,
  };
}

export interface SellerProfile {
  accountId: string;
  status: SellerRegStatus;
  legalType: SellerLegalType | null;
  shopName: string;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  inn: string;
  kpp?: string;
  bankAccount?: string;
  directorTitle?: string;
ogrn: string;
  legalName: string;
  legalAddress: string;
  shopLogo?: string;
  masterAvatar?: string;
  slug: string;
  production_region: string;
  production_city?: string;
  commissionRate: number;
  submittedAt: string;
  isMaster: boolean;
  acceptsCustomOrders: boolean;
  masterName: string;
  yearsExperience: string;
  businessStory: string;
  achievements: string;
  categories: string[];
  productionGallery: string[];
  videoTourUrl: string;

  /* ---------- статусы проверки и аудит (премиум-блок) ---------- */
  verificationStatus?: "verified" | "pending" | "rejected";
  innValid?: boolean;
  dataSource?: "manual" | "api";
  changeReason?: string;
  auditLog?: AuditEntry[];
  docs?: Record<string, { fileName: string; size: number; ok: boolean }>;
  shopGeoMode?: string;
  shopGeoCities?: string[];
  deliverySettings?: ShopDeliverySettings;
}

interface SellerRegState {
  shopGeoMode?: string;
  shopGeoCities?: string[];
  /* Активный черновик/профиль регистрации (заполняется в текущей сессии) */
  status: SellerRegStatus;
  legalType: SellerLegalType | null;
  shopName: string;
  shopLogo?: string;
  masterAvatar?: string;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  inn: string;
  kpp?: string;
  bankAccount?: string;
  directorTitle?: string;
ogrn: string;
  legalName: string;
  legalAddress: string;
  docs: Record<string, { fileName: string; size: number; ok: boolean }>;
  payMethod: string;
  commissionRate: number;
  rejectionCount: number;
  rejectionReason: string;
  moderationPassedAt: string | null;
  slug: string;
  production_region: string;
  production_city: string;

  /* ---------- блок «О мастере» ---------- */
  masterName: string;
  yearsExperience: string;
  categories: string[];
  businessStory: string;
  achievements: string;
  isMaster: boolean;
  acceptsCustomOrders: boolean;
  productionGallery: string[];
  videoTourUrl: string;
  deliverySettings?: ShopDeliverySettings;
  submittedAt: string;

  /* РЕЕСТР ПРОФИЛЕЙ: id аккаунта -> профиль продавца.
     Ключ к решению Проблем №1 и №3: каждый магазин живёт отдельно. */
  profilesByAccount: Record<string, SellerProfile>;

  setLegalType: (t: SellerLegalType) => void;
  setInfo: (patch: Partial<Pick<SellerRegState, "shopName" | "contactName" | "email" | "phone" | "city" | "shopGeoMode" | "shopGeoCities" | "inn" | "ogrn" | "kpp" | "bankAccount" | "directorTitle" | "legalName" | "legalAddress" | "masterName" | "yearsExperience" | "businessStory" | "achievements" | "shopLogo" | "masterAvatar" | "isMaster" | "acceptsCustomOrders" | "productionGallery" | "videoTourUrl" | "deliverySettings" | "submittedAt">>) => void;
  setLocalInfo: (patch: Parameters<SellerRegState["setInfo"]>[0]) => void;
  toggleCategory: (slug: string) => void;
  backToStep1: () => void;
  toDocs: () => void;
  addDoc: (key: string, fileName: string, size: number) => void;
  removeDoc: (key: string) => void;
  submitForModeration: () => void;
  approveModeration: () => void;
  rejectModeration: (reason: string) => void;
  retryDocuments: () => void;
  /* §1.4: оплата разового взноса — реальный платёж; возвращает результат,
     статус «active» выставляется только при успешной оплате на сервере */
  payFee: (method: string) => Promise<{ ok: boolean; offline?: boolean; error?: string; paymentId?: string; receipt?: any }>;
  resetFlow: () => void;
  /* Загрузить в активный стор профиль аккаунта uid (при входе/переключении) */
  loadProfile: (uid: string) => void;
  /* Сохранить активный профиль в реестр под uid */
  saveProfile: (uid: string) => void;
  /* Сброс при выходе (чтобы следующий пользователь не увидел чужой кабинет) */
  clearActive: () => void;
  /* Изменить юридические реквизиты с записью в аудит-лог и статусом перепроверки */
  updateLegalFields: (uid: string, patch: Partial<Pick<SellerProfile, "inn" | "ogrn" | "legalName" | "legalAddress" | "production_region" | "production_city" | "legalType">>, reason: string) => Promise<{ ok: boolean; error?: string }>;
  /* Прочитать историю изменений реквизитов аккаунта */
  getAuditLog: (uid: string) => AuditEntry[];
  /* Сменить правовую форму аккаунта с предпросмотром последствий и аудит-логом */
  changeLegalType: (uid: string, newType: SellerLegalType, oldPlanId: string) => Promise<{ ok: boolean; error?: string; preview?: LegalTypePreview }>;
}

let profileSyncTimer: any = null;
const sellerProfileRevisions = new Map<string, number>();

const markSellerProfileChanged = (uid: string) => {
  if (!uid) return;
  sellerProfileRevisions.set(uid, (sellerProfileRevisions.get(uid) || 0) + 1);
};

const getSellerProfileRevision = (uid: string) =>
  sellerProfileRevisions.get(uid) || 0;
const slugify = (s: string) => s.trim().toLowerCase().replace(/[^a-zа-я0-9]+/gi, "-").replace(/^-+|-+$/g, "") || "master";

export const useSellerReg = create<SellerRegState>()(
  persist(
    (set, get) => ({
      status: "inactive",
      legalType: null,
      shopName: "",
      contactName: "",
      email: "",
      phone: "",
      city: "",
      inn: "",
      ogrn: "",
      kpp: "",
      bankAccount: "",
      directorTitle: "",
      legalName: "",
      legalAddress: "",
      docs: {},
      payMethod: "",
      commissionRate: 15,
      rejectionCount: 0,
      rejectionReason: "",
      moderationPassedAt: null,
      slug: "",
      production_region: "",
      production_city: "",

      masterName: "",
      yearsExperience: "",
      categories: [],
      businessStory: "",
      achievements: "",
      isMaster: false,
      acceptsCustomOrders: false,
      productionGallery: [],
      videoTourUrl: "",
      submittedAt: "",
      profilesByAccount: {},

      setLegalType: (t) => set({ legalType: t, docs: {} }),
      /* Любая правка профиля сохраняет активный профиль в реестр под id аккаунта.
         Это обеспечивает Проблему №3: изменил профиль → товары «отзеркалят» новые данные. */
      setInfo: (patch) => {
        set(patch as Partial<SellerRegState>);
        const uid = activeUserId();
        if (uid) get().saveProfile(uid);
      },
      setLocalInfo: (patch) => {
        set(patch as Partial<SellerRegState>);
      },
      toggleCategory: (slug) => {
        set((s) => ({
          categories: s.categories.includes(slug) ? s.categories.filter((c) => c !== slug) : [...s.categories, slug],
        }));
        const uid = activeUserId();
        if (uid) get().saveProfile(uid);
      },
      backToStep1: () => set({ status: "inactive", docs: {} }),
      toDocs: () => set({ status: "docs", docs: {} }),
      addDoc: (key, fileName, size) =>
        set((s) => ({ docs: { ...s.docs, [key]: { fileName, size, ok: false } } })),
      removeDoc: (key) =>
        set((s) => {
          const d = { ...s.docs };
          delete d[key];
          return { docs: d };
        }),
      submitForModeration: () => set({ status: "moderation", rejectionReason: "" }),
      approveModeration: () => set({ status: "payment", moderationPassedAt: new Date().toISOString() }),
      rejectModeration: (reason) =>
        set((s) => {
          const count = s.rejectionCount + 1;
          return count >= 3
            ? { status: "blocked", rejectionCount: count, rejectionReason: reason }
            : { status: "rejected", rejectionCount: count, rejectionReason: reason };
        }),
      retryDocuments: () => set({ status: "docs", docs: {} }),
      payFee: (method) => {
        const s = get();
        const info = sellerTypeInfo(s.legalType);
        const uid = activeUserId();
        if (!api || !uid) return Promise.resolve({ ok: false, error: "auth_required" });
        const fee = info?.fee ?? 0;
        if (fee <= 0) return Promise.resolve({ ok: false, error: "fee_unavailable" });

        const planId = useSellerAccount.getState().getPlan(uid, s.legalType || "self_employed");
        const matrixRate = getCommissionRate(s.legalType, planId);
        set({ status: "payment", payMethod: method, commissionRate: matrixRate });

        return api.createFeePayment(
          s.legalType as string,
          method,
          planId
        ).then(async (r) => {
            if (!r || !r.ok || !r.payment) {
              set({ status: "payment", rejectionReason: "Платёж не создан: сервис оплаты недоступен" });
              return { ok: false, error: (r && r.error) || "provider_unavailable" };
            }

            const pid = r.payment.id;
            if (r.payment.status === "succeeded") {
              const st = await api.registrationStatus(s.legalType as string).catch(() => null);
              if (st?.active) {
                set((x) => ({
                  status: "active",
                  submittedAt: new Date().toISOString(),
                  payMethod: method,
                  slug: slugify(x.shopName),
                  production_city: (x.city || "").trim(),
                  production_region: (x.city || "").trim(),
                }));
                const t = await api.tariff().catch(() => null);
                if (t?.ok && t.tariff) applyServerTariff(t.tariff);
                get().saveProfile(uid);
                return { ok: true, paymentId: pid };
              }
            }

            if (r.payment.confirmation_url) {
              window.location.assign(r.payment.confirmation_url);
            }

            return { ok: false, error: "payment_pending", paymentId: pid };
          })
          .catch((e) => {
            set({ rejectionReason: "Ошибка оплаты взноса" });
            return { ok: false, error: String(e) };
          });
      },
      resetFlow: () =>
        set({
          status: "inactive", legalType: null, shopName: "", contactName: "", email: "", phone: "", city: "",
          inn: "", ogrn: "", legalName: "", legalAddress: "", docs: {}, payMethod: "", commissionRate: 15,
          rejectionCount: 0, rejectionReason: "", moderationPassedAt: null, slug: "", production_region: "", production_city: "",
          masterName: "", yearsExperience: "", categories: [], businessStory: "", achievements: "",
        }),

      /* ---------- реестр профилей ---------- */
      loadProfile: (uid) => {
        const p = get().profilesByAccount[uid];
        if (!p) {
          set({ ...EMPTY_REG });
          return;
        }
        const { accountId: _accountId, ...rest } = p;
        set({ ...rest, production_city: p.production_city || p.city || "", shopGeoMode: p.shopGeoMode || "city", shopGeoCities: p.shopGeoCities || [], docs: p.docs || {} });
      },
      saveProfile: (uid) => {
        if (!uid) return;
        markSellerProfileChanged(uid);
        const s = get();
        const prev = get().profilesByAccount[uid];
        const prof: SellerProfile = {
          accountId: uid,
          status: s.status, legalType: s.legalType, shopName: s.shopName, contactName: s.contactName,
          email: s.email, phone: s.phone, city: s.city, shopGeoMode: s.shopGeoMode, shopGeoCities: s.shopGeoCities, inn: s.inn, ogrn: s.ogrn, legalName: s.legalName,
          legalAddress: s.legalAddress, shopLogo: s.shopLogo, masterAvatar: s.masterAvatar, slug: s.slug,
          production_region: s.production_region, production_city: s.production_city, commissionRate: s.commissionRate, submittedAt: s.submittedAt,
          isMaster: s.isMaster, acceptsCustomOrders: s.acceptsCustomOrders, masterName: s.masterName,
          yearsExperience: s.yearsExperience, businessStory: s.businessStory, achievements: s.achievements,
          categories: s.categories, productionGallery: s.productionGallery, videoTourUrl: s.videoTourUrl,
          deliverySettings: s.deliverySettings,
          docs: s.docs,
          auditLog: prev?.auditLog,
          verificationStatus: prev?.verificationStatus,
          innValid: prev?.innValid,
          dataSource: prev?.dataSource,
          changeReason: prev?.changeReason,
        };
        set((st) => ({ profilesByAccount: { ...st.profilesByAccount, [uid]: prof } }));
        /* ЗЕРКАЛО НА СЕРВЕР: анкета магазина сохраняется в seller_profile
           (PATCH /api/seller/profile), чтобы кабинет и данные вспоминались
           между сессиями, браузерами и устройствами. Дебаунс 1 секунда. */
        if (useAppStore.getState().session?.role === "seller") {
          if (profileSyncTimer) clearTimeout(profileSyncTimer);
          profileSyncTimer = setTimeout(() => {
            const currentSession = useAppStore.getState().session;
            if (currentSession?.userId !== uid || currentSession?.role !== "seller") return;

            const body = {
              shopName: prof.shopName,
              contactName: prof.contactName,
              phone: prof.phone,
              city: prof.city,
              shopLogo: prof.shopLogo,
              masterAvatar: prof.masterAvatar,
              slug: prof.slug,
              production_region: prof.production_region,
              production_city: prof.production_city,
              isMaster: prof.isMaster,
              acceptsCustomOrders: prof.acceptsCustomOrders,
              masterName: prof.masterName,
              yearsExperience: prof.yearsExperience,
              businessStory: prof.businessStory,
              achievements: prof.achievements,
              categories: prof.categories,
              productionGallery: prof.productionGallery,
              videoTourUrl: prof.videoTourUrl,
              shopGeoMode: prof.shopGeoMode,
              shopGeoCities: prof.shopGeoCities,
              deliverySettings: prof.deliverySettings,
            };
            api.sellerProfilePatch(body).catch(() => { /* сервер недоступен — синхронизируем в следующий раз */ });
          }, 1000);
        }
      },
      clearActive: () => set({ ...EMPTY_REG }),
      updateLegalFields: async (uid, patch, reason) => {
        if (patch.inn !== undefined) {
          const v = validateINN(patch.inn);
          if (!v.valid) return { ok: false, error: v.error };
        }
        const prof = get().profilesByAccount[uid];
        if (!prof) return { ok: false, error: "Профиль не найден" };

        try {
          const legalPatch = {
            ...(patch.inn !== undefined ? { inn: patch.inn } : {}),
            ...(patch.ogrn !== undefined ? { ogrn: patch.ogrn } : {}),
            ...(patch.legalName !== undefined ? { legalName: patch.legalName } : {}),
            ...(patch.legalAddress !== undefined ? { legalAddress: patch.legalAddress } : {}),
          };

          const profilePatch = patch.production_city !== undefined
            ? {
                production_city: patch.production_city,
                production_region: patch.production_city,
              }
            : undefined;

          const result = await api.sellerProfileCompletePatch({
            ...(profilePatch ? { profile: profilePatch } : {}),
            ...(Object.keys(legalPatch).length > 0 ? { legalInfo: legalPatch } : {}),
          });

          if (!result?.ok) {
            return {
              ok: false,
              error: result?.error || "Сервер отклонил сохранение реквизитов",
            };
          }
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : "Не удалось сохранить реквизиты на сервере",
          };
        }

        const now = new Date().toISOString();
        const entries: AuditEntry[] = Object.entries(patch).map(([field, newValue]) => ({
          timestamp: now,
          field,
          oldValue: String((prof as unknown as Record<string, unknown>)[field] ?? ""),
          newValue: String(newValue ?? ""),
          reason,
          status: "pending" as const,
        }));
        const updated: SellerProfile = {
          ...prof,
          ...patch,
          verificationStatus: "pending",
          changeReason: reason,
            ...(patch.production_city !== undefined ? { production_region: patch.production_city } : {}),
          innValid: patch.inn !== undefined ? validateINN(patch.inn).valid : prof.innValid,
          auditLog: [...(prof.auditLog || []), ...entries],
        };
        set((st) => ({ profilesByAccount: { ...st.profilesByAccount, [uid]: updated } }));
        markSellerProfileChanged(uid);
        if (uid === activeUserId()) set({ inn: updated.inn, ogrn: updated.ogrn, legalName: updated.legalName, legalAddress: updated.legalAddress, production_region: updated.production_region, production_city: updated.production_city ?? "", legalType: updated.legalType });
        return { ok: true };
      },
      getAuditLog: (uid) => get().profilesByAccount[uid]?.auditLog || [],
      changeLegalType: async (uid, newType, oldPlanId) => {
        const prof = get().profilesByAccount[uid];
        if (!prof) return { ok: false, error: "Профиль не найден" };
        if (prof.legalType === newType) return { ok: false, error: "Такая форма уже указана" };

        const preview = previewLegalTypeChange(prof.legalType, oldPlanId, newType);

        try {
          const result = await api.sellerProfilePatch({ legalType: newType });
          if (!result?.ok) {
            return {
              ok: false,
              error: result?.error || "Сервер не сохранил новую правовую форму",
            };
          }
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : "Ошибка сохранения правовой формы",
          };
        }

        const now = new Date().toISOString();
        const entry: AuditEntry = {
          timestamp: now,
          field: "legalType",
          oldValue: prof.legalType || "",
          newValue: newType,
          reason: "Смена правовой формы",
          status: "pending",
        };

        const updated: SellerProfile = {
          ...prof,
          legalType: newType,
          docs: {},
          verificationStatus: "pending",
          changeReason: "Смена правовой формы",
          commissionRate: preview.newCommission,
          auditLog: [...(prof.auditLog || []), entry],
        };

        set((st) => ({ profilesByAccount: { ...st.profilesByAccount, [uid]: updated } }));
        markSellerProfileChanged(uid);
        if (uid === activeUserId()) set({ legalType: newType, docs: {} });

        return { ok: true, preview };
      },
    }),
    { name: "uyutart-seller-reg-v3" }
  )
);

const EMPTY_REG = {
  status: "inactive" as SellerRegStatus, legalType: null as SellerLegalType | null,
  shopName: "", shopLogo: undefined as string | undefined, masterAvatar: undefined as string | undefined,
  contactName: "", email: "", phone: "", city: "", inn: "", ogrn: "", legalName: "", legalAddress: "",
  docs: {} as Record<string, { fileName: string; size: number; ok: boolean }>, payMethod: "",
  commissionRate: 15, rejectionCount: 0, rejectionReason: "", moderationPassedAt: null as string | null,
  slug: "", production_region: "", production_city: "", masterName: "", yearsExperience: "", categories: [] as string[],
  businessStory: "", achievements: "", isMaster: false, acceptsCustomOrders: false,
  productionGallery: [] as string[], videoTourUrl: "", submittedAt: "",
};

/* ---------- кабинет продавца ---------- */
export interface SellerTx {
  id: string;
  date: string;
  kind: "sale" | "withdraw";
  orderId: string;
  productPrice: number;
  commissionAmount: number;
  sellerPayout: number;
}

export interface ProductMedia { type: "image" | "video"; url: string; name: string; }
export type DeliveryZone =
  | { mode: "city"; withDistrict?: boolean }
  | { mode: "radius"; km: number }
  | { mode: "region" }
  /* ЭТАП 2 (п.1): явный список городов доставки (движок server/geo-filter.cjs) */
  | { mode: "cities"; cities: string[] }
  | { mode: "nationwide" };
export type ServiceMode = "online" | "visit" | "both";
export type SlotTime = string;

export interface SellerProductItem {
  kind?: "physical" | "digital";
id: string;
  name: string;
  category: string;
  price: number;
  createdAt: string;
  /* ВЛАДЕЛЕЦ ТОВАРА — id аккаунта продавца, из которого товар был создан.
     Жёсткая привязка: каждый магазин видит только свои товары (Проблема №1). */
  ownerId?: string;
  isDraft?: boolean;
  draftSavedAt?: string;
  manufacturer?: string;
  sku?: string;
  tags?: string[];
  archived?: boolean;
  views?: number;
  aiGenerated?: boolean;
  ai_status?: "idle" | "pending" | "processing" | "ready" | "error";
  ai_assets?: {
    hero_image?: string;
    info_slides?: string[];
    video_15s?: string;
  };
  media?: ProductMedia[];
  // Новые поля для AI-студии
  description?: string;
  materials?: string[];
  dimensions?: { length?: number; width?: number; height?: number; unit?: "см" | "мм" | "м" };
  weight?: number;
  specs?: { id?: string; key: string; value: string }[];
  deliveryZone?: DeliveryZone;
  serviceMode?: ServiceMode;
  slots?: SlotTime[];
  instant?: boolean;
  minOrder?: number;
  restored?: boolean;
  fileFormat?: string;
  style?: string;
  color?: string;
  size?: string;
  animation?: {
    frames: string[];
    captions: string[];
    frameMs: number;
  };
  shopName?: string;
  sellerCity?: string;
  legalType?: string;
  inn?: string;
  avatar?: string;

}

/* ---------- работы в Студии Quantiform ---------- */
export interface WorkItem {
  id: string;
  type: "card" | "photo" | "seo" | "video" | "agent";
  /* Владелец работы — id аккаунта, создавшего её (Правило владения) */
  ownerId?: string;
  name: string;
  folder: string;
  spec: "qf" | "wb" | "ozon";
  createdAt: string;
  isDraft?: boolean;
  draftSavedAt?: string;
  manufacturer?: string;
  sku?: string;
  tags?: string[];
  updatedAt: string;
  preview: string;
  data: any;
}

export interface TeamMember { id: string; name: string; role: "Менеджер" | "Мастер" | "Кладовщик";
  email?: string; }

interface SellerAccountState {
  works: WorkItem[];
  saveWork: (w: Omit<WorkItem, "id" | "createdAt" | "updatedAt">) => string;
  updateWork: (id: string, patch: Partial<WorkItem>) => void;
  deleteWork: (id: string) => void;
  planIdsByAccount: Record<string, Record<SellerLegalType, string>>; /* key = accountId */
  setPlan: (accountId: string, t: SellerLegalType, id: string) => void;
  getPlan: (accountId: string, t: SellerLegalType) => string;
  transactions: SellerTx[];
  products: SellerProductItem[];
  team: TeamMember[];
  aiCardGens: Record<string, number>; /* месяц -> использовано */
  triggerAIGeneration: (id: string) => void;
  addProduct: (p: Omit<SellerProductItem, "id" | "createdAt"> & Partial<Pick<SellerProductItem, "id" | "createdAt">>) => void;
  removeProduct: (id: string) => void;
  toggleArchive: (id: string) => void;
  bulkSetPrice: (ids: string[], percent: number) => void;
  addMember: (m: Omit<TeamMember, "id">) => string | null;
  removeMember: (id: string) => void;
  requestWithdrawal: (amount: number) => void;
  incrementViews: (id: string) => void;
  updateProduct: (id: string, patch: Partial<SellerProductItem>) => void;
  migrateOwnerlessProducts: (uid: string) => void;
  recordSale: (t: { orderId: string; productPrice: number; commissionAmount: number }) => void;
  consumeAiCardGen: (month: string) => boolean;
}

/* ============================================================
   РЕЕСТР ПРОФИЛЕЙ ПРОДАВЦОВ (Проблемы №1 и №3)
   Профиль продавца хранится ПО id аккаунта: у каждого магазина —
   свои название, ИНН, город. Товар жёстко привязан к владельцу
   через ownerId; реквизиты продавца НЕ копируются в товар,
   а резолвятся из профиля «на лету» — карточка товара всегда
   зеркало актуального профиля.
   ============================================================ */
import { useAppStore } from "./store";
/* Правило владения: единая проверка «только владелец может мутировать» */
import { canMutate } from "./ownership";

const activeUserId = (): string => {
  try { return useAppStore.getState().session?.userId || ""; } catch { return ""; }
};

/* Профиль из реестра по id аккаунта (без проверки статуса) */
export function sellerProfileOf(uid: string): SellerProfile | null {
  if (!uid) return null;
  return useSellerReg.getState().profilesByAccount[uid] || null;
}

/* Текущий профиль = активная запись реестра для активного аккаунта.
   Если реестр пуст (legacy-данные), падаем обратно на активный стор
   useSellerReg — обратная совместимость без потери данных. */
export function currentSellerProfile(): SellerProfile | null {
  const uid = activeUserId();
  if (!uid) return null;
  const st = useSellerReg.getState();
  const rec = st.profilesByAccount[uid];
  if (rec && rec.status === "active") return rec;
  if (!rec && st.status === "active" && st.shopName) {
    return { ...st, accountId: uid } as SellerProfile;
  }
  return null;
}

/* Реквизиты продавца для подстановки при создании/публикации товара.
   Источник истины — профиль (реестр), а не снимок в товаре. */
export function sellerStampForProduct(): { shopName?: string; sellerCity?: string; legalType?: string; inn?: string; avatar?: string } {
  const uid = activeUserId();
  const p = (uid && useSellerReg.getState().profilesByAccount[uid]) || currentSellerProfile() || (useSellerReg.getState() as unknown as SellerProfile);
  return {
    shopName: p?.shopName || undefined,
    sellerCity: p?.city || undefined,
    legalType: p?.legalType || undefined,
    inn: p?.inn || undefined,
    avatar: p?.shopLogo || p?.masterAvatar || undefined,
  };
}

export const useSellerAccount = create<SellerAccountState>()(
  persist(
    (set, get) => ({
      works: [],
      saveWork: (w) => {
        const id = "w" + Date.now().toString(36);
        const now = new Date().toISOString();
        /* Правило владения: работа создаётся от имени активного аккаунта */
        set((s) => ({ works: [{ ...w, ownerId: activeUserId() || undefined, id, createdAt: now, updatedAt: now }, ...s.works] }));
        return id;
      },
      updateWork: (id, patch) => set((s) => ({ works: s.works.map((w) => (w.id === id && canMutate(w.ownerId) ? { ...w, ...patch, updatedAt: new Date().toISOString() } : w)) })),
      deleteWork: (id) => set((s) => ({ works: s.works.filter((w) => !(w.id === id && canMutate(w.ownerId))) })),
      planIdsByAccount: {},
      setPlan: (accountId, t, id) => set((s) => {
        const current = s.planIdsByAccount[accountId] || { self_employed: "free", ip: "free", ooo: "free" };
        return { 
          planIdsByAccount: { 
            ...s.planIdsByAccount, 
            [accountId]: { ...current, [t]: id } 
          } 
        };
      }),
      getPlan: (accountId, t) => {
        const accPlans = get().planIdsByAccount[accountId];
        return accPlans?.[t] || "free";
      },
      transactions: [],
      products: [],
      team: [],
      aiCardGens: {},
      addProduct: (p) => {
        /* Жёсткая привязка к владельцу: товар создаётся от имени активного аккаунта.
           Legacy-товары с сервера без ownerId мигрируют к текущему продавцу. */
        const uid = activeUserId();
        if (!p.ownerId && p.id && uid) p = { ...p, ownerId: uid };
        set((s) => ({
          products: [{ ...p, ownerId: p.ownerId || uid || undefined, id: p.id || "sp-" + Date.now(), createdAt: p.createdAt || new Date().toISOString() }, ...s.products],
        }));
      },
      removeProduct: (id) => set((s) => ({ products: s.products.filter((p) => !(p.id === id && canMutate(p.ownerId))) })),
      toggleArchive: (id) =>
        set((s) => ({ products: s.products.map((p) => (p.id === id && canMutate(p.ownerId) ? { ...p, archived: !p.archived } : p)) })),
      updateProduct: (id, patch) => {
        /* Защита: ownerId нельзя «перевесить» на другой аккаунт */
        const { ownerId: _ignored, ...safe } = patch as Partial<SellerProductItem>;
        void _ignored;
        /* Правило владения: редактировать товар может только его владелец */
        set((s) => ({ products: s.products.map((p) => (p.id === id && canMutate(p.ownerId) ? { ...p, ...safe } : p)) }));
      },
      migrateOwnerlessProducts: (uid) =>
        set((s) => ({ products: s.products.map((p) => (!p.ownerId && uid ? { ...p, ownerId: uid } : p)) })),
      triggerAIGeneration: (id: string) => {
        // 1. Сразу ставим статус "processing"
        set((s) => ({
          products: s.products.map((p) => (p.id === id ? { ...p, ai_status: "processing" as const, aiGenerated: true } : p))
        }));
        // 2. Имитируем фоновую работу AI (5 секунд)
        setTimeout(() => {
          set((s) => ({
            products: s.products.map((p) => {
              if (p.id === id) {
                return {
                  ...p,
                  ai_status: "ready" as const,
                  ai_assets: {
                    hero_image: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%231a1a1a' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3EHERO%3C/text%3E%3C/svg%3E",
                    info_slides: [
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%232d3748' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E1%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%234a5568' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E2%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%23718096' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E3%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%23a0aec0' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E4%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%23cbd5e0' width='800' height='800'/%3E%3Ctext fill='%23333' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E5%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%23e2e8f0' width='800' height='800'/%3E%3Ctext fill='%23333' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E6%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%23ed8936' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E7%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%2338a169' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E8%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%233182ce' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E9%3C/text%3E%3C/svg%3E",
                      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%23805ad5' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E10%3C/text%3E%3C/svg%3E"
                    ],
                    video_15s: "https://www.w3schools.com/html/mov_bbb.mp4"
                  }
                };
              }
              return p;
            })
          }));
        }, 5000);
      },
      incrementViews: (id) => set((s) => ({ products: s.products.map((p) => (p.id === id ? { ...p, views: (p.views || 0) + 1 } : p)) })),
      bulkSetPrice: (ids, percent) =>
        set((s) => ({
          products: s.products.map((p) =>
            ids.includes(p.id) ? { ...p, price: Math.max(1, Math.round((p.price * (100 + percent)) / 100)) } : p
          ),
        })),
      /* FIX typecheck: сигнатура интерфейса обещает возврат id созданного
         участника команды (string | null); возвращаем детерминированный id. */
      addMember: (m) => { const id = "tm-" + Date.now(); set((s) => ({ team: [...s.team, { ...m, id }] })); return id; },
      removeMember: (id) => set((s) => ({ team: s.team.filter((m) => m.id !== id) })),
      requestWithdrawal: (amount) =>
        set((s) => ({
          transactions: [
            {
              id: "t-" + Date.now(), date: new Date().toISOString(), kind: "withdraw", orderId: "W-" + Math.floor(100 + Math.random() * 900),
              productPrice: 0, commissionAmount: 0, sellerPayout: -amount,
            },
            ...s.transactions,
          ],
        })),
      recordSale: (t) =>
        set((s) => ({
          transactions: [
            {
              id: "t-" + Date.now(), date: new Date().toISOString(), kind: "sale", orderId: t.orderId,
              productPrice: t.productPrice, commissionAmount: t.commissionAmount, sellerPayout: t.productPrice - t.commissionAmount,
            },
            ...s.transactions,
          ],
        })),
      consumeAiCardGen: (month) => {
        const used = get().aiCardGens[month] || 0;
        set((s) => ({ aiCardGens: { ...s.aiCardGens, [month]: used + 1 } }));
        return true;
      },
    }),
    { name: "uyutart-seller-account-v3" }
  )
);

/* ---------- финансовые селекторы ---------- */
export const selectTurnover = (s: SellerAccountState) =>
  s.transactions.filter((t) => t.kind === "sale").reduce((sum, t) => sum + t.productPrice, 0);
export const selectCommissionSum = (s: SellerAccountState) =>
  s.transactions.filter((t) => t.kind === "sale").reduce((sum, t) => sum + t.commissionAmount, 0);
export const selectBalance = (s: SellerAccountState) =>
  s.transactions.reduce((sum, t) => sum + t.sellerPayout, 0);

/* ---------- экспорты для ProductWizard ---------- */
export const currentMonth = () => new Date().toISOString().slice(0, 7);
export const consumeAiCardGen = (month: string) => useSellerAccount.getState().consumeAiCardGen(month);

/* ============================================================
   СИНХРОНИЗАЦИЯ СОСТОЯНИЯ МЕЖДУ АККАУНТАМИ (Проблемы №1 и №3)
   Подписки на смену активной сессии:
   - при входе продавца загружаем ЕГО профиль из реестра;
   - legacy-товары без ownerId привязываем к текущему аккаунту;
   - при выходе сбрасываем активный профиль, чтобы следующий
     пользователь не увидел чужой кабинет.
   ============================================================ */
const sellerInitInFlight = new Map<string, Promise<void>>();

export function initSellerFromServer(uid: string): Promise<void> {
  if (!uid) return Promise.resolve();

  const existing = sellerInitInFlight.get(uid);
  if (existing) return existing;

  const task = initSellerFromServerOnce(uid).finally(() => {
    if (sellerInitInFlight.get(uid) === task) {
      sellerInitInFlight.delete(uid);
    }
  });

  sellerInitInFlight.set(uid, task);
  return task;
}

async function initSellerFromServerOnce(uid: string): Promise<void> {

  try {
    const sess = useAppStore.getState().session;
    if (sess?.userId !== uid || sess?.role !== "seller") return;

    const initialRevision = getSellerProfileRevision(uid);
    const local = useSellerReg.getState().profilesByAccount[uid] || ({} as Partial<SellerProfile>);

    let serverProfile: Record<string, any> = {};
    let legalInfo: Record<string, any> = {};

    try {
      const sp = await api.sellerProfileGet();
      if (sp && sp.ok && sp.profile && typeof sp.profile === "object") {
        serverProfile = sp.profile;
      }
      legalInfo = ((sp as any)?.legal_info && typeof (sp as any).legal_info === "object")
        ? (sp as any).legal_info
        : {};
    } catch {
      /* Сервер временно недоступен — используем локальные данные. */
    }

    const p = serverProfile;

    const textValue = (key: keyof SellerProfile, fallback = ""): any => {
      const remote = p[key as string];
      if (remote !== undefined && remote !== null && String(remote).trim() !== "") return remote;
      const cached = local[key];
      if (cached !== undefined && cached !== null && String(cached).trim() !== "") return cached;
      return fallback;
    };

    const arrayValue = (key: keyof SellerProfile): any[] => {
      const remote = p[key as string];
      if (Array.isArray(remote) && remote.length) return remote;
      const cached = local[key];
      return Array.isArray(cached) ? cached : [];
    };

    const validLegalType = (value: any): SellerLegalType | null =>
      value === "self_employed" || value === "ip" || value === "ooo" ? value : null;

    const legalType =
      validLegalType(p.legalType || p.legal_type) ||
      validLegalType(local.legalType) ||
      validLegalType(sess?.sellerType) ||
      "self_employed";

    let shopName = String(textValue("shopName", ""));
    let city = String(textValue("city", ""));
    let slug = String(textValue("slug", ""));
    let shopLogo = textValue("shopLogo", undefined);

    if (!shopName) {
      try {
        const r = await fetch("/api/shops", { credentials: "include" }).then((x) => x.json());
        const arr: any[] = Array.isArray(r) ? r : ((r && (r.shops || r.items)) || []);
        const shop = arr.find((x) =>
          String(x.id) === String(uid) ||
          String(x.owner_id || x.user_id || x.userId || "") === String(uid)
        );
        if (shop) {
          shopName = String(shop.name || "");
          city = city || String(shop.city || shop.sellerCity || "");
          slug = slug || String(shop.slug || "");
          shopLogo = shopLogo || shop.avatar_url || shop.avatarUrl || undefined;
        }
      } catch {
        /* Каталог магазинов недоступен — продолжаем с имеющимися данными. */
      }
    }

    const prof: SellerProfile = {
      ...local,
      ...p,
      accountId: uid,
      status: p.status || local.status || "active",
      legalType,
      shopName,
      contactName: String(textValue("contactName", sess?.name || "")),
      email: String(textValue("email", sess?.email || "")),
      phone: String(textValue("phone", sess?.phone || "")),
      city,
      inn: String(p.inn || legalInfo.inn || local.inn || ""),
      kpp: String(p.kpp || legalInfo.kpp || local.kpp || ""),
      ogrn: String(p.ogrn || legalInfo.ogrn || local.ogrn || ""),
      bankAccount: String(p.bankAccount || legalInfo.bankAccount || legalInfo.bankDetails || local.bankAccount || ""),
      legalName: String(p.legalName || legalInfo.legalName || local.legalName || ""),
      legalAddress: String(p.legalAddress || legalInfo.legalAddress || local.legalAddress || ""),
      shopLogo,
      masterAvatar: textValue("masterAvatar", undefined),
      slug,
      production_region: String(textValue("production_region", city)),
      production_city: String(textValue("production_city", city)),
      commissionRate: Number(p.commissionRate ?? local.commissionRate ?? getCommissionRate(legalType, "free")),
      submittedAt: String(textValue("submittedAt", new Date().toISOString())),
      isMaster: typeof p.isMaster === "boolean" ? p.isMaster : (local.isMaster ?? false),
      acceptsCustomOrders: typeof p.acceptsCustomOrders === "boolean"
        ? p.acceptsCustomOrders
        : (local.acceptsCustomOrders ?? true),
      masterName: String(textValue("masterName")),
      yearsExperience: String(textValue("yearsExperience")),
      businessStory: String(textValue("businessStory")),
      achievements: String(textValue("achievements")),
      categories: arrayValue("categories"),
      productionGallery: arrayValue("productionGallery"),
      videoTourUrl: String(textValue("videoTourUrl")),
      docs: p.docs && typeof p.docs === "object" ? p.docs : (local.docs || {}),
      auditLog: Array.isArray(p.auditLog) ? p.auditLog : (local.auditLog || []),
      verificationStatus: p.verificationStatus || local.verificationStatus,
      innValid: typeof p.innValid === "boolean" ? p.innValid : local.innValid,
      dataSource: p.dataSource || local.dataSource,
      changeReason: p.changeReason || local.changeReason,
      shopGeoMode: p.shopGeoMode || local.shopGeoMode || "city",
      shopGeoCities: arrayValue("shopGeoCities"),
      deliverySettings: p.deliverySettings || local.deliverySettings,
    };

    const currentSession = useAppStore.getState().session;
    if (
      currentSession?.userId !== uid ||
      currentSession?.role !== "seller" ||
      getSellerProfileRevision(uid) !== initialRevision
    ) {
      return;
    }

    useSellerReg.setState((st) => ({
      profilesByAccount: { ...st.profilesByAccount, [uid]: prof },
    }));

    useSellerReg.getState().loadProfile(uid);

  } catch {
    /* Ошибка загрузки профиля не должна ломать вход пользователя. */
  }
}
let lastSyncedSessionKey = "";
useAppStore.subscribe((st) => {
  const uid = st.session?.userId || "";
  const role = st.session?.role || "";
  if (!uid) {
    if (lastSyncedSessionKey) {
      try { useSellerReg.getState().clearActive(); } catch { /* noop */ }
      lastSyncedSessionKey = "";
    }
    return;
  }

  const sessionKey = `${role}:${uid}`;
  if (sessionKey === lastSyncedSessionKey) return;
  lastSyncedSessionKey = sessionKey;

  try {
    const reg = useSellerReg.getState();
    reg.clearActive();

    if (role === "seller") {
      if (reg.profilesByAccount[uid]) reg.loadProfile(uid);
      void initSellerFromServer(uid);
      /* Миграция legacy: товары без владельца -> текущий аккаунт */
      const acc = useSellerAccount.getState();
      if (acc.products.some((p) => !p.ownerId)) {
        acc.migrateOwnerlessProducts(uid);
      }
    }
  } catch { /* noop */ }
});



/* ==========================================================================
   НОВЫЕ ТИПЫ: Система заявок на доставку и установку (Крупногабарит / Еда)
   ========================================================================== */

/** Статусы заявки на доставку/установку */
export type DeliveryRequestStatus = "pending" | "confirmed" | "in_progress" | "completed" | "cancelled";

/** Настройки доставки и расписание конкретного магазина */
export interface ShopDeliverySettings {
  hasInstallation: boolean;      // Предлагает ли магазин установку (для дверей, окон и т.д.)
  installationTimeHours: number; // Среднее время установки (часов)
  deliveryCost: number;          // Базовая стоимость доставки
  nextAvailableDate: string;     // Ближайшая свободная дата (формат "YYYY-MM-DD")
  blockedDates: string[];        // Массив занятых дат: ["2024-11-21", "2024-11-25"]
}

/** Заявка на доставку и установку (привязывается к Order) */
export interface DeliveryRequest {
  id: string;
  shopId: string;          // ID магазина продавца
  orderId: string;         // Связь с основным заказом в корзине
  buyerName: string;       // Имя покупателя
  buyerPhone: string;      // ТЕЛЕФОН (обязательно для связи установщика)
  buyerAddress: string;    // Адрес доставки
  requestedDate: string;   // Дата, которую запросил покупатель
  confirmedDate?: string;  // Дата, которую подтвердил продавец
  status: DeliveryRequestStatus;
  itemsSummary: string;    // Краткое описание: "Дверь межкомнатная + 2 добора + наличники"
  totalPrice: number;      // Стоимость товаров + доставка + установка
  comment?: string;        // Комментарий покупателя (домофон, этаж и т.д.)
  createdAt: string;
  isClosed: boolean;       // Если true, заявку можно удалить (архив). Иначе - запрет на удаление.
}

/** Связь основного товара с обязательными комплектующими */
export interface RequiredAccessoryLink {
  mainProductId: string;       // ID основного товара (например, двери)
  accessoryProductIds: string[]; // ID обязательных дополнений (доборы, наличники)
  isStrictlyRequired: boolean; // Если true, нельзя оформить заказ без них
}
