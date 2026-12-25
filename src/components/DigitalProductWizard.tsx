
/* ============================================================
   DigitalProductWizard — пятишаговый мастер создания/редактирования
   цифрового продукта (ТЗ §5). Стиль: Gumroad / PromptBase, тёмная
   тема, акцентный цвет по типу продукта (§14).

   Шаги: 1 тип → 2 базовые поля → 3 файлы (приватный + превью) →
         4 специфичные поля типа → 5 сводка и публикация.

   Файл продукта уходит на POST /api/digital/upload в приватное
   хранилище server/uploads/digital (путь клиенту НЕ возвращается
   как публичный URL — только приватный ключ fileUrl для записи).
   Превью — на POST /api/digital/preview (публично, с водяным
   знаком, нанесённым на сервере).

   На мобильных открывается полноэкранно; между шагами работает
   свайп (touch-жесты), кнопки Назад/Далее, индикатор «Шаг N из 5».
   ============================================================ */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DigitalProductApiError, useDigitalStore } from "../lib/digital";
import { useAppStore } from "../lib/store";
import type {
  DigitalProduct, DigitalProductType, LicenseType, TargetAIModel, SkillFormat,
  ModelProvider, BillingCycle, SubscriptionTier,
} from "../types/digital";
import { DIGITAL_TYPE_META, ALLOWED_FILE_FORMATS, LICENSE_LABELS, LICENSE_DESCRIPTIONS, digitalFormatByType, PREVIEW_FILE_FORMATS } from "../types/digital";
import { Btn, Field } from "./ui";
import { DigitalViewer, FilePreviewModal, ViewerKind, VideoViewer, ChatSimulator } from "./viewers";
import { Sparkles } from "lucide-react";
import digitalCatalog from "../../shared/digital-catalog.json";
import OverlimitPackModal from "./OverlimitPackModal";
import { useTariffStore, LimitReachedError } from "../lib/tariff";
import { DigitalUploadError, uploadDigitalAsset } from "../lib/digitalUpload";

const TYPE_CARDS: Array<{ t: DigitalProductType; title: string; desc: string }> = [
  { t: "site", title: "Сайт и шаблон", desc: "Готовый сайт, лендинг или шаблон с исходниками и демо." },
  { t: "prompt", title: "Промт / набор промтов", desc: "Системные промты для GPT-4, Claude, Midjourney и др." },
  { t: "skill", title: "Скилл для ИИ-агента", desc: "Модуль расширения агента: JSON, YAML или Python." },
  { t: "agent", title: "Готовый ИИ-агент", desc: "Автономный агент с конфигурацией и лимитами токенов." },
  { t: "subscription", title: "Подписка на каталог", desc: "Право доступа к подборке продуктов на период." },
  { t: "3d_model", title: "3D-модель", desc: "STL, 3MF и OBJ для 3D-печати и ЧПУ. Покупатель скачивает файл после оплаты." },
  { t: "software", title: "Программа / код", desc: "Исходный код, скрипты, утилиты и приложения." },
  { t: "game", title: "Игра / приложение", desc: "Готовые игры, мобильные приложения и интерактивные проекты." },
  { t: "graphics", title: "Графика / дизайн", desc: "Иллюстрации, иконки, шаблоны и дизайн-макеты." },
  { t: "music", title: "Музыка / звук", desc: "Аудио, звуковые эффекты, музыкальные треки и сэмплы." },
  { t: "book", title: "Книга / аудиокнига", desc: "Электронные книги, аудиокниги и методички." },
  { t: "course", title: "Курс / знания", desc: "Обучающие материалы, курсы и уроки." },
  { t: "ecosystem", title: "Экосистема / автоматизация", desc: "Комплексные решения и автоматизации для бизнеса." },];

export const emptyDraft = () => ({
  type: "" as DigitalProductType | "",
  title: "", description: "", price: "", licenseType: "personal" as LicenseType, version: "1.0",
  fileUrl: "", fileName: "", previewUrl: "", previewName: "", preview3dUrl: "", preview3dName: "", testDriveLimit: 2,
  deliveryConfig: null as { maxDownloads: number; linkLifetime: string } | null,
  priceVariants: null as { personal?: number; commercial?: number; extended?: number } | null,
  gallery: [] as string[], videoPreviewUrl: "", outputExamples: [] as string[],
  previewMode: "image" as "image" | "video" | "demo" | "3d",
  step: 1,
  containerType: "",
  aiCover: "", aiBullets: [] as string[],
  /* site */ techStack: "", demoUrl: "", includesSourceCode: false,
  /* prompt */ systemPrompt: "", exampleInputs: [""], exampleOutputs: [""], targetAI: "gpt4" as TargetAIModel,
  /* skill */ skillFormat: "json" as SkillFormat, compatibleAgents: "", documentation: "",
  /* agent */ agentConfig: "{}", modelProvider: "openai" as ModelProvider, requiresHosting: false, monthlyTokenLimit: 1000000,
  /* subscription */ billingCycle: "monthly" as BillingCycle, includedProducts: "", tier: "basic" as SubscriptionTier, features: "",
  /* 3D */ units: "mm", printTechnology: "",
  /* software */ supportedPlatforms: "",
  /* game */ platform: "", gameEngine: "",
  /* graphics */ designApplications: "", dimensions: "",
  /* music */ genre: "", durationSeconds: "",
  /* book */ language: "ru", author: "", pageCount: "",
  /* course */ level: "beginner", courseDuration: "", curriculum: "",
  /* ecosystem */ integrations: "",
  files: undefined,
});
type Draft = ReturnType<typeof emptyDraft>;

function previewExtensionsForModes(modes: string[]): string[] {
  return modes
    .filter((mode): mode is keyof typeof PREVIEW_FILE_FORMATS => mode in PREVIEW_FILE_FORMATS)
    .flatMap((mode) => PREVIEW_FILE_FORMATS[mode]);
}

interface Props {
  open: boolean;
  editId: string | null;          /* id продукта в режиме редактирования */
  onClose: (createdId?: string) => void;
}

export function buildDigitalPayload(d: any) {
    const base: Partial<DigitalProduct> & Record<string, unknown> = {
      type: d.type as DigitalProductType, title: d.title.trim(), description: d.description.trim(),
      price: Number(d.price), licenseType: d.licenseType, version: d.version || "1.0",
      fileUrl: d.fileUrl, previewUrl: d.previewUrl, preview3dUrl: d.preview3dUrl || undefined, previewMode: d.previewMode, testDriveLimit: Number(d.testDriveLimit) || 2,
      deliveryConfig: d.deliveryConfig || undefined,
      priceVariants: d.priceVariants || undefined,
      aiCover: d.aiCover || undefined, aiBullets: d.aiBullets || [],
      gallery: d.gallery?.filter(Boolean) || undefined, videoPreviewUrl: d.videoPreviewUrl || undefined, outputExamples: d.outputExamples?.filter(Boolean) || undefined,
      step: d.step ?? 1,
      containerType: d.containerType || undefined,
    };
    if (d.type === "site") Object.assign(base, { techStack: splitList(d.techStack), demoUrl: d.demoUrl.trim() || undefined, includesSourceCode: d.includesSourceCode });
    if (d.type === "prompt") Object.assign(base, { systemPrompt: d.systemPrompt, exampleInputs: d.exampleInputs.filter(Boolean), exampleOutputs: d.exampleOutputs.filter(Boolean), targetAI: d.targetAI });
    if (d.type === "skill") Object.assign(base, { skillFormat: d.skillFormat, compatibleAgents: splitList(d.compatibleAgents), documentation: d.documentation });
    if (d.type === "agent") Object.assign(base, { agentConfig: safeJson(d.agentConfig), modelProvider: d.modelProvider, requiresHosting: d.requiresHosting, monthlyTokenLimit: Number(d.monthlyTokenLimit) || 0 });
    if (d.type === "subscription") Object.assign(base, { billingCycle: d.billingCycle, includedProducts: splitList(d.includedProducts), tier: d.tier, features: d.features.split("\n").map((x: string) => x.trim()).filter(Boolean) });
    if (d.type === "3d_model") Object.assign(base, { units: d.units, printTechnology: d.printTechnology });
    if (d.type === "software") Object.assign(base, { techStack: splitList(d.techStack), supportedPlatforms: splitList(d.supportedPlatforms) });
    if (d.type === "game") Object.assign(base, { platform: d.platform.trim(), gameEngine: d.gameEngine.trim() || undefined });
    if (d.type === "graphics") Object.assign(base, { designApplications: splitList(d.designApplications), dimensions: d.dimensions.trim() || undefined });
    if (d.type === "music") Object.assign(base, { genre: d.genre.trim(), durationSeconds: Number(d.durationSeconds) || undefined });
    if (d.type === "book") Object.assign(base, { language: d.language.trim(), author: d.author.trim() || undefined, pageCount: Number(d.pageCount) || undefined });
    if (d.type === "course") Object.assign(base, { level: d.level, duration: d.courseDuration.trim() || undefined, curriculum: d.curriculum.split("\n").map((x: string) => x.trim()).filter(Boolean) });
    if (d.type === "ecosystem") Object.assign(base, { integrations: splitList(d.integrations) });
  return base;
}

