/* ============================================================
   ЦИФРОВЫЕ ПРОДУКТЫ — модели данных (ТЗ §3)
   ============================================================ */
import digitalCatalog from "../../shared/digital-catalog.json";
import type { AICardAssets, AICardStatus } from "./aiCard";

export type DigitalProductType = keyof typeof digitalCatalog.types;
export const DIGITAL_UPLOAD_LIMIT_BYTES = digitalCatalog.limits.uploadBytes;
export const DIGITAL_REQUEST_LIMIT_BYTES = digitalCatalog.limits.requestBytes;
export const PREVIEW_FILE_FORMATS = digitalCatalog.previewFormats;
export type LicenseType = "personal" | "commercial" | "extended" | "editorial";

/* ---------- новые типы для Quantiform (Этап 12) ---------- */
export type ContainerType = "zip" | "pdf" | "license_key" | "shareable_link" | "demo_import" | "external_access";

export interface DeliveryConfig {
  maxDownloads: number;      /* -1 = unlimited, 5, 10 и т.д. */
  linkLifetime: "24h" | "7d" | "30d" | "lifetime";
}

export interface PriceVariants {
  personal?: number;
  commercial?: number;
  extended?: number;
}

export interface RequiredMedia {
  gallery: boolean;
  video: boolean;
  outputExample: boolean;
}

/** Один артефакт товара (файл, превью, миниатюра и т.д.) */
export interface DigitalFileEntry {
  url: string;
  name: string;
  mime: string;
  size: number;
  sha256?: string;
  thumb?: string;          /* URL миниатюры */
  status?: "ready" | "processing" | "failed" | "needs_conversion";
  needsConversion?: boolean;
  errorMessage?: string;   /* человеческий текст ошибки */
}

/** Реестр всех артефактов цифрового товара */
export interface DigitalFilesRegistry {
  product?: DigitalFileEntry;      /* приватный исходник */
  preview?: DigitalFileEntry;      /* публичное главное превью */
  gallery?: DigitalFileEntry[];    /* до 10 изображений */
  video?: DigitalFileEntry;        /* видео-превью */
  thumbs?: Record<string, string>; /* миниатюры для каталога */
  container?: DigitalFileEntry;    /* собранный контейнер доставки */
  meta?: Record<string, any>;      /* хеши, размеры, MIME, статусы */
}
export type DigitalProductStatus = "published" | "archived" | "draft";

export interface DigitalStats {
  downloads: number;
  revenue: number;
  rating: number;
  salesCount: number;
}

/** Базовый интерфейс любого цифрового продукта. */
export interface DigitalProduct {
  id: string;
  ownerId: string;
  type: DigitalProductType;
  title: string;
  description: string;
  price: number;              /* ₽ */
  licenseType: LicenseType;
  version: string;            /* "major.minor", напр. "1.0" */
  fileUrl: string;            /* приватный путь server/uploads/digital — НЕ отдаётся клиенту напрямую */
  previewUrl: string;         /* публичный путь /previews/... */
  previewMode?: "image" | "video" | "demo" | "3d";
  aiCover?: string;
  aiBullets?: string[];
  aiGenerated?: boolean;
  ai_status?: AICardStatus;
  ai_assets?: AICardAssets;
  step?: number;              /* шаг мастера (для восстановления черновика) */
  stats: DigitalStats;
  testDriveLimit: number;     /* бесплатных тестов на пару userId+productId, по умолчанию 2 */
  status: DigitalProductStatus;
  createdAt: string;
  containerType?: ContainerType;
  deliveryConfig?: DeliveryConfig;
  priceVariants?: PriceVariants;
  gallery?: string[];              /* до 10 изображений */
  videoPreviewUrl?: string;
  outputExamples?: string[];       /* для промптов */
  files?: DigitalFilesRegistry;    /* реестр артефактов (опционально = обратимая совместимость) */
  updatedAt: string;
}

