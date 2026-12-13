/* ============================================================
   ЦИФРОВЫЕ ПРОДУКТЫ — модели данных (ТЗ §3)

   Пять базовых типов: site | prompt | skill | agent | subscription.
   Каждый продукт — самостоятельная сущность со строгим владельцем
   (ownerId), приватным файлом (fileUrl, вне публичной зоны),
   публичным превью (previewUrl), ценой, лицензией и версией.
   ============================================================ */

export type DigitalProductType =
  | "site"          // Сайты и шаблоны
  | "prompt"        // Промты и промт-наборы
  | "skill"         // ИИ-скиллы
  | "agent"         // ИИ-агенты
  | "subscription"  // Подписки и доступы
  | "3d_model"      // 3D-модели и файлы печати
  | "software"      // Программы и код
  | "game"          // Игры и приложения
  | "graphics"      // Графика и дизайн
  | "music"         // Музыка и звук
  | "book"          // Цифровые книги и аудиокниги
  | "course"        // Курсы и знания
  | "ecosystem";    // Экосистемы и автоматизации
export type LicenseType = "personal" | "commercial" | "resell";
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
  step?: number;              /* шаг мастера (для восстановления черновика) */
  stats: DigitalStats;
  testDriveLimit: number;     /* бесплатных тестов на пару userId+productId, по умолчанию 2 */
  status: DigitalProductStatus;
  createdAt: string;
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

export type AnyDigitalProduct =
  | SiteProduct | PromptProduct | SkillProduct | AgentProduct | SubscriptionProduct;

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
  type: DigitalProductType;           // базовый тип (site/prompt/agent/...)
  label: string;                       // отображаемое название
  requiredFields: string[];            // обязательные поля
  allowedExtensions: string[];         // допустимые расширения файлов
  hasTestDrive: boolean;               // есть ли тест-драйв
  defaultLicense: LicenseType;         // лицензия по умолчанию
  hasVersion: boolean;                 // версионируется ли
  previewMode: "image" | "video" | "demo"; // режим превью
}

export const digitalFormatByCategory: Record<string, DigitalFormatDescriptor> = {
  sites_templates: {
    type: "site",
    label: "Сайт / шаблон",
    requiredFields: ["techStack", "demoUrl"],
    allowedExtensions: ["zip", "glb", "mp4", "html", "css", "js"],
    hasTestDrive: false,
    defaultLicense: "commercial",
    hasVersion: true,
    previewMode: "demo",
  },
  ai_agents: {
    type: "agent",
    label: "ИИ-агент / скилл",
    requiredFields: ["agentConfig", "modelProvider"],
    allowedExtensions: ["json", "yaml", "zip", "py"],
    hasTestDrive: true,
    defaultLicense: "commercial",
    hasVersion: true,
    previewMode: "demo",
  },
  prompts: {
    type: "prompt",
    label: "Промт / набор промтов",
    requiredFields: ["systemPrompt", "targetAI"],
    allowedExtensions: ["txt", "json", "yaml", "md"],
    hasTestDrive: true,
    defaultLicense: "personal",
    hasVersion: true,
    previewMode: "image",
  },
  software: {
    type: "software",
    label: "Программа / код",
    requiredFields: ["techStack"],
    allowedExtensions: ["zip", "exe", "msi", "dmg", "appimage", "py", "js", "ts"],
    hasTestDrive: false,
    defaultLicense: "commercial",
    hasVersion: true,
    previewMode: "image",
  },
  games_apps: {
    type: "game",
    label: "Игра / приложение",
    requiredFields: ["techStack"],
    allowedExtensions: ["zip", "apk", "exe", "dmg", "itch"],
    hasTestDrive: true,
    defaultLicense: "personal",
    hasVersion: true,
    previewMode: "video",
  },
  models_3d: {
    type: "3d_model",
    label: "3D-модель / файл печати",
    requiredFields: [],
    allowedExtensions: ["stl", "3mf", "obj", "blend", "fbx"],
    hasTestDrive: false,
    defaultLicense: "personal",
    hasVersion: true,
    previewMode: "image",
  },
  graphics: {
    type: "graphics",
    label: "Графика / дизайн",
    requiredFields: [],
    allowedExtensions: ["svg", "ai", "psd", "png", "jpg", "pdf"],
    hasTestDrive: false,
    defaultLicense: "commercial",
    hasVersion: true,
    previewMode: "image",
  },
  music_sound: {
    type: "music",
    label: "Музыка / звук",
    requiredFields: [],
    allowedExtensions: ["mp3", "wav", "flac", "ogg", "aac"],
    hasTestDrive: false,
    defaultLicense: "personal",
    hasVersion: true,
    previewMode: "video",
  },
  digital_books: {
    type: "book",
    label: "Книга / аудиокнига",
    requiredFields: [],
    allowedExtensions: ["epub", "pdf", "mobi", "azw3", "mp3"],
    hasTestDrive: false,
    defaultLicense: "personal",
    hasVersion: true,
    previewMode: "image",
  },
  courses: {
    type: "course",
    label: "Курс / знания",
    requiredFields: [],
    allowedExtensions: ["zip", "mp4", "pdf", "html"],
    hasTestDrive: false,
    defaultLicense: "personal",
    hasVersion: true,
    previewMode: "video",
  },
  ecosystems: {
    type: "ecosystem",
    label: "Экосистема / автоматизация",
    requiredFields: ["agentConfig"],
    allowedExtensions: ["json", "yaml", "zip"],
    hasTestDrive: false,
    defaultLicense: "commercial",
    hasVersion: true,
    previewMode: "demo",
  },
  subscriptions: {
    type: "subscription",
    label: "Подписка / доступ",
    requiredFields: ["billingCycle", "includedProducts"],
    allowedExtensions: ["json"],
    hasTestDrive: false,
    defaultLicense: "personal",
    hasVersion: false,
    previewMode: "image",
  },
};

/**
 * Единая точка правды: категория → тип цифрового товара.
 * Возвращает null, если категории нет в таблице (для валидации).
 */
export function getTypeFromCategory(categorySlug: string): DigitalProductType | null {
  const desc = digitalFormatByCategory[categorySlug];
  return desc ? desc.type : null;
}

/**
 * Обратное отображение: тип → список категорий.
 */
export function getCategoriesByType(type: DigitalProductType): string[] {
  return Object.keys(digitalFormatByCategory)
    .filter((slug) => digitalFormatByCategory[slug].type === type);
}

export const LICENSE_LABELS: Record<LicenseType, string> = {
  personal: "Личное использование",
  commercial: "Коммерческое использование",
  resell: "Перепродажа разрешена",
};

/** Разрешённые форматы файлов продукта по типу (валидация мастера создания). */
export const ALLOWED_FILE_FORMATS: Record<DigitalProductType, string[]> = {
  site: ["zip", "glb", "mp4"],
  prompt: ["txt", "json", "yaml"],
  skill: ["json", "yaml", "zip"],
  agent: ["json", "yaml", "zip", "py"],
  subscription: ["json"],
  "3d_model": ["stl", "3mf", "obj", "blend", "fbx"],
  software: ["zip", "exe", "msi", "dmg", "appimage", "py", "js", "ts"],
  game: ["zip", "apk", "exe", "dmg"],
  graphics: ["svg", "ai", "psd", "png", "jpg", "pdf"],
  music: ["mp3", "wav", "flac", "ogg", "aac"],
  book: ["epub", "pdf", "mobi", "azw3", "mp3"],
  course: ["zip", "mp4", "pdf", "html"],
  ecosystem: ["json", "yaml", "zip"],
};