export function DigitalTypeCards({ value, onChange }: { value: string; onChange: (t: DigitalProductType) => void }) {
  return (
            <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-3 gap-3">
              {TYPE_CARDS.map((c) => {
                const meta = DIGITAL_TYPE_META[c.t];
                const sel = value === c.t;
                return (
                  <button type="button" key={c.t} onClick={() => onChange(c.t)}
                    className={`qf-glow-hover text-left rounded-2xl border p-4 min-h-[44px] transition-all cursor-pointer ${sel ? "border-transparent ring-2 shadow-lift" : "border-line-soft bg-surface hover:-translate-y-0.5"}`}
                    style={sel ? { ["--tw-ring-color" as string]: "var(--color-accent)", background: "var(--color-dark)", color: "var(--color-cream)" } : undefined}>
                    <span className={`inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full mb-2 ${meta.accentClass}`}>{meta.icon} {meta.label}</span>
                    <p className="font-display font-bold text-[15px] mb-1">{c.title}</p>
                    <p className={`text-[12px] ${sel ? "opacity-80" : "text-ink-soft"}`}>{c.desc}</p>
                  </button>
                );
              })}
            </div>
  );
}

export function DigitalProductBasics({ d, set }: any) {
  const [showLicenseMatrix, setShowLicenseMatrix] = useState(false);
  return (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Заголовок (5–100 символов)" required>
                <input className="field" value={d.title} onChange={(e) => set("title", e.target.value)} maxLength={100} placeholder="Напр.: GPT-промт «Юридический анализ договоров»" />
              </Field>
              <Field label="Описание (20–2000 символов)" required>
                <textarea className="field min-h-[120px]" value={d.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} placeholder="Что входит, для кого, как использовать…" />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Цена, ₽ (0–1 000 000)" required>
                  <input className="field" type="number" inputMode="numeric" min={0} max={1000000} value={d.price} onChange={(e) => set("price", e.target.value)} placeholder="990" />
                </Field>
              <Field label="Тип лицензии" required>
                <div className="space-y-2">
                  <select className="field" value={d.licenseType} onChange={(e) => set("licenseType", e.target.value as LicenseType)}>
                    {(digitalFormatByType[d.type as DigitalProductType]?.licenseTypes || Object.keys(LICENSE_LABELS)).map((l) => (
                      <option key={l} value={l}>{LICENSE_LABELS[l as LicenseType]}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-ink-soft">{LICENSE_DESCRIPTIONS[d.licenseType]}</p>
                </div>
              </Field>
              </div>
              <Field label="Версия (major.minor)">
                <input className="field" value={d.version} onChange={(e) => set("version", e.target.value)} placeholder="1.0" pattern="\d+\.\d+" />
              </Field>
              {d.type && (digitalCatalog.types as any)[d.type]?.delivery?.model !== "access" && digitalFormatByType[d.type as DigitalProductType]?.deliveryLimits && (
                <div className="rounded-xl border border-line-soft bg-surface p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute mb-3">🚚 Условия доставки</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Лимит скачиваний">
                      <select className="field" value={d.deliveryConfig?.maxDownloads ?? digitalFormatByType[d.type as DigitalProductType].deliveryLimits.maxDownloads}
                        onChange={(e) => set("deliveryConfig", { ...d.deliveryConfig, maxDownloads: Number(e.target.value) })}>
                        <option value={-1}>Безлимит</option>
                        {[5, 10, 20, 50].map((n) => <option key={n} value={n}>{n} скачиваний</option>)}
                      </select>
                    </Field>
                    <Field label="Срок жизни ссылки">
                      <select className="field" value={d.deliveryConfig?.linkLifetime ?? digitalFormatByType[d.type as DigitalProductType].deliveryLimits.linkLifetime}
                        onChange={(e) => set("deliveryConfig", { ...d.deliveryConfig, linkLifetime: e.target.value })}>
                        {["24h", "7d", "30d", "lifetime"].map((v) => (
                          <option key={v} value={v}>{v === "lifetime" ? "Бессрочно" : v === "24h" ? "24 часа" : v === "7d" ? "7 дней" : "30 дней"}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <p className="text-[11px] text-ink-soft mt-2">Покупатель сможет скачать товар ограниченное число раз в течение указанного срока.</p>
                </div>
              )}
              {d.type && (digitalFormatByType[d.type as DigitalProductType]?.licenseTypes || []).length > 1 && (
                <div className="rounded-xl border border-line-soft bg-surface p-4">
                  <button type="button" onClick={() => setShowLicenseMatrix((v) => !v)}
                    className="w-full flex items-center justify-between text-[12px] font-bold text-ink cursor-pointer min-h-[44px]">
                    <span>💰 Дополнительные лицензии и цены</span>
                    <span className="text-ink-mute">{showLicenseMatrix ? "▾" : "▸"}</span>
                  </button>
                  <p className="text-[11px] text-ink-soft mt-1">Базовая цена для «{LICENSE_LABELS[d.licenseType as LicenseType]}» задана выше. Указывайте цены других лицензий, только если продаёте их.</p>
                  {showLicenseMatrix && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                      {(digitalFormatByType[d.type as DigitalProductType]?.licenseTypes || []).filter((l) => l !== d.licenseType).map((license) => (
                        <Field key={license} label={LICENSE_LABELS[license as LicenseType]}>
                          <input className="field" type="number" inputMode="numeric" min={0} max={1000000}
                            value={d.priceVariants?.[license as keyof typeof d.priceVariants] ?? ""}
                            onChange={(e) => set("priceVariants", { ...d.priceVariants, [license]: Number(e.target.value) || undefined })}
                            placeholder="Не продаётся" />
                        </Field>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {(d.type === "prompt" || d.type === "agent") && (
                <Field label="Лимит бесплатных тест-драйвов">
                  <input className="field" type="number" inputMode="numeric" min={0} max={10} value={d.testDriveLimit} onChange={(e) => set("testDriveLimit", Number(e.target.value))} />
                </Field>
              )}
            </div>
  );
}

export function DigitalProductFields({ d, set, editing, showFiles, showTypeFields }: any) {
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewModalKind, setPreviewModalKind] = useState<ViewerKind>("image");
  const [previewModalUrl, setPreviewModalUrl] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const previewConfig = d.type ? digitalFormatByType[d.type as DigitalProductType] : null;
  const sessionUserId = useAppStore((state) => state.session?.userId);
  const allProductsForSubs = useDigitalStore((state) => state.products);
  const myPurchasesForSubs = useMemo(
    () => allProductsForSubs.filter((product) => product.ownerId === sessionUserId && product.type !== "subscription"),
    [allProductsForSubs, sessionUserId]
  );
  const uploadProductFile = async (f: File) => {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    const allowed = d.type ? ALLOWED_FILE_FORMATS[d.type as DigitalProductType] : [];
    if (allowed.length && !allowed.includes(ext)) { alert(`Формат .${ext} недопустим для типа «${d.type}». Разрешены: ${allowed.join(", ")}`); return; }
    setBusy(true);
    try {
      const fileUrl = await uploadDigitalAsset("product", f, d.type as DigitalProductType);
      set("fileUrl", fileUrl);
      set("fileName", f.name);
    } catch (error) {
      alert(error instanceof DigitalUploadError ? error.message : "Не удалось загрузить файл.");
      console.error("[digital product file] upload failed", { filename: f.name, error });
    } finally {
      setBusy(false);
    }
  };

  const uploadMedia = async (f: File) => {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    const imageExts = ["png", "jpg", "jpeg", "webp"];
    const videoExts = ["mp4", "webm"];
    const model3dExts = ["glb", "gltf", "stl", "3mf", "obj"];
    if (imageExts.includes(ext)) {
      await uploadPreview(f);
    } else if (model3dExts.includes(ext)) {
      await uploadPreview3d(f);
    } else if (videoExts.includes(ext)) {
      await uploadVideo(f);
    } else {
      alert("Формат ." + ext + " не поддерживается. Разрешены: png, jpg, jpeg, webp, mp4, webm, glb, gltf, stl, 3mf, obj.");
    }
  };

  const uploadPreview = async (f: File) => {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    const previewKinds = Object.keys(PREVIEW_FILE_FORMATS) as Array<keyof typeof PREVIEW_FILE_FORMATS>;
    const kind = previewKinds.find((candidate) => PREVIEW_FILE_FORMATS[candidate].includes(ext));
    if (kind !== "image") {
      const allowed = ["png", "jpg", "jpeg", "webp"];
      alert(`Этот формат нельзя использовать для превью товара «${d.type || "не выбран"}». Разрешены: ${allowed.join(", ") || "сначала выберите тип товара"}.`);
      return;
    }
    setBusy(true);
    try {
      const uploadFile = await makeWatermarkedFile(f);
      const previewUrl = await uploadDigitalAsset("preview", uploadFile, d.type as DigitalProductType);
      set("previewUrl", previewUrl);
      set("previewMode", "image");
      set("previewName", f.name);
    } catch (error) {
      alert(error instanceof DigitalUploadError ? error.message : "Не удалось загрузить превью.");
      console.error("[digital preview] upload failed", { filename: f.name, error });
    } finally {
      setBusy(false);
    }
  };

  const uploadPreview3d = async (f: File) => {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!["glb", "gltf", "stl", "3mf", "obj"].includes(ext)) {
      alert("Формат ." + ext + " недопустим для 3D-превью. Разрешены: glb, gltf, stl, 3mf, obj.");
      return;
    }
    setBusy(true);
    try {
      const url = await uploadDigitalAsset("preview", f, d.type as DigitalProductType);
      set("preview3dUrl", url);
      set("preview3dName", f.name);
    } catch (error) {
      alert(error instanceof DigitalUploadError ? error.message : "Не удалось загрузить 3D-превью.");
      console.error("[digital preview3d] upload failed", { filename: f.name, error });
    } finally {
      setBusy(false);
    }
  };

  const galleryMax = d.type ? ((digitalCatalog.types as any)[d.type]?.galleryMax ?? 10) : 10;
  const uploadVideo = async (f: File) => {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!["mp4", "webm"].includes(ext)) { alert("Формат ." + ext + " недопустим для видео. Разрешены: mp4, webm."); return; }
    setBusy(true);
    try { set("videoPreviewUrl", await uploadDigitalAsset("preview", f, d.type as DigitalProductType)); }
    catch (error) { alert(error instanceof DigitalUploadError ? error.message : "Не удалось загрузить видео."); }
    finally { setBusy(false); }
  };
  const uploadGallery = async (files: FileList) => {
    const room = galleryMax - (d.gallery?.length || 0);
    if (room <= 0) { alert("Достигнут лимит галереи: " + galleryMax + " изображений для этого типа."); return; }
    const list = Array.from(files).slice(0, room);
    setBusy(true);
    try {
      const urls: string[] = [];
      for (const f of list) {
        const ext = (f.name.split(".").pop() || "").toLowerCase();
        if (!["png", "jpg", "jpeg", "webp"].includes(ext)) { alert("Формат ." + ext + " недопустим для галереи. Разрешены: png, jpg, jpeg, webp."); continue; }
        urls.push(await uploadDigitalAsset("preview", f, d.type as DigitalProductType));
      }
      if (urls.length) set("gallery", [...(d.gallery || []), ...urls].slice(0, galleryMax));
    } catch (error) {
      alert(error instanceof DigitalUploadError ? error.message : "Не удалось загрузить изображения галереи.");
    } finally { setBusy(false); }
  };
  const setDemoUrl = useCallback((url: string) => {
    set("previewUrl", url.trim());
    set("demoUrl", url.trim());
    set("previewMode", "demo");
    set("previewName", url.trim() ? "Демо-ссылка" : "");
  }, [set]);

  return (
    <>
          {showFiles && d.type && (digitalCatalog.types as any)[d.type]?.delivery?.model !== "access" && (
            <div className="space-y-5 max-w-[560px]">
              <div className="rounded-2xl border border-line-soft p-4">
                <p className="font-bold text-[13.5px] text-ink mb-1">Файл продукта (приватный)</p>
                <p className="text-[12px] text-ink-mute mb-3">Хранится в защищённой зоне сервера вне публичного доступа. Покупатель получит его только через проверенную временную ссылку после оплаты.
                  {d.type ? ` Допустимые форматы: ${ALLOWED_FILE_FORMATS[d.type as DigitalProductType].join(", ")}.` : ""}</p>
                <label className="flex items-center gap-3 h-14 px-4 rounded-xl border border-dashed border-line cursor-pointer hover:border-accent transition-colors">
                  <span className="text-[22px]">🔒</span>
                  <span className="flex-1 min-w-0 text-[13px] text-ink-soft truncate">{busy ? "Загрузка…" : d.fileName || (editing ? "Оставить текущий файл" : "Выбрать файл…")}</span>
                  <input type="file" className="hidden" accept={d.type ? "." + ALLOWED_FILE_FORMATS[d.type as DigitalProductType].join(",.") : undefined}
                    onChange={(e) => e.target.files?.[0] && uploadProductFile(e.target.files[0])} />
                </label>
                {d.fileUrl && d.fileName && (
                  <div className="mt-3 flex items-center gap-2 p-2 rounded-lg bg-line-soft/50">
                    <span className="text-[12px] text-ink-soft truncate flex-1">{d.fileName}</span>
                    <button type="button" onClick={() => { set("fileUrl", ""); set("fileName", ""); }} className="text-[11px] text-error hover:underline">Удалить</button>
                  </div>
                )}
              </div>
              <div className="rounded-2xl border border-line-soft p-4">
                <p className="font-bold text-[13.5px] text-ink mb-1">Медиа товара</p>
                <p className="text-[12px] text-ink-mute mb-3">Загрузите обложку, 3D-превью или видео. Первый файл станет обложкой. Водяной знак Quantiform наносится автоматически.</p>
                <label className="flex items-center gap-3 h-14 px-4 rounded-xl border border-dashed border-line cursor-pointer hover:border-accent transition-colors">
                  <span className="text-[22px]">📁</span>
                  <span className="flex-1 min-w-0 text-[13px] text-ink-soft truncate">{busy ? "Загрузка…" : "Выбрать файл (png/jpg/webp/mp4/webm/glb/stl/3mf/obj)…"}</span>
                  <input type="file" accept=".png,.jpg,.jpeg,.webp,.mp4,.webm,.glb,.stl,.3mf,.obj" className="hidden"
                    onChange={(e) => e.target.files?.[0] && uploadMedia(e.target.files[0])} />
                </label>
                <div className="flex items-center gap-3 mt-3 flex-wrap">
                  {d.previewUrl && d.previewMode === "image" && (
                    <div className="relative">
                      <img src={d.previewUrl} alt="Обложка" className="w-16 h-16 rounded-xl object-cover border border-line-soft" />
                      <span className="absolute -top-1 -right-1 bg-accent text-ink text-[9px] font-bold px-1 rounded">ОБЛ</span>
                    </div>
                  )}
                  {d.preview3dUrl && (
                    <div className="relative">
                      <div className="w-16 h-16 rounded-xl border border-line-soft bg-teal-50 flex items-center justify-center text-[10px] text-ink-mute">3D</div>
                      <span className="absolute -top-1 -right-1 bg-teal-500 text-white text-[9px] font-bold px-1 rounded">3D</span>
                    </div>
                  )}
                  {d.videoPreviewUrl && (
                    <div className="relative">
                      <video src={d.videoPreviewUrl} className="w-16 h-16 rounded-xl object-cover border border-line-soft" muted />
                      <span className="absolute -top-1 -right-1 bg-purple-500 text-white text-[9px] font-bold px-1 rounded">ВИД</span>
                    </div>
                  )}
                </div>
                {previewConfig?.previewModes.includes("demo") && (
                  <div className="flex items-center gap-2 mt-3">
                    <input
                      className="field flex-1"
                      placeholder="https://demo.example.com"
                      value={d.previewMode === "demo" ? d.previewUrl : ""}
                      onChange={(e) => setDemoUrl(e.target.value)}
                    />
                    <span className="text-[11px] text-ink-mute">демо</span>
                  </div>
                )}
              </div>
              {/* Живое превью из файла продукта для livePreview-типов */}
            </div>
          )}
              {d.type && (((digitalCatalog.types as any)[d.type]?.galleryMax || 0) > 0 || ((digitalCatalog.types as any)[d.type]?.previewModes || []).includes("video")) && (
              <div className="rounded-2xl border border-line-soft p-4 space-y-4">
                <p className="font-bold text-[13.5px] text-ink mb-1">Расширенные медиа</p>
                <div>
                  <p className="text-[12px] text-ink-soft mb-2">Видео-превью (mp4/webm или ссылка)</p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <label className="flex items-center gap-2 h-11 px-4 rounded-xl border border-dashed border-line cursor-pointer hover:border-accent transition-colors">
                      <span>🎬</span>
                      <span className="text-[13px] text-ink-soft">{busy ? "Загрузка…" : "Загрузить видео…"}</span>
                      <input type="file" accept=".mp4,.webm" className="hidden" onChange={(e) => e.target.files?.[0] && uploadVideo(e.target.files[0])} />
                    </label>
                    <input className="field flex-1 min-w-[160px]" value={d.videoPreviewUrl} onChange={(e) => set("videoPreviewUrl", e.target.value)} placeholder="или ссылка https://..." />
                  </div>
                </div>
                {d.videoPreviewUrl && (
                  <div className="mt-2">
                    <VideoViewer url={d.videoPreviewUrl} compact />
                  </div>
                )}
                {galleryMax > 0 && (
                <div>
                  <p className="text-[12px] text-ink-soft mb-2">Галерея изображений (до {galleryMax}, выбор или drag-drop файлов)</p>
                  <label className="flex items-center justify-center gap-2 h-14 px-4 rounded-xl border border-dashed border-line cursor-pointer hover:border-accent transition-colors">
                    <span className="text-[18px]">🖼️</span>
                    <span className="text-[13px] text-ink-soft">{busy ? "Загрузка…" : "Добавить изображения…"}</span>
                    <input type="file" accept=".png,.jpg,.jpeg,.webp" multiple className="hidden" onChange={(e) => e.target.files && uploadGallery(e.target.files)} />
                  </label>
                  {/* Сетка миниатюр галереи (этап 13D-2) */}
                  {d.gallery.length > 0 && (
                    <div className="grid grid-cols-4 gap-2 mt-2">
                      {d.gallery.map((url: string, i: number) => (
                        <div key={i} className="relative aspect-square rounded-lg overflow-hidden border border-line-soft cursor-pointer group" onClick={() => { setPreviewModalKind("image"); setPreviewModalUrl(url); setPreviewModalOpen(true); }}>
                          <img src={url} alt={`Gallery ${i + 1}`} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; (e.target as HTMLImageElement).nextElementSibling?.classList?.remove("hidden"); }} />
                          <div className="hidden absolute inset-0 bg-red-100 flex items-center justify-center text-[10px] text-red-600 p-1 text-center">Ошибка загрузки</div>
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                            <span className="text-white text-xs opacity-0 group-hover:opacity-100">🔍</span>
                          </div>
                          <div className="absolute top-1 right-1 flex gap-1">
                            <button type="button" aria-label="Левее" onClick={(e) => { e.stopPropagation(); if (i === 0) return; const arr = [...d.gallery]; const [x] = arr.splice(i, 1); arr.splice(i - 1, 0, x); set("gallery", arr); }} className="bg-black/60 text-white rounded-full w-5 h-5 flex items-center justify-center text-[10px] hover:bg-black/80">‹</button>
                            <button type="button" aria-label="Правее" onClick={(e) => { e.stopPropagation(); if (i === d.gallery.length - 1) return; const arr = [...d.gallery]; const [x] = arr.splice(i, 1); arr.splice(i + 1, 0, x); set("gallery", arr); }} className="bg-black/60 text-white rounded-full w-5 h-5 flex items-center justify-center text-[10px] hover:bg-black/80">›</button>
                            <button type="button" aria-label="Удалить" onClick={(e) => { e.stopPropagation(); const arr = d.gallery.filter((_: any, idx: number) => idx !== i); set("gallery", arr); }} className="bg-black/60 text-white rounded-full w-5 h-5 flex items-center justify-center text-[10px] hover:bg-black/80">×</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-ink-mute mt-1">Добавлено: {d.gallery.length}/{galleryMax}</p>
                </div>
                )}
              </div>
              )}
          {d.preview3dUrl && d.type && (digitalCatalog.types as any)[d.type]?.presentation?.livePreview === true && (
            <div className="rounded-2xl border border-line-soft overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 border-b border-line-soft bg-surface">
                <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute">Живое превью</p>
                <button type="button" onClick={() => { const vk = (digitalCatalog.types as any)[d.type]?.viewerKind || "image"; setPreviewModalKind(vk); setPreviewModalUrl(d.preview3dUrl); setPreviewModalOpen(true); }}
                  className="text-xs text-accent hover:underline">Развернуть</button>
              </div>
              <div className="w-full h-[320px]">
                <DigitalViewer kind={((digitalCatalog.types as any)[d.type]?.viewerKind || "image")} url={d.preview3dUrl} filename={d.preview3dName} />
              </div>
            </div>
          )}

          {showTypeFields && d.type === "prompt" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Системный промт (скрыт до покупки)" required>
                <textarea className="field min-h-[140px] font-mono text-[12px]" value={d.systemPrompt} onChange={(e) => set("systemPrompt", e.target.value)} placeholder="Ты — опытный юрист…" />
              </Field>
              <ListEditor label="Примеры входных запросов" items={d.exampleInputs} onChange={(v) => set("exampleInputs", v)} placeholder="Вопрос клиента…" />
              <ListEditor label="Примеры результатов" items={d.exampleOutputs} onChange={(v) => set("exampleOutputs", v)} placeholder="Ответ модели…" />
              <div className="rounded-xl border border-line-soft bg-surface p-4 space-y-3">
                <p className="text-[12px] font-bold text-ink">Дополнительные примеры вывода (outputExamples)</p>
                {d.outputExamples.map((ex: string, i: number) => (
                  <div key={i} className="flex gap-2">
                    <input className="field flex-1 text-[12px]" value={ex} onChange={(e) => { const arr = [...d.outputExamples]; arr[i] = e.target.value; set("outputExamples", arr); }} placeholder="Ещё один пример результата..." />
                    <button type="button" onClick={() => { const arr = d.outputExamples.filter((_: any, idx: number) => idx !== i); set("outputExamples", arr.length ? arr : [""]); }} className="px-3 rounded-lg border border-line-soft hover:bg-surface text-ink-mute">×</button>
                  </div>
                ))}
                <button type="button" onClick={() => set("outputExamples", [...d.outputExamples, ""])} className="text-[12px] text-accent hover:underline">+ Добавить пример</button>
                {/* ChatSimulator-превью outputExamples (этап 13D-4) */}
                {d.outputExamples?.filter(Boolean).length > 0 && (
                  <div className="mt-3">
                    <ChatSimulator exampleOutputs={d.outputExamples.filter(Boolean)} compact />
                  </div>
                )}
              </div>
              <Field label="Целевая модель ИИ">
                <select className="field" value={d.targetAI} onChange={(e) => set("targetAI", e.target.value as TargetAIModel)}>
                  {["gpt4", "claude", "midjourney", "stable-diffusion", "other"].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </Field>
            </div>
          )}
          {showTypeFields && d.type === "site" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Технологии (через запятую)"><input className="field" value={d.techStack} onChange={(e) => set("techStack", e.target.value)} placeholder="React, Tailwind, Vite" /></Field>
              <Field label="Ссылка на живое демо"><input className="field" type="url" inputMode="url" value={d.demoUrl} onChange={(e) => setDemoUrl(e.target.value)} placeholder="https://demo.example.ru" /></Field>
              <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer min-h-[44px]">
                <input type="checkbox" checked={d.includesSourceCode} onChange={(e) => set("includesSourceCode", e.target.checked)} className="w-4 h-4" />
                Включить исходный код в архив
              </label>
            </div>
          )}
          {showTypeFields && d.type === "skill" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Формат скилла">
                <select className="field" value={d.skillFormat} onChange={(e) => set("skillFormat", e.target.value as SkillFormat)}>
                  {["json", "yaml", "python"].map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </Field>
              <Field label="Совместимые фреймворки (через запятую)"><input className="field" value={d.compatibleAgents} onChange={(e) => set("compatibleAgents", e.target.value)} placeholder="LangChain, CrewAI, AutoGen" /></Field>
              <Field label="Документация по интеграции"><textarea className="field min-h-[120px]" value={d.documentation} onChange={(e) => set("documentation", e.target.value)} /></Field>
            </div>
          )}
          {showTypeFields && d.type === "agent" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Конфигурация агента (JSON)" required>
                <textarea className="field min-h-[160px] font-mono text-[12px]" value={d.agentConfig} onChange={(e) => set("agentConfig", e.target.value)} />
              </Field>
              <Field label="Провайдер модели">
                <select className="field" value={d.modelProvider} onChange={(e) => set("modelProvider", e.target.value as ModelProvider)}>
                  {["openai", "local", "anthropic", "other"].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </Field>
              <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer min-h-[44px]">
                <input type="checkbox" checked={d.requiresHosting} onChange={(e) => set("requiresHosting", e.target.checked)} className="w-4 h-4" />
                Требуется облачный хостинг
              </label>
              <Field label="Лимит токенов в месяц"><input className="field" type="number" inputMode="numeric" value={d.monthlyTokenLimit} onChange={(e) => set("monthlyTokenLimit", Number(e.target.value))} /></Field>
            </div>
          )}
          {showTypeFields && d.type === "subscription" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Цикл оплаты">
                <select className="field" value={d.billingCycle} onChange={(e) => set("billingCycle", e.target.value as BillingCycle)}>
                  <option value="monthly">Ежемесячно</option><option value="yearly">Ежегодно</option>
                </select>
              </Field>
              <Field label={`Продукты в подписке (id через запятую)${myPurchasesForSubs.length ? ` · ваши: ${myPurchasesForSubs.map((p: any) => p.id).join(", ")}` : ""}`}>
                <input className="field" value={d.includedProducts} onChange={(e) => set("includedProducts", e.target.value)} placeholder="dp-xxx, dp-yyy" />
              </Field>
              <Field label="Уровень тарифа">
                <select className="field" value={d.tier} onChange={(e) => set("tier", e.target.value as SubscriptionTier)}>
                  {["basic", "pro", "enterprise"].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="Возможности (по одной на строку)"><textarea className="field min-h-[100px]" value={d.features} onChange={(e) => set("features", e.target.value)} /></Field>
            </div>
          )}
          {showTypeFields && d.type === "3d_model" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Единицы измерения"><select className="field" value={d.units} onChange={(e) => set("units", e.target.value)}><option value="mm">Миллиметры</option><option value="cm">Сантиметры</option><option value="m">Метры</option><option value="in">Дюймы</option></select></Field>
              <Field label="Технология печати"><input className="field" value={d.printTechnology} onChange={(e) => set("printTechnology", e.target.value)} placeholder="FDM, SLA, SLS…" /></Field>
            </div>
          )}
          {showTypeFields && d.type === "software" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Технологии (через запятую)" required><input className="field" value={d.techStack} onChange={(e) => set("techStack", e.target.value)} placeholder="TypeScript, Node.js" /></Field>
              <Field label="Поддерживаемые платформы (через запятую)"><input className="field" value={d.supportedPlatforms} onChange={(e) => set("supportedPlatforms", e.target.value)} placeholder="Windows, macOS, Linux" /></Field>
            </div>
          )}
          {showTypeFields && d.type === "game" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Платформа" required><input className="field" value={d.platform} onChange={(e) => set("platform", e.target.value)} placeholder="PC, Android, Web" /></Field>
              <Field label="Игровой движок"><input className="field" value={d.gameEngine} onChange={(e) => set("gameEngine", e.target.value)} placeholder="Unity, Godot, Unreal Engine" /></Field>
            </div>
          )}
          {showTypeFields && d.type === "graphics" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Программы (через запятую)" required><input className="field" value={d.designApplications} onChange={(e) => set("designApplications", e.target.value)} placeholder="Figma, Photoshop, Illustrator" /></Field>
              <Field label="Размеры / разрешение"><input className="field" value={d.dimensions} onChange={(e) => set("dimensions", e.target.value)} placeholder="1920 × 1080 px" /></Field>
            </div>
          )}
          {showTypeFields && d.type === "music" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Жанр" required><input className="field" value={d.genre} onChange={(e) => set("genre", e.target.value)} placeholder="Ambient, orchestral…" /></Field>
              <Field label="Длительность, секунд"><input className="field" type="number" min={0} value={d.durationSeconds} onChange={(e) => set("durationSeconds", e.target.value)} /></Field>
            </div>
          )}
          {showTypeFields && d.type === "book" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Язык" required><input className="field" value={d.language} onChange={(e) => set("language", e.target.value)} placeholder="ru, en…" /></Field>
              <Field label="Автор"><input className="field" value={d.author} onChange={(e) => set("author", e.target.value)} /></Field>
              <Field label="Количество страниц"><input className="field" type="number" min={1} value={d.pageCount} onChange={(e) => set("pageCount", e.target.value)} /></Field>
            </div>
          )}
          {showTypeFields && d.type === "course" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Уровень" required><select className="field" value={d.level} onChange={(e) => set("level", e.target.value)}><option value="beginner">Начальный</option><option value="intermediate">Средний</option><option value="advanced">Продвинутый</option></select></Field>
              <Field label="Продолжительность"><input className="field" value={d.courseDuration} onChange={(e) => set("courseDuration", e.target.value)} placeholder="6 часов" /></Field>
              <Field label="Программа (по одному пункту на строку)"><textarea className="field min-h-[100px]" value={d.curriculum} onChange={(e) => set("curriculum", e.target.value)} /></Field>
            </div>
          )}
          {showTypeFields && d.type === "ecosystem" && (
            <div className="space-y-4 max-w-[560px]">
              <Field label="Интеграции (через запятую)" required><input className="field" value={d.integrations} onChange={(e) => set("integrations", e.target.value)} placeholder="CRM, Telegram, Google Sheets" /></Field>
            </div>
          )}
          {showTypeFields && !d.type && <p className="text-[13px] text-ink-mute">Сначала выберите тип продукта (шаг 1).</p>}

          <FilePreviewModal
            open={previewModalOpen}
            onClose={() => setPreviewModalOpen(false)}
            kind={previewModalKind}
            url={previewModalUrl}
          />
    </>
  );
}

export function DigitalProductWizard({ open, editId, onClose }: Props) {
  const session = useAppStore((s) => s.session);
  const upsertLocalProduct = useDigitalStore((s) => s.upsertLocalProduct);
  const persistProduct = useDigitalStore((s) => s.persistProduct);
  const removeProduct = useDigitalStore((s) => s.removeProduct);
  const allProducts = useDigitalStore((s) => s.products);
  const editing = useMemo(() => (editId ? allProducts.find((p) => p.id === editId) || null : null), [editId, allProducts]);

  const [step, setStep] = useState(1);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [limitWall, setLimitWall] = useState<{ title: string; limit: number; used: number; action?: string } | null>(null);
  const [previewCardModalOpen, setPreviewCardModalOpen] = useState(false);
  const [previewCardModalKind, setPreviewCardModalKind] = useState<ViewerKind>("image");
  const [previewCardModalUrl, setPreviewCardModalUrl] = useState<string>("");
  const [d, setD] = useState<Draft>(emptyDraft());
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const touchX = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const draftRef = useRef(d);
  const draftIdRef = useRef<string | null>(null);
  const persistCurrentRef = useRef<((status: "draft" | "published") => Promise<{ product: DigitalProduct; synced: boolean }>) | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));

  /* Обновляем draftRef при каждом изменении d */
  useEffect(() => { draftRef.current = d; }, [d]);




  /* предзаполнение при редактировании */
  useEffect(() => {
    if (!open) {
      // Асинхронный сброс для предотвращения каскадного рендера
      const t = setTimeout(() => {
        if (step !== 1) setStep(1);
        if (errors.length > 0) setErrors([]);
        draftIdRef.current = null;
        setDraftId(null);
        setSaveError("");
      }, 0);
      return () => clearTimeout(t);
    }
    
    // Асинхронное обновление состояния при открытии для предотвращения каскадного рендера
    const t2 = setTimeout(() => {
      if (open && editing) {
        const e = editing as unknown as Record<string, any>;
        if (e.step && typeof e.step === "number") setStep(e.step);
        draftIdRef.current = editing.id;
        setDraftId(editing.id);
        setPreviewCardModalOpen(false);
        setD({
          ...emptyDraft(),
          type: editing.type, title: editing.title, description: editing.description,
          price: String(editing.price), licenseType: editing.licenseType, version: editing.version,
          fileUrl: editing.fileUrl, fileName: editing.fileUrl.split("/").pop() || "", previewUrl: editing.previewUrl,
          step: editing.step ?? 1,
          containerType: e.containerType || "",
          previewName: editing.previewUrl.split("/").pop() || "", testDriveLimit: editing.testDriveLimit,
          files: (e as any).files || undefined,
          gallery: editing.gallery || [], videoPreviewUrl: editing.videoPreviewUrl || "", outputExamples: editing.outputExamples?.length ? editing.outputExamples : [""],
          deliveryConfig: e.deliveryConfig || null,
          priceVariants: e.priceVariants || null,
          systemPrompt: e.systemPrompt || "", exampleInputs: e.exampleInputs?.length ? e.exampleInputs : [""],
          exampleOutputs: e.exampleOutputs?.length ? e.exampleOutputs : [""], targetAI: e.targetAI || "gpt4",
          skillFormat: e.skillFormat || "json", compatibleAgents: (e.compatibleAgents || []).join(", "), documentation: e.documentation || "",
          agentConfig: e.agentConfig ? JSON.stringify(e.agentConfig, null, 2) : "{}", modelProvider: e.modelProvider || "openai",
          requiresHosting: !!e.requiresHosting, monthlyTokenLimit: e.monthlyTokenLimit ?? 1000000,
          billingCycle: e.billingCycle || "monthly", includedProducts: (e.includedProducts || []).join(", "),
          tier: e.tier || "basic", features: (e.features || []).join("\n"),
          units: e.units || "mm", printTechnology: e.printTechnology || "",
          supportedPlatforms: (e.supportedPlatforms || []).join(", "),
          platform: e.platform || "", gameEngine: e.gameEngine || "",
          designApplications: (e.designApplications || []).join(", "), dimensions: e.dimensions || "",
          genre: e.genre || "", durationSeconds: e.durationSeconds ? String(e.durationSeconds) : "",
          language: e.language || "ru", author: e.author || "", pageCount: e.pageCount ? String(e.pageCount) : "",
          level: e.level || "beginner", courseDuration: e.duration || "",
          curriculum: (e.curriculum || []).join("\n"), integrations: (e.integrations || []).join(", "),
        });
      }
      if (open && !editing) {
        draftIdRef.current = null;
        setDraftId(null);
        setStep(1);
        setD(emptyDraft());
      }
    }, 0);
    return () => clearTimeout(t2);
  }, [open, editId, editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const persistCurrentProduct = async (status: "draft" | "published") => {
    if (!session || session.role !== "seller") throw new Error("Создание доступно только авторизованному продавцу.");
    const id = editing?.id || draftIdRef.current || `dp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    draftIdRef.current = id;
    setDraftId(id);
    const currentDraft = draftRef.current;
    const base = buildDigitalPayload({ ...currentDraft, step });
    const old = editing || allProducts.find((product) => product.id === id);
    const now = new Date().toISOString();
    const product = {
      ...(old || {}),
      ...base,
      id,
      ownerId: session.userId,
      stats: old?.stats || { downloads: 0, revenue: 0, rating: 0, salesCount: 0 },
      status,
      createdAt: old?.createdAt || now,
      updatedAt: now,
    } as DigitalProduct;
    upsertLocalProduct(product);
    try {
      const request = saveQueueRef.current.then(() => persistProduct(product));
      saveQueueRef.current = request.then(() => undefined, () => undefined);
      const saved = await request;
      setSaveError("");
      return { product: saved, synced: true };
    } catch (error) {
      const message = error instanceof DigitalProductApiError
        ? `Не удалось сохранить на сервере (${error.status}: ${error.code}).`
        : "Нет соединения с сервером. Черновик сохранен локально и ожидает синхронизации.";
      setSaveError(message);
      console.error("[digital product] save failed", { id, status, error });
      if (error instanceof DigitalProductApiError) throw error;
      return { product, synced: false };
    }
  };
  useEffect(() => {
    persistCurrentRef.current = persistCurrentProduct;
  });

  useEffect(() => {
    if (!open) return;
    const current = draftRef.current;
    if (!(current.type || current.title.trim() || current.description.trim() || current.fileUrl)) return;
    autoSaveTimerRef.current = window.setTimeout(() => {
      const status = editing?.status === "published" ? "published" : "draft";
      void persistCurrentRef.current?.(status).catch((error) => {
        console.error("[digital product] autosave rejected", error);
      });
    }, 3000);
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [d, step, open, editing?.status]);

  if (!open) return null;

  const validateStep = (): string[] => {
    const e: string[] = [];
    if (step === 1 && !d.type) e.push("Выберите тип продукта.");
    if (step === 2) {
      if (d.title.trim().length < 5 || d.title.trim().length > 100) e.push("Заголовок: от 5 до 100 символов.");
      if (d.description.trim().length < 20 || d.description.trim().length > 2000) e.push("Описание: от 20 до 2000 символов.");
      const price = Number(d.price);
      if (!(price >= 0 && price <= 1_000_000)) e.push("Цена: от 0 до 1 000 000 ₽.");
    }
    if (step === 3) {
      const pol = d.type ? (digitalCatalog.types as any)[d.type] : null;
      if (pol?.fileRequired === true && !d.fileUrl && !editing) e.push("Загрузите файл продукта.");
      if (pol?.presentation?.cover === "image-required" && !d.previewUrl) e.push("Загрузите обложку (png/jpg/webp).");
      if (d.previewMode === "demo" && !d.previewUrl) e.push("Укажите ссылку на демо.");
    }
    if (step === 4 && d.type === "prompt") {
      if (!d.systemPrompt.trim()) e.push("Заполните системный промт (он скрыт до покупки).");
    }
    if (step === 4 && d.type === "agent") {
      try { JSON.parse(d.agentConfig); } catch { e.push("Конфигурация агента должна быть валидным JSON."); }
    }
    return e;
  };
  const validatePublish = (): string[] => {
    const e: string[] = [];
    if (!d.type) return ["Выберите тип цифрового товара."];
    if (d.title.trim().length < 5 || d.title.trim().length > 100) e.push("Заголовок: от 5 до 100 символов.");
    if (d.description.trim().length < 20 || d.description.trim().length > 2000) e.push("Описание: от 20 до 2000 символов.");
    const price = Number(d.price);
    if (!(price >= 0 && price <= 1_000_000)) e.push("Цена: от 0 до 1 000 000 ₽.");
    const pol = (digitalCatalog.types as any)[d.type];
    if (pol?.fileRequired === true && !d.fileUrl) e.push("Загрузите приватный файл продукта.");
    if (d.previewMode === "demo") {
      try {
        const demo = new URL(d.demoUrl || d.previewUrl);
        if (demo.protocol !== "https:" && demo.protocol !== "http:") throw new Error("invalid protocol");
      } catch {
        e.push("Укажите рабочую HTTP(S)-ссылку на демо.");
      }
    } else if (pol?.presentation?.cover === "image-required" && !d.previewUrl) {
      e.push("Загрузите обложку (png/jpg/webp).");
    }
    const payload = buildDigitalPayload({ ...d, step });
    for (const field of digitalFormatByType[d.type as DigitalProductType].requiredFields) {
      const value = payload[field as keyof typeof payload];
      const present = Array.isArray(value) ? value.length > 0
        : typeof value === "string" ? value.trim().length > 0
          : value !== undefined && value !== null;
      if (!present) e.push(`Заполните обязательное поле типа товара: ${field}.`);
    }
    if (d.type === "agent") {
      try { JSON.parse(d.agentConfig); } catch { e.push("Конфигурация агента должна быть валидным JSON."); }
    }
    return e;
  };

  const next = () => {
    const errs = validateStep();
    setErrors(errs);
    if (errs.length) return;
    setStep((s) => Math.min(5, s + 1));
  };
  const prev = () => { setErrors([]); setStep((s) => Math.max(1, s - 1)); };

  /* ---------- загрузка файлов ---------- */
  const saveDraft = async (close = true) => {
    setBusy(true);
    try {
      const result = await persistCurrentProduct("draft");
      if (!result.synced) alert("Черновик сохранен только на этом устройстве. Сервер недоступен; при следующем открытии проверьте синхронизацию.");
      if (close) onClose(result.product.id);
      return true;
    } catch (error) {
      alert(error instanceof Error ? error.message : "Не удалось сохранить черновик.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const closeAndSave = async () => {
    const current = draftRef.current;
    if (current.type || current.title.trim() || current.description.trim() || current.fileUrl) {
      const saved = await saveDraft(false);
      if (!saved) return;
    }
    onClose(editing?.id || draftIdRef.current || undefined);
  };
  const deleteDraft = async () => {
    const id = editing?.id || draftIdRef.current;
    if (!id) {
      onClose();
      return;
    }
    if (!confirm("Удалить черновик безвозвратно?")) return;
    setBusy(true);
    try {
      await removeProduct(id);
      draftIdRef.current = null;
      setDraftId(null);
      onClose();
    } catch (error) {
      console.error("[digital product] draft deletion failed", { id, error });
      alert(error instanceof Error ? error.message : "Не удалось удалить черновик.");
    } finally {
      setBusy(false);
    }
  };




  const generateAICard = () => {
    const deliveryModel = d.type ? (digitalCatalog.types as any)[d.type]?.delivery?.model : "file";
    const baseBullets = [
      `✅ ${d.title || "Цифровой товар"} — готовое решение для ваших задач`,
      deliveryModel === "access" ? `⚡ Мгновенный доступ: открывается сразу после оплаты` : `⚡ Мгновенная доставка: файл приходит сразу после оплаты`,
      deliveryModel === "access" ? `📦 В комплекте: доступ к материалу + инструкция` : `📦 В комплекте: ${d.fileName || "исходный файл"} + инструкция`,
      `🎯 Лицензия: ${LICENSE_LABELS[d.licenseType]}`,
      `💰 Цена: ${Number(d.price || 0).toLocaleString("ru-RU")} ₽`,
    ];
    const shuffled = baseBullets.sort(() => Math.random() - 0.5).slice(0, 4);
    set("aiBullets", shuffled);
    set("aiCover", d.previewUrl || "");
  };

  const publish = async () => {
    const validationErrors = validatePublish();
    setErrors(validationErrors);
    if (validationErrors.length) {
      alert(`Заполните карточку перед публикацией:\n${validationErrors.join("\n")}`);
      return;
    }
    /* §1.5/§2.4: СЕРВЕРНАЯ проверка лимита товаров перед публикацией (редактирование не тратит слот) */
    if (!editing) {
      try {
        await useTariffStore.getState().assertLimit("product_create");
      } catch (e) {
        if (e instanceof LimitReachedError) {
          setLimitWall({ title: "Лимит товаров исчерпан", limit: e.limit, used: e.used, action: "product_create" });
          return;
        }
        setLimitWall({ title: "Сервер недоступен, попробуйте позже", limit: -1, used: -1 });
        return;
      }
    }
    setBusy(true);
    try {
      const result = await persistCurrentProduct("published");
      if (!result.synced) {
        alert("Публикация не выполнена: сервер недоступен. Черновик сохранен локально.");
        return;
      }
      onClose(result.product.id);
    } catch (error) {
      alert(error instanceof Error ? error.message : "Не удалось опубликовать товар.");
    } finally {
      setBusy(false);
    }
  };

  const swipe = (dir: number) => { if (dir < 0 && step > 1) prev(); else if (dir > 0 && step < 5) next(); };

  const accent = d.type ? DIGITAL_TYPE_META[d.type as DigitalProductType] : null;
  return (
    <div className="fixed inset-0 z-[200] bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
      onTouchEnd={(e) => { if (touchX.current == null) return; const dx = e.changedTouches[0].clientX - touchX.current; touchX.current = null; if (Math.abs(dx) > 60) swipe(dx < 0 ? 1 : -1); }}>
      <div className="qf-glow-hover bg-surface w-full h-[100dvh] sm:h-auto sm:max-h-[88vh] sm:rounded-2xl shadow-lift flex flex-col overflow-hidden">
        {/* шапка с прогрессом */}
        <div className="px-4 sm:px-7 pt-4 pb-3 border-b border-line-soft shrink-0">
          <div className="flex items-center justify-between gap-3 mb-2">
            <h3 className="font-display font-bold text-[18px] text-ink truncate">
              {editing ? "Редактирование цифрового товара" : "Новый цифровой товар"}
            </h3>
            <button type="button" aria-label="Закрыть мастер" onClick={() => void closeAndSave()}
              className="w-11 h-11 sm:w-8 sm:h-8 -mr-2 shrink-0 rounded-full bg-line-soft text-ink-mute hover:bg-error hover:text-white cursor-pointer text-[16px]">✕</button>
          </div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute">Шаг {step} из 5{accent ? ` · ${accent.icon} ${accent.label}` : ""}</p>
          <div className="mt-2 h-1.5 rounded-full bg-line-soft overflow-hidden">
            <div className="h-full rounded-full transition-all duration-300" style={{ width: `${step * 20}%`, background: "var(--color-accent)" }} />
          </div>
        </div>

        {/* тело шага: основная колонка + сводка справа */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-7 py-5" style={{ WebkitOverflowScrolling: "touch" }}>
          {saveError && <p role="status" className="mb-4 rounded-xl border border-warning/40 bg-warning/5 p-3 text-[12px] text-ink-soft">{saveError}</p>}
          {errors.length > 0 && (
            <div className="mb-4 rounded-xl border border-error/40 bg-error/5 p-3 space-y-1">
              {errors.map((e) => <p key={e} className="text-[12.5px] text-error">• {e}</p>)}
            </div>
          )}

          <div className="flex gap-6 items-start">
            <div className="flex-1 min-w-0">
          {step === 1 && <DigitalTypeCards value={d.type} onChange={(t) => { set("type", t); set("containerType", digitalFormatByType[t].containerType); set("deliveryConfig", { ...digitalFormatByType[t].deliveryLimits }); set("previewMode", digitalFormatByType[t].defaultPreviewMode as Draft["previewMode"]); }} />}

          {step === 2 && <DigitalProductBasics d={d} set={set} />}

          {step === 3 && <DigitalProductFields d={d} set={set} editing={editing} showFiles showTypeFields={false} />}
          {step === 4 && <DigitalProductFields d={d} set={set} editing={editing} showFiles={false} showTypeFields />}
          {step === 5 && (
            <div className="max-w-[560px] space-y-3">
              <div className="mb-4 p-4 rounded-xl border border-accent/30 bg-accent/5">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[13px] font-bold text-ink flex items-center gap-1.5">
                    <Sparkles size={14} className="text-accent" /> ИИ-карточка
                  </p>
                  <Btn size="sm" onClick={generateAICard}>
                    {d.aiBullets.length > 0 ? "Ещё вариант" : "Сгенерировать"}
                  </Btn>
                </div>
                {d.aiBullets.length > 0 ? (
                  <div className="space-y-1.5">
                    {d.aiBullets.map((b, i) => <p key={i} className="text-[12px] text-ink-soft">{b}</p>)}
                  </div>
                ) : (
                  <p className="text-[12px] text-ink-mute">Нажмите «Сгенерировать», чтобы ИИ собрал карточку с обложкой и тезисами.</p>
                )}
              </div>

              <SummaryRow l="Тип" v={d.type ? `${DIGITAL_TYPE_META[d.type as DigitalProductType].icon} ${DIGITAL_TYPE_META[d.type as DigitalProductType].label}` : "—"} />
              <SummaryRow l="Заголовок" v={d.title} />
              <SummaryRow l="Описание" v={d.description.slice(0, 160) + (d.description.length > 160 ? "…" : "")} />
              <SummaryRow l="Цена" v={`${Number(d.price || 0).toLocaleString("ru-RU")} ₽`} />
              <SummaryRow l="Лицензия" v={LICENSE_LABELS[d.licenseType]} />
              <SummaryRow l="Версия" v={d.version} />
              <SummaryRow l="Файл продукта" v={d.fileName || (editing ? "текущий" : "не загружен")} />
              <SummaryRow l="Превью" v={d.previewName || (editing ? "текущее" : "не загружено")} />
              {(d.type === "prompt" || d.type === "agent") && <SummaryRow l="Тест-драйвов бесплатно" v={String(d.testDriveLimit)} />}
              {d.type && (digitalCatalog.types as any)[d.type]?.delivery && (
                <SummaryRow l="Что получит покупатель" v={(digitalCatalog.types as any)[d.type].delivery.buyerReceives} />
              )}
              {d.deliveryConfig && d.type && (digitalCatalog.types as any)[d.type]?.delivery?.model !== "access" && (
                <SummaryRow l="Лимиты скачивания" v={`Лимит: ${d.deliveryConfig.maxDownloads === -1 ? "Безлимит" : d.deliveryConfig.maxDownloads + " скач."}, Ссылка: ${d.deliveryConfig.linkLifetime === "lifetime" ? "Бессрочно" : d.deliveryConfig.linkLifetime}`} />
              )}
              {d.priceVariants && (d.priceVariants.personal || d.priceVariants.commercial || d.priceVariants.extended) && (
                <SummaryRow l="Варианты цены" v={`P: ${d.priceVariants.personal || "—"} / C: ${d.priceVariants.commercial || "—"} / E: ${d.priceVariants.extended || "—"} ₽`} />
              )}
              {(d.gallery?.length > 0 || d.videoPreviewUrl || d.outputExamples?.filter(Boolean).length > 0) && (
                <SummaryRow l="Доп. медиа" v={[
                  d.gallery?.length > 0 ? `Галерея: ${d.gallery.length}` : null,
                  d.videoPreviewUrl ? "Видео" : null,
                  d.outputExamples?.filter(Boolean).length > 0 ? `Примеры: ${d.outputExamples.filter(Boolean).length}` : null
                ].filter(Boolean).join(", ")} />
              )}
              {/* Артефакты (этап 13D-6) */}
              {(() => {
                const artifactCount = [d.fileUrl, d.previewUrl, ...(d.gallery || []), d.videoPreviewUrl].filter(Boolean).length;
                const model = d.type ? (digitalCatalog.types as any)[d.type]?.delivery?.model : null;
                const ready = model === "access"
                  ? (d.type === "prompt" ? !!d.systemPrompt?.trim() : d.type === "agent" ? !!d.agentConfig?.trim() : d.type === "subscription" ? !!d.billingCycle : d.type === "course" ? !!d.curriculum?.trim() : true)
                  : !!(d.fileUrl && d.previewUrl);
                return <SummaryRow l="Готовность" v={`${artifactCount} файл(ов), ${ready ? "готово к публикации" : "не готово"}`} />;
              })()}
              {d.fileUrl && d.type && (
                <button type="button" onClick={() => {
                  const vKind: ViewerKind = (digitalCatalog.types as any)[d.type]?.viewerKind || "image";
                  setPreviewCardModalKind(vKind);
                  setPreviewCardModalUrl(d.fileUrl);
                  setPreviewCardModalOpen(true);
                }} className="text-xs text-accent hover:underline mt-2">Открыть предпросмотр карточки</button>
              )}
              <p className="text-[12px] text-ink-mute pt-2">После публикации файл продукта хранится в приватной зоне и выдаётся покупателям только через временную ссылку (15 минут) после подтверждения оплаты.</p>

              {/* Живой предпросмотр карточки (Этап 3.3b) */}
              <div className="mt-4 p-4 rounded-xl border border-line-soft bg-surface">
                <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute mb-2">Предпросмотр карточки</p>
                <div className="flex gap-3">
                  {(d.aiCover || d.previewUrl) && (
                    <img src={d.aiCover || d.previewUrl} alt="" className="w-20 h-20 rounded-lg object-cover shrink-0" />
                  )}
                  <div className="flex-1">
                    <p className="font-bold text-[14px] text-ink">{d.title || "Без названия"}</p>
                    <p className="text-[12px] text-ink-mute">{Number(d.price || 0).toLocaleString("ru-RU")} ₽</p>
                    {d.aiBullets.length > 0 && (
                      <ul className="mt-1 space-y-0.5">
                        {d.aiBullets.slice(0, 3).map((b, i) => <li key={i} className="text-[11px] text-ink-soft">{b}</li>)}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/* 3D-просмотрщик для 3d_model (Этап 5b) */}
              {d.preview3dUrl && d.type && (digitalCatalog.types as any)[d.type]?.presentation?.livePreview === true && (
                <div className="mt-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute mb-2">Живое превью товара</p>
                  <div className="w-full h-[300px] rounded-2xl overflow-hidden border border-line-soft">
                    <DigitalViewer kind={((digitalCatalog.types as any)[d.type]?.viewerKind || "image")} url={d.preview3dUrl} filename={d.preview3dName} />
                  </div>
                </div>
              )}
            </div>
          )}
            </div>
            <DigitalWizardChecklist d={d} editing={!!editing} />
          </div>
        </div>

        {/* футер навигации */}
        <div className="shrink-0 border-t border-line-soft px-4 sm:px-7 py-3 flex gap-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {step > 1 && <Btn variant="outline" onClick={prev} className="min-h-[44px]">Назад</Btn>}
          <div className="flex-1" />
          {d.type && (
            <Btn variant="outline" onClick={() => void saveDraft()} disabled={busy} className="min-h-[44px]">
              {busy ? "Сохранение…" : "Сохранить черновик"}
            </Btn>
          )}
          {(editing?.status === "draft" || (draftId && !editing)) && <Btn variant="outline" onClick={() => void deleteDraft()} disabled={busy} className="min-h-[44px]">Удалить черновик</Btn>}
          {step < 5 && <Btn variant="primary" onClick={next} disabled={busy} className="min-h-[44px]">Далее</Btn>}
          {step === 5 && <Btn variant="primary" onClick={publish} disabled={busy}>{busy ? "Публикация…" : "Опубликовать"}</Btn>}
        </div>
      </div>
      {limitWall && (
        <OverlimitPackModal
          open={!!limitWall}
          onClose={() => setLimitWall(null)}
          action={(limitWall.action || "ai_card_gen") as any}
          reason={limitWall.title}
        />
      )}
      <FilePreviewModal
        open={previewCardModalOpen}
        onClose={() => setPreviewCardModalOpen(false)}
        kind={previewCardModalKind}
        url={previewCardModalUrl}
      />
    </div>
  );
}

/* ---------- вспомогательные компоненты ---------- */
function SummaryRow({ l, v }: { l: string; v: string }) {
  return (
    <div className="flex gap-3 text-[13px] border-b border-line-soft pb-2">
      <span className="w-40 shrink-0 text-ink-mute">{l}</span>
      <span className="flex-1 min-w-0 text-ink break-words whitespace-pre-wrap">{v || "—"}</span>
    </div>
  );
}

function ListEditor({ label, items, onChange, placeholder }: { label: string; items: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute">{label}</p>
        <button type="button" onClick={() => onChange([...items, ""])} className="h-11 px-2 text-[12px] font-bold text-accent cursor-pointer">+ добавить</button>
      </div>
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={i} className="flex gap-2">
            <input className="field" value={it} placeholder={placeholder} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
            <button type="button" aria-label="Удалить" onClick={() => onChange(items.filter((_, j) => j !== i))}
              className="w-11 shrink-0 rounded-lg text-ink-mute hover:text-error cursor-pointer">✕</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function splitList(s: string): string[] { return s.split(",").map((x) => x.trim()).filter(Boolean); }
function safeJson(s: string): Record<string, unknown> { try { return JSON.parse(s); } catch { return {}; } }

/** Add the marketplace watermark before the public preview is uploaded. */
async function makeWatermarkedFile(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d");
      if (!ctx) { URL.revokeObjectURL(url); reject(new Error("no ctx")); return; }
      ctx.drawImage(img, 0, 0);
      ctx.font = `bold ${Math.max(16, Math.floor(c.width / 22))}px sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,.55)";
      ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 6;
      ctx.fillText("Quantiform", c.width * 0.05, c.height * 0.93);
      c.toBlob((blob) => {
        URL.revokeObjectURL(url);
        if (!blob) { reject(new Error("watermark_encode_failed")); return; }
        resolve(new File([blob], file.name, { type: file.type === "image/png" ? "image/png" : "image/jpeg" }));
      }, file.type === "image/png" ? "image/png" : "image/jpeg", 0.9);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("load")); };
    img.src = url;
  });
}