/* ---------- специфичные расширения по типам ---------- */

export interface SiteProduct extends DigitalProduct {
  type: "site";
  techStack: string[];
  demoUrl?: string;
  includesSourceCode: boolean;
}

export type TargetAIModel = "gpt4" | "claude" | "midjourney" | "stable-diffusion" | "other";

export interface PromptProduct extends DigitalProduct {
  type: "prompt";
  /** Системный промт — секреты продавца. Сервер отдаёт ТОЛЬКО после покупки (hasDigitalAccess). */
  systemPrompt: string;
  exampleInputs: string[];
  exampleOutputs: string[];
  targetAI: TargetAIModel;
}

export type SkillFormat = "json" | "yaml" | "python";

export interface SkillProduct extends DigitalProduct {
  type: "skill";
  skillFormat: SkillFormat;
  compatibleAgents: string[];
  documentation: string;
}

export type ModelProvider = "openai" | "local" | "anthropic" | "other";

export interface AgentProduct extends DigitalProduct {
  type: "agent";
  /** Конфиг агента — секрет, выдаётся только покупателю через /content. */
  agentConfig: Record<string, unknown>;
  modelProvider: ModelProvider;
  requiresHosting: boolean;
  monthlyTokenLimit: number;
}

export type BillingCycle = "monthly" | "yearly";
export type SubscriptionTier = "basic" | "pro" | "enterprise";

export interface SubscriptionProduct extends DigitalProduct {
  type: "subscription";
  billingCycle: BillingCycle;
  includedProducts: string[];
  tier: SubscriptionTier;
  features: string[];
}

export interface Model3DProduct extends DigitalProduct {
  type: "3d_model";
  units?: string;
  printTechnology?: string;
}

export interface SoftwareProduct extends DigitalProduct {
  type: "software";
  techStack: string[];
  supportedPlatforms?: string[];
}

export interface GameProduct extends DigitalProduct {
  type: "game";
  platform: string;
  gameEngine?: string;
}

export interface GraphicsProduct extends DigitalProduct {
  type: "graphics";
  designApplications: string[];
  dimensions?: string;
}

export interface MusicProduct extends DigitalProduct {
  type: "music";
  genre: string;
  durationSeconds?: number;
  audioSampleUrl?: string;
}

export interface BookProduct extends DigitalProduct {
  type: "book";
  language: string;
  author?: string;
  pageCount?: number;
}

export interface CourseProduct extends DigitalProduct {
  type: "course";
  level: string;
  duration?: string;
  curriculum?: string[];
}

export interface EcosystemProduct extends DigitalProduct {
  type: "ecosystem";
  integrations: string[];
  agentConfig?: Record<string, unknown>;
}

export type AnyDigitalProduct =
  | SiteProduct | PromptProduct | SkillProduct | AgentProduct | SubscriptionProduct
  | Model3DProduct | SoftwareProduct | GameProduct | GraphicsProduct | MusicProduct
  | BookProduct | CourseProduct | EcosystemProduct;

/* ---------- покупки и доступ ---------- */

/** Единственный источник истины о праве доступа к продукту. */
export interface DigitalPurchase {
  id: string;
  userId: string;
  productId: string;
  purchasedAt: string;
  downloadCount: number;
  /** версия, купленная изначально (для бейджа «Доступно обновление») */
  purchasedVersion: string;
}

/* ---------- подписки как право доступа (§10) ---------- */

export type SubscriptionStatus = "active" | "cancelled" | "expired" | "past_due";

export interface Subscription {
  id: string;
  userId: string;
  planId: string;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  autoRenew: boolean;
  paymentMethodId?: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  price: number;               /* ₽ за период */
  billingCycle: BillingCycle;
  includedProducts: string[];
  features: string[];
  tier: SubscriptionTier;
}