/* ============================================================
   Упрощённая форма загрузки новой версии (§11)
   ============================================================ */


/* ============================================================
   БОКОВАЯ СВОДКА-СТАТУС (Этап 3.2)
   Чек-лист заполненности блоков цифрового товара.
   Показывается справа на десктопе, скрыта на мобильных.
   ============================================================ */
function DigitalWizardChecklist({ d, editing }: { d: any; editing: boolean }) {
  type CheckItem = { label: string; ok: boolean };
  const type = d.type as DigitalProductType;
  const typeMeta = type ? (digitalCatalog.types as any)[type] : null;
  const checks: CheckItem[] = [];

  if (type) {
    checks.push({ label: "Тип выбран", ok: true });
    checks.push({ label: "Заголовок (5–100)", ok: d.title?.trim().length >= 5 && d.title?.trim().length <= 100 });
    checks.push({ label: "Описание (20–2000)", ok: d.description?.trim().length >= 20 && d.description?.trim().length <= 2000 });
    checks.push({ label: "Цена (0–1 000 000)", ok: Number(d.price) >= 0 && Number(d.price) <= 1_000_000 });

    // Файл продукта: только если delivery.model !== "access"
    if (typeMeta?.fileRequired === true) {
      checks.push({ label: "Файл продукта", ok: !!d.fileUrl || editing });
    }

    // Обложка: по presentation.cover
    if (typeMeta?.presentation?.cover === "image-required") {
      checks.push({ label: "Обложка (обязательна)", ok: !!(d.previewUrl && d.previewName) });
    } else if (typeMeta?.presentation?.cover === "image-optional") {
      checks.push({ label: "Обложка (рекомендуется)", ok: !!(d.previewUrl && d.previewName) });
    }

    // Галерея: только при galleryMax > 0
    if (typeMeta?.galleryMax > 0) {
      checks.push({ label: "Галерея (до " + typeMeta.galleryMax + ")", ok: (d.gallery?.length || 0) > 0 });
    }

    // Видео: только при previewModes содержит video
    if (typeMeta?.previewModes?.includes("video")) {
      checks.push({ label: "Видео-превью", ok: !!d.videoPreviewUrl });
    }

    // Поля типа
    if (type === "prompt") checks.push({ label: "Системный промт", ok: !!d.systemPrompt?.trim() });
    else if (type === "agent") { try { JSON.parse(d.agentConfig); checks.push({ label: "Конфигурация агента", ok: true }); } catch { checks.push({ label: "Конфигурация агента", ok: false }); } }
    else if (type === "skill") checks.push({ label: "Формат скилла", ok: !!d.skillFormat });
    else if (type === "subscription") checks.push({ label: "Цикл оплаты", ok: !!d.billingCycle });
  } else {
    checks.push({ label: "Выберите тип товара", ok: false });
  }

  const total = checks.length;
  const done = checks.filter((c) => c.ok).length;
  const percent = Math.round((done / total) * 100);

  return (
    <aside className="hidden lg:block w-[280px] shrink-0">
      <div className="qf-glow-hover sticky top-4 bg-surface rounded-2xl shadow-card border border-line-soft p-4">
        <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute mb-3">Заполненность</p>
        <div className="mb-3">
          <div className="flex items-center justify-between text-[12px] mb-1">
            <span className="font-bold text-ink">{done} из {total}</span>
            <span className="text-ink-mute">{percent}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-line-soft overflow-hidden">
            <div className="h-full rounded-full transition-all duration-300" style={{ width: percent + "%", background: "var(--color-accent)" }} />
          </div>
        </div>
        <ul className="space-y-2">
          {checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2 text-[12.5px]">
              <span className={`shrink-0 w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold mt-0.5 ${c.ok ? "bg-success-soft text-[#4d7327]" : "bg-line-soft text-ink-mute"}`}>
                {c.ok ? "✓" : "·"}
              </span>
              <span className={c.ok ? "text-ink" : "text-ink-mute"}>{c.label}</span>
            </li>
          ))}
        </ul>
        <p className="text-[10.5px] text-ink-mute mt-3 pt-3 border-t border-line-soft">
          Заполните все блоки, чтобы опубликовать товар.
        </p>
      </div>
    </aside>
  );
}