/** Три публичных тарифа подписки на каталог цифровых продуктов. */
export const DIGITAL_SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: "basic", name: "Basic", price: 990, billingCycle: "monthly",
    includedProducts: [], tier: "basic",
    features: ["Доступ к базовому каталогу подписки", "До 5 скачиваний в месяц", "Обновления включённых продуктов"],
  },
  {
    id: "pro", name: "Pro", price: 2490, billingCycle: "monthly",
    includedProducts: [], tier: "pro",
    features: ["Полный каталог подписки", "Безлимитные скачивания", "Ранний доступ к новинкам", "Приоритетная поддержка"],
  },
  {
    id: "enterprise", name: "Enterprise", price: 19900, billingCycle: "yearly",
    includedProducts: [], tier: "enterprise",
    features: ["Всё из Pro", "Коммерческая лицензия включена", "Персональный менеджер", "API-доступ к каталогу"],
  },
];

/* ---------- история версий (§11) ---------- */

export interface ProductVersion {
  id: string;
  productId: string;
  version: string;
  fileUrl: string;
  releasedAt: string;
}

/* ---------- цветовые акценты типов (ТЗ §14, Gumroad/PromptBase style) ---------- */

export const DIGITAL_TYPE_META: Record<DigitalProductType, { label: string; accentClass: string; icon: string }> = {
  site:         { label: "Сайт/шаблон",         accentClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400", icon: "🌐" },
  prompt:       { label: "Промт",               accentClass: "bg-violet-500/15 text-violet-600 dark:text-violet-400",     icon: "💬" },
  skill:        { label: "Скилл",               accentClass: "bg-orange-500/15 text-orange-600 dark:text-orange-400",     icon: "⚙️" },
  agent:        { label: "ИИ-агент",            accentClass: "bg-blue-500/15 text-blue-600 dark:text-blue-400",           icon: "🤖" },
  subscription: { label: "Подписка",            accentClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400",        icon: "🎫" },
  "3d_model":   { label: "3D-модель",           accentClass: "bg-teal-500/15 text-teal-600 dark:text-teal-400",          icon: "🧊" },
  software:     { label: "Программа/код",       accentClass: "bg-slate-500/15 text-slate-600 dark:text-slate-400",       icon: "💻" },
  game:         { label: "Игра/приложение",     accentClass: "bg-pink-500/15 text-pink-600 dark:text-pink-400",          icon: "🎮" },
  graphics:     { label: "Графика/дизайн",      accentClass: "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400", icon: "🎨" },
  music:        { label: "Музыка/звук",         accentClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400",          icon: "🎵" },
  book:         { label: "Книга/аудиокнига",    accentClass: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400",    icon: "📚" },
  course:       { label: "Курс/знания",         accentClass: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400",          icon: "🎓" },
  ecosystem:    { label: "Экосистема/автоматизация", accentClass: "bg-lime-500/15 text-lime-600 dark:text-lime-400",     icon: "🔗" },
};


/* ============================================================
   МАППИНГ КАТЕГОРИЙ DIGITAL К ФОРМАТАМ ТОВАРА (этап 2)
   Каждая категория группы digital имеет свой набор полей,
   допустимых файлов, режим лицензии и тест-драйва.
   ============================================================ */
export interface DigitalFormatDescriptor {
  types: DigitalProductType[];
  label: string;
  allowedExtensions: string[];
  hasTestDrive: boolean;
  defaultLicense: LicenseType;
  hasVersion: boolean;
  previewModes: Array<"image" | "video" | "demo" | "3d">;
}

const typeEntries = Object.entries(digitalCatalog.types) as Array<
  [DigitalProductType, (typeof digitalCatalog.types)[DigitalProductType]]
>;

export const digitalFormatByType = Object.fromEntries(
  typeEntries.map(([type, descriptor]) => [type, descriptor])
) as Record<DigitalProductType, (typeof digitalCatalog.types)[DigitalProductType]>;

export const digitalFormatByCategory = Object.fromEntries(
  Object.entries(digitalCatalog.categories).map(([category, types]) => {
    const mappedTypes = types as DigitalProductType[];
    const first = digitalFormatByType[mappedTypes[0]];
    return [category, {
      types: mappedTypes,
      label: first.label,
      allowedExtensions: [...new Set(mappedTypes.flatMap((type) => digitalFormatByType[type].allowedExtensions))],
      hasTestDrive: mappedTypes.some((type) => digitalFormatByType[type].hasTestDrive),
      defaultLicense: first.defaultLicense,
      hasVersion: mappedTypes.some((type) => digitalFormatByType[type].hasVersion),
      previewModes: [...new Set(mappedTypes.flatMap((type) => digitalFormatByType[type].previewModes))],
    }];
  })
) as Record<string, DigitalFormatDescriptor>;

/**
 * Единая точка правды: категория → тип цифрового товара.
 * Возвращает null, если категории нет в таблице (для валидации).
 */
export function getTypeFromCategory(categorySlug: string, preferredType?: DigitalProductType): DigitalProductType | null {
  const mappedTypes = digitalCatalog.categories[categorySlug as keyof typeof digitalCatalog.categories] as DigitalProductType[] | undefined;
  if (!mappedTypes) return null;
  if (preferredType) return mappedTypes.includes(preferredType) ? preferredType : null;
  return mappedTypes.length === 1 ? mappedTypes[0] : null;
}

/**
 * Обратное отображение: тип → список категорий.
 */
export function getCategoriesByType(type: DigitalProductType): string[] {
  return Object.keys(digitalFormatByCategory)
    .filter((slug) => digitalFormatByCategory[slug].types.includes(type));
}

export const CONTAINER_META: Record<string, { label: string; icon: string; sellerUploads: string; buyerReceives: string }> = {
  zip: { label: "ZIP-архив", icon: "📦", sellerUploads: "Один .zip с README и файлами", buyerReceives: "Ссылка на скачивание ZIP" },
  pdf: { label: "PDF / документ", icon: "📄", sellerUploads: "PDF, EPUB или Markdown", buyerReceives: "Ссылка на скачивание документа" },
  license_key: { label: "Лицензионный ключ", icon: "🔑", sellerUploads: "Файл + генератор ключей", buyerReceives: "Ключ + файл + инструкция по активации" },
  shareable_link: { label: "Ссылка на дублирование", icon: "🔗", sellerUploads: "Публичная ссылка на шаблон", buyerReceives: "Ссылка + инструкция по дублированию" },
  demo_import: { label: "Demo + импорт", icon: "🌐", sellerUploads: "Demo URL + файл импорта", buyerReceives: "Доступ к demo + файл импорта в один клик" },
  external_access: { label: "Внешний доступ", icon: "🚀", sellerUploads: "URL или API-ключ", buyerReceives: "Доступ к сервису + документация" },
};

export const LICENSE_DESCRIPTIONS: Record<string, string> = {
  personal: "Только для личного использования. Нельзя использовать в коммерческих проектах или перепродавать.",
  commercial: "Можно использовать в коммерческих проектах. Нельзя перепродавать в исходном виде.",
  extended: "Расширенная лицензия: можно использовать в продуктах на продажу (например, в шаблонах, играх, приложениях).",
  editorial: "Только для редакционного использования (новости, обзоры, критика). Нельзя использовать в рекламе или коммерции.",
};


export const LICENSE_LABELS: Record<LicenseType, string> = {
  personal: "Личное использование",
  commercial: "Коммерческое использование",
  extended: "Расширенная (перепродажа в составе продукта)",


  editorial: "Редакционная (новости/обзоры)",
};

/** Разрешённые форматы файлов продукта по типу (валидация мастера создания). */
export const ALLOWED_FILE_FORMATS = Object.fromEntries(
  typeEntries.map(([type, descriptor]) => [type, descriptor.allowedExtensions])
) as Record<DigitalProductType, string[]>;