export function DigitalVersionForm({ product, onDone }: { product: DigitalProduct; onDone: () => void }) {
  const addVersion = useDigitalStore((s) => s.addVersion);
  const bumpDownload = useDigitalStore((s) => s.bumpDownload);
  void bumpDownload;
  const [version, setVersion] = useState(bumpMinor(product.version));
  const [fileUrl, setFileUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const allowedFormats = ALLOWED_FILE_FORMATS[product.type];

  const upload = async (f: File) => {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!allowedFormats.includes(ext)) {
      alert(`Формат .${ext} недопустим. Разрешены: ${allowedFormats.join(", ")}.`);
      return;
    }
    setBusy(true);
    try {
      setFileUrl(await uploadDigitalAsset("product", f, product.type));
      setFileName(f.name);
    } catch (error) {
      alert(error instanceof DigitalUploadError ? error.message : "Не удалось загрузить файл.");
      console.error("[digital version] upload failed", { filename: f.name, error });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Field label="Номер новой версии (major.minor)">
        <input className="field" value={version} onChange={(e) => setVersion(e.target.value)} pattern="\d+\.\d+" />
      </Field>
      <label className="flex items-center gap-3 h-14 px-4 rounded-xl border border-dashed border-line cursor-pointer hover:border-accent transition-colors">
        <span className="text-[22px]">📦</span>
        <span className="flex-1 min-w-0 text-[13px] text-ink-soft truncate">{busy ? "Загрузка…" : fileName || "Выбрать новый файл…"}</span>
        <input type="file" className="hidden" accept={allowedFormats.map((format) => `.${format}`).join(",")} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      <Btn variant="primary" className="w-full min-h-[44px]" disabled={busy || !fileUrl || !/^\d+\.\d+$/.test(version)}
        onClick={() => {
          if (!addVersion(product.id, version, fileUrl)) { alert("Только владелец может выпускать новые версии."); return; }
          onDone();
        }}>
        Выпустить версию {version}
      </Btn>
      <p className="text-[11.5px] text-ink-mute">Старая версия останется в истории — покупатели смогут скачать любую из них.</p>
    </div>
  );
}

function bumpMinor(v: string): string {
  const m = /^(\d+)\.(\d+)$/.exec(v);
  return m ? `${m[1]}.${Number(m[2]) + 1}` : "1.1";
}

/* ============================================================
   Аналитика продукта: график продаж по дням + CSV (§9)
   ============================================================ */
export function DigitalAnalyticsModal({ productId, onClose }: { productId: string; onClose: () => void }) {
  const product = useDigitalStore((s) => s.products.find((p) => p.id === productId));
  const allPurchases = useDigitalStore((s) => s.purchases);
  const purchases = useMemo(() => allPurchases.filter((p) => p.productId === productId), [allPurchases, productId]);
  if (!product) return null;

  /* продажи по дням за 14 дней */
  const days: { day: string; count: number; sum: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const dt = new Date(Date.now() - i * 864e5);
    const key = dt.toISOString().slice(0, 10);
    const dayPur = purchases.filter((p) => p.purchasedAt.slice(0, 10) === key);
    days.push({ day: key.slice(5), count: dayPur.length, sum: dayPur.reduce((a, _p) => a + product.price, 0) });
  }
  const maxCount = Math.max(1, ...days.map((x) => x.count));

  const exportCsv = () => {
    const rows = [["date", "amount_rub", "version"], ...purchases.map((p: any) => [p.purchasedAt.slice(0, 10), String(product.price), p.purchasedVersion])];
    const blob = new Blob(["\uFEFF" + rows.map((r) => r.join(";")).join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `digital-sales-${product.id}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="qf-glow-hover bg-surface rounded-t-2xl sm:rounded-2xl shadow-lift w-full sm:max-w-[600px] max-h-[90dvh] overflow-y-auto p-5 sm:p-7" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <h3 className="font-display font-bold text-[18px] text-ink break-words">Аналитика: {product.title}</h3>
          <button type="button" aria-label="Закрыть" onClick={onClose} className="w-11 h-11 sm:w-8 sm:h-8 shrink-0 rounded-full bg-line-soft text-ink-mute hover:bg-error hover:text-white cursor-pointer">✕</button>
        </div>
        <p className="text-[12px] text-ink-mute mb-4">Продажи за 14 дней · всего: {product.stats.salesCount} шт · доход: {product.stats.revenue.toLocaleString("ru-RU")} ₽ · скачиваний: {product.stats.downloads}</p>
        {/* простой CSS-график без тяжёлых библиотек */}
        <div className="flex items-end gap-1 h-32 mb-2" role="img" aria-label="График продаж по дням">
          {days.map((x) => (
            <div key={x.day} className="flex-1 flex flex-col items-center justify-end gap-1 min-w-0">
              <div className="w-full rounded-t bg-accent/70" style={{ height: `${(x.count / maxCount) * 100}%`, minHeight: x.count ? 4 : 0 }} title={`${x.day}: ${x.count} шт`} />
              <span className="text-[8.5px] text-ink-mute rotate-0 hidden sm:block">{x.day}</span>
            </div>
          ))}
        </div>
        <div className="border-t border-line-soft pt-3 mb-4 max-h-40 overflow-y-auto">
          {purchases.length === 0 && <p className="text-[12.5px] text-ink-mute">Пока нет покупок.</p>}
          {purchases.map((p: any) => (
            <div key={p.id} className="flex justify-between gap-2 text-[12px] py-1 border-b border-line-soft last:border-0">
              <span className="text-ink-soft">{new Date(p.purchasedAt).toLocaleString("ru-RU")}</span>
              <span className="text-ink-mute">v{p.purchasedVersion} · {product.price.toLocaleString("ru-RU")} ₽</span>
            </div>
          ))}
        </div>
        <Btn variant="outline" className="w-full min-h-[44px]" onClick={exportCsv}>Выгрузить отчёт CSV</Btn>
      </div>
    </div>
  );
}
