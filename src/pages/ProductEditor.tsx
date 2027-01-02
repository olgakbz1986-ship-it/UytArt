import { useState, useEffect, useRef, useMemo } from "react";
import { buildDigitalPayload, DigitalTypeCards, DigitalProductBasics, makeWatermarkedFile } from "../components/DigitalProductWizard";
import { digitalFormatByType, type DigitalProduct, type DigitalProductType } from "../types/digital";
import type { AICardAssets } from "../types/aiCard";
import { uploadDigitalAsset, DigitalUploadError } from "../lib/digitalUpload";
import { useTariffStore, LimitReachedError } from "../lib/tariff";
import { useDigitalStore } from "../lib/digital";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Upload, Check, Send, Download, Star, RefreshCw } from "lucide-react";
import { useSellerAccount, useSellerReg } from "../lib/seller";
import { useAppStore } from "../lib/store";
import { SpecGroupsEditor } from "../components/SpecGroupsEditor";
import { DigitalFieldsEditor } from "../components/DigitalFieldsEditor";
import { CategoryPicker } from "../components/CategoryPicker";
import { getGroupsForCategory, type SpecGroupDef, type SpecFieldDef } from "../lib/specSystem";
import { QualityScore, calculateQualityScore } from "../components/QualityScore";
import { ProductViewCore } from "../components/ProductViewCore";
import { publicProductsUpsert } from "../lib/market";
import { CATEGORIES } from "../data/seed";
import { Field } from "../components/ui";
import { DigitalViewer, type ViewerKind } from "../components/viewers";
import digitalCatalog from "../../shared/digital-catalog.json";
import { makeArtifact, assignRoles, artifactsToPhysicalMedia, physicalMediaToArtifacts, artifactsToDigitalFields, RENDERABLE_3D_EXTS, extOf, type MediaArtifact, type DigitalMediaFields } from "../lib/mediaIntake";

type Media = { type: "image" | "video"; url: string; name: string };

type Draft = {
  kind?: string;
  media: Media[];
  artifacts?: MediaArtifact[];
  name: string;
  category: string;
  subcategory: string;
  price: string;
  materials: string[];
  style: string;
  color: string;
  size: string;
  weight: string;
  specs: { id: string; key: string; value: string }[];
  description: string;
  sellerCity: string;
  /* ЭТАП 2 (п.1): география деятельности — города доставки и города монтажа */
  deliveryCitiesText: string;   // «Курск, Белгород, Воронеж»
  installCitiesText: string;    // отдельный список для крупногабарита с монтажом
  processingDays: string;
  deliveryPickup: boolean;
  deliveryCourier: boolean;
  deliveryRussia: boolean;
  instant: boolean;
  downloadLimit?: number;
  licenseType?: string;
  version?: string;
  testDriveLimit?: number;
  techStack?: string;
  demoUrl?: string;
  includesSourceCode?: boolean;
  systemPrompt?: string;
  targetAI?: string;
  agentConfig?: string;
  modelProvider?: string;
  requiresHosting?: boolean;
  monthlyTokenLimit?: number;
  billingCycle?: string;
  includedProducts?: string;
  fileUrl?: string;
  previewUrl?: string;
  previewName?: string;
  previewMode?: string;
  preview3dUrl?: string;
  preview3dName?: string;
  videoPreviewUrl?: string;
  gallery?: string[];
  containerType?: string;
  deliveryConfig?: { maxDownloads: number; linkLifetime: string } | null;
  type?: string;
  deliveryZoneText: string;
  serviceMode: "online" | "visit" | "both";
  manufacturer: string;
  sku: string;
  tags: string[];
};

const empty: Draft = {
  kind: "physical",
  media: [],
  artifacts: [],
  name: "",
  category: CATEGORIES[0]?.name || "",
  subcategory: "",
  price: "",
  materials: [],
  style: "",
  color: "",
  size: "",
  weight: "",
  specs: [],
  description: "",
  manufacturer: "",
  sku: "",
  tags: [],
  sellerCity: "",
  deliveryCitiesText: "",
  installCitiesText: "",
  processingDays: "1",
  deliveryPickup: false,
  deliveryCourier: false,
  deliveryRussia: true,
  instant: false,
  downloadLimit: 0,
  licenseType: "personal",
  version: "1.0",
  testDriveLimit: 2,
  techStack: "",
  demoUrl: "",
  includesSourceCode: false,
  systemPrompt: "",
  targetAI: "gpt4",
  agentConfig: "{}",
  modelProvider: "openai",
  requiresHosting: false,
  monthlyTokenLimit: 1000000,
  billingCycle: "monthly",
  includedProducts: "",
  fileUrl: "",
  previewUrl: "",
  type: "",
  deliveryZoneText: "",
  serviceMode: "both",
};

/* ЭТАП 2 (п.1): маппинг географии из формы в единый серверный контракт
   deliveryZone/installCities (структура БД не меняется — поля уже
   поддерживаются нормализатором GET /api/products). */
const parseCityList = (s?: string): string[] =>
  String(s || "").split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);

function geoPayload(draft: { sellerCity?: string; deliveryRussia?: boolean; deliveryCitiesText?: string; installCitiesText?: string }) {
  const cities = parseCityList(draft.deliveryCitiesText);
  const installCities = parseCityList(draft.installCitiesText);
  const deliveryZone = draft.deliveryRussia
    ? { mode: "nationwide" as const }
    : cities.length
      ? { mode: "cities" as const, cities }
      : draft.sellerCity
        ? { mode: "city" as const, cities: [draft.sellerCity] }
        : { mode: "nationwide" as const }; // гео не задано — без ограничений (совместимость)
  return { deliveryZone, installCities };
}

function aiAssetsToArtifacts(assets: AICardAssets): MediaArtifact[] {
  const files = [
    ...assets.info_slides.map((url, index) => ({
      file: new File([], `slide-${index + 1}.jpg`, { type: "image/jpeg" }),
      url,
    })),
    {
      file: new File([], "ai-video.mp4", { type: "video/mp4" }),
      url: assets.video_15s,
    },
  ];
  return assignRoles(
    files
      .map(({ file, url }) => makeArtifact(file, url, "local"))
      .filter((artifact): artifact is MediaArtifact => artifact !== null)
  );
}

type AICardStorePatch = Partial<Pick<
  DigitalProduct,
  "aiGenerated" | "ai_status" | "ai_assets" | "aiCover" | "aiBullets" | "previewUrl" | "previewMode" | "gallery" | "videoPreviewUrl"
>>;

export function ProductEditorPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id?: string }>();
  const acc = useSellerAccount();
  const sellerReg = useSellerReg();
  const digitalProducts = useDigitalStore((state) => state.products);
  const createDigitalProduct = useDigitalStore((state) => state.createProduct);
  const updateDigitalProduct = useDigitalStore((state) => state.updateProduct);
  const triggerDigitalAIGeneration = useDigitalStore((state) => state.triggerAIGeneration);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoSaveTimerRef = useRef<number | null>(null);

  const [draft, setDraft] = useState<Draft>(empty);
  const [forceRender, setForceRender] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [descTouched, setDescTouched] = useState(false);
  const [descChecked, setDescChecked] = useState(false);
  const draftRef = useRef<Draft>(empty);
  const [publishing, setPublishing] = useState(false);
  const [savedDraft, setSavedDraft] = useState(false);
  const [published, setPublished] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [digitalAiProductId, setDigitalAiProductId] = useState<string | null>(null);
  const idRef = useRef(id);
  const draftIdRef = useRef(draftId);
  const [showPreview, setShowPreview] = useState(true);
  const [_isAiLoading, setIsAiLoading] = useState(false);

  const editItem = id ? acc.products.find((pp) => pp.id === id) : undefined;
  const isPublishedMode = !!(editItem && editItem.isDraft === false);
  // УМНАЯ ФОРМА: категория диктует набор полей
  const catGroup = CATEGORIES.find((c) => c.name === draft.category)?.group || "";
  const FIELD_VIS: Record<string, { mat?: boolean; style?: boolean; color?: boolean; size?: boolean; weight?: boolean; matLabel?: string }> = {
    // 🏺 Декор и дом: вазы, статуэтки, свечи — все физические атрибуты важны
    decor_home: { mat: true, style: true, color: true, size: false, weight: true },
    // 👗 Одежда и обувь: материал, цвет — критичны; размер = автоскрытие (sizes в группе); стиль и вес — редко
    clothing_shoes: { mat: true, style: false, color: true, size: false, weight: false },
    // 👜 Аксессуары: сумки, украшения, часы — материал, стиль, цвет; размер — опц.; вес не важен
    accessories: { mat: true, style: true, color: true, size: false, weight: false },
    // 📱 Техника: цвет + вес; материала/стиля/размера нет (есть габариты в группе)
    tech: { mat: false, style: false, color: true, size: false, weight: true },
    // 🔧 Фурнитура: крепёж, ручки — материал, цвет, размер, вес; стиль не нужен
    hardware: { mat: true, style: false, color: true, size: true, weight: true },
    // 🪴 Быт и сад: инструменты, горшки — материал, цвет, размер, вес; стиль не нужен
    home_garden: { mat: true, style: false, color: true, size: true, weight: true },
    // 🧴 Красота: косметика — СОСТАВ, цвет, вес; стиль/размер не нужны
    beauty: { mat: true, matLabel: "Состав / ингредиенты", style: false, color: true, size: false, weight: true },
    // 🎨 Хобби: рукоделие, игры — материал, стиль, цвет, размер; вес не важен
    hobby: { mat: true, style: true, color: true, size: true, weight: false },
    // 🧱 Стройматериалы: кирпич, доски — материал, цвет, размер, вес; стиль не нужен
    construction: { mat: true, style: false, color: true, size: true, weight: true },
    // 🖌️ Отделка: краски, плитка — материал, цвет, размер, вес; стиль не нужен
    finishing: { mat: true, style: false, color: true, size: true, weight: true },
    // 🛋️ Мебель и текстиль: всё показываем, размер = автоскрытие (sleepsize/section в группе)
    furniture_textile: { mat: true, style: true, color: true, size: false, weight: true },
    // 🚿 Сантехника: ванны, смесители — материал, цвет, размер, вес; стиль не нужен
    plumbing_comms: { mat: true, style: false, color: true, size: true, weight: true },
    // 🤖 Цифровые товары: сайты, промты — физ. полей НЕТ
    digital: { mat: false, style: false, color: false, size: false, weight: false },
    // 🛠️ Услуги мастеров: пошив, монтаж — физ. полей НЕТ
    services: { mat: false, style: false, color: false, size: false, weight: false },
    // 🍽️ Фудкорт: кухня, фермеры — СОСТАВ и вес (для доставки); стиль/цвет/размер не нужны
    foodcourt: { mat: true, matLabel: "Состав / ингредиенты", style: false, color: false, size: false, weight: true },
  };
  const vis = FIELD_VIS[catGroup] || { mat: true, style: true, color: true, size: true, weight: true };
  const DIM_IDS = ["height", "diameter", "leaf", "sleepsize", "section", "sizes"];
  const hasDims = getGroupsForCategory(draft.category).some((g: SpecGroupDef) => g.fields.some((f: SpecFieldDef) => DIM_IDS.includes(f.id)));
  const showMat = vis.mat !== false;
  const showStyle = vis.style !== false;
  const showColor = vis.color !== false;
  const showSize = vis.size !== false && !hasDims; // скрыт, если есть точные габариты в группах
  const showWeight = vis.weight !== false;
  const matLabel = vis.matLabel || "Материал";
  const _showAnyBasic = showMat || showStyle || showColor || showSize || showWeight;

  // СИНХРОНИЗАЦИЯ REF ПРИ КАЖДОМ РЕНДЕРЕ (гарантированно актуальные данные, включая фото)
  useEffect(() => {
    draftRef.current = draft;
    idRef.current = id;
    draftIdRef.current = draftId;
  }, [draft, id, draftId]);

  const isInitialized = useRef(false);

  // Инициализация draft ТОЛЬКО ОДИН РАЗ при маунте или смене editItem
  useEffect(() => {
    if (isInitialized.current) return; 
    
    if (editItem) {
      const loadedMedia = (editItem.media && editItem.media.length ? editItem.media : undefined) ||
        useSellerAccount.getState().products.find((x) => String(x.id) === String(editItem.id))?.media || [];
      const loaded = {
        ...empty,
        kind: editItem.kind || "physical",
        /* ИСПРАВЛЕНИЕ «сброса фото при редактировании»: серверный снимок
           товара не содержит media[] (приватные данные владельца), поэтому
           при пустом editItem.media берём медиа из приватного persist-стора
           того же id — иначе повторная публикака записывала товар без фото
           и витрина вырезала его как «товар без изображения». */
        media: loadedMedia,
        artifacts: editItem.artifacts || physicalMediaToArtifacts(loadedMedia),
        name: editItem.name,
        category: editItem.category,
        subcategory: (editItem as any).subcategory || "",
        price: String(editItem.price),
        materials: editItem.materials || [],
        style: editItem.style || "",
        color: editItem.color || "",
        size: editItem.size || "",
        weight: editItem.weight ? String(editItem.weight) : "",
        tags: editItem.tags || [],
        manufacturer: editItem.manufacturer || "",
        sku: editItem.sku || "",
        specs: (editItem.specs || []).map((sp: any) => ({ id: sp.id || "spec-" + Math.random().toString(36).slice(2), key: sp.key || "", value: sp.value || "" })),
        description: editItem.description || "",
        sellerCity: editItem.sellerCity || sellerReg.city || "",
        deliveryRussia: !((editItem as any).deliveryZone && (editItem as any).deliveryZone.mode !== "nationwide"),
        deliveryCitiesText: (Array.isArray((editItem as any).deliveryZone?.cities) ? (editItem as any).deliveryZone.cities : []).join(", "),
        installCitiesText: (Array.isArray((editItem as any).installCities) ? (editItem as any).installCities : []).join(", "),
      };
      const _t1 = setTimeout(() => { setDraft((prev) => (JSON.stringify(prev) !== JSON.stringify(loaded) ? loaded : prev)); }, 0);
      draftRef.current = loaded;
    } else {
      const emptyDraft = { ...empty, sellerCity: sellerReg.city || "" };
      const _t2 = setTimeout(() => { setDraft(emptyDraft); }, 0);
      draftRef.current = emptyDraft;
    }
    isInitialized.current = true;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- город синхронизируется отдельным эффектом ниже, зависимость исключена сознательно
  }, [editItem]);

  // Отдельно обновляем город, если он загрузился позже, но только если поле пустое
  useEffect(() => {
    if (sellerReg.city && !draft.sellerCity) {
      const _t3 = setTimeout(() => { setDraft(prev => (prev.sellerCity !== sellerReg.city ? { ...prev, sellerCity: sellerReg.city } : prev)); }, 0);
    }
  }, [sellerReg.city, draft.sellerCity]);

  // Автосохранение при изменениях draft (кроме specs чтобы не схлопывались поля)
  useEffect(() => {
    // Создаём объект без specs для триггера автосохранения
    const _draftWithoutSpecs = {
      ...draft,
      specs: undefined,
    };
  const autoSaveDraft = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      const currentDraft = draftRef.current;
      if (currentDraft.name.trim() || currentDraft.media.length > 0 || (currentDraft.artifacts?.length ?? 0) > 0 || currentDraft.description.trim()) {
        // РЕЖИМ 1: Редактируем ОПУБЛИКОВАННЫЙ товар — сохраняем в pending-буфер (не трогаем products[])
        if (isPublishedMode && id) {
          try {
            localStorage.setItem(`pending-${id}`, JSON.stringify(currentDraft));
            console.log(`💾 Pending сохранён для товара ${id}`);
          } catch (e) { console.warn(e); }
          setSavedDraft(true);
          setTimeout(() => setSavedDraft(false), 2000);
          return;
        }
        
        // РЕЖИМ 2: Новый товар или черновик — сохраняем в products[]
        const draftIdToUse = id || draftId || "d" + Date.now().toString(36);
        const data = {
          id: draftIdToUse,
          kind: currentDraft.kind === "digital" ? ("digital" as const) : ("physical" as const),
          name: currentDraft.name.trim() || "Без названия",
          category: currentDraft.category, subcategory: currentDraft.subcategory,
          price: currentDraft.price ? +currentDraft.price : 0,
          description: currentDraft.description.trim(),
          materials: currentDraft.materials,
          style: currentDraft.style || undefined,
          color: currentDraft.color || undefined,
          size: currentDraft.size || undefined,
          weight: currentDraft.weight ? +currentDraft.weight : undefined,
          specs: currentDraft.specs.filter((s) => s.key.trim() && s.value.trim()).map(({ id, key, value }) => ({ id, key, value })),
          media: currentDraft.media,
          artifacts: currentDraft.artifacts || [],
          sellerCity: currentDraft.sellerCity,
          ...geoPayload(currentDraft),
          instant: currentDraft.instant,
          isDraft: editItem ? editItem.isDraft !== false : true,
          draftSavedAt: new Date().toISOString(),
          createdAt: editItem?.createdAt || new Date().toISOString(),
        };
        
        if (id) {
          acc.updateProduct(id, data);
        } else {
          if (!draftId) {
            // Первый раз создаём черновик
            acc.addProduct(data);
            setDraftId(draftIdToUse);
          } else {
            // Обновляем существующий черновик
            acc.updateProduct(draftId, data);
          }
        }
      }
    }, 3000); // Сохраняем через 3 секунды после последнего изменения
  };
    autoSaveDraft();
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [
    draft,
    draftId,
    editItem,
    id,
    acc,
    isPublishedMode,
  ]);

  // Сохранение при закрытии вкладки/переходе
  useEffect(() => {
    const handleBeforeUnload = (_e: BeforeUnloadEvent) => {
      if (draft.name.trim() || draft.media.length > 0 || (draft.artifacts?.length ?? 0) > 0 || draft.description.trim()) {
        const draftIdToUse = id || draftId || "d" + Date.now().toString(36);
        const data = {
          id: draftIdToUse,
          kind: draft.kind === "digital" ? ("digital" as const) : ("physical" as const),
          name: draft.name.trim() || "Без названия",
          category: draft.category, subcategory: draft.subcategory,
          price: draft.price ? +draft.price : 0,
          description: draft.description.trim(),
          materials: draft.materials,
          style: draft.style || undefined,
          color: draft.color || undefined,
          size: draft.size || undefined,
          weight: draft.weight ? +draft.weight : undefined,
          specs: draft.specs.filter((s) => s.key.trim() && s.value.trim()).map(({ id, key, value }) => ({ id, key, value })),
          media: draft.media,
          artifacts: draft.artifacts || [],
          sellerCity: draft.sellerCity,
          ...geoPayload(draft),
          instant: draft.instant,
          isDraft: editItem ? editItem.isDraft !== false : true,
          draftSavedAt: new Date().toISOString(),
          createdAt: editItem?.createdAt || new Date().toISOString(),
        };
        
        if (id) {
          acc.updateProduct(id, data);
        } else {
          if (!draftId) {
            acc.addProduct(data);
            setDraftId(draftIdToUse);
          } else {
            acc.updateProduct(draftId, data);
          }
        }
      }
    };
    
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [draft, id, draftId, acc, editItem]);

  // СОХРАНЕНИЕ ПРИ ВЫХОДЕ СО СТРАНИЦЫ (навигация внутри SPA)
  useEffect(() => {
    return () => {
      const currentDraft = draftRef.current;
      const currentId = idRef.current;
      const currentDraftId = draftIdRef.current;
      
      if (currentDraft.name.trim() || currentDraft.media.length > 0 || (currentDraft.artifacts?.length ?? 0) > 0 || currentDraft.description.trim() || currentDraft.manufacturer || currentDraft.sku || (currentDraft.tags && currentDraft.tags.length > 0)) {
        const draftIdToUse = currentId || currentDraftId || "d" + Date.now().toString(36);
        // MERGE: берём существующий черновик из store, чтобы пустые поля НЕ затирали сохранённые
        const existing: any = useSellerAccount.getState().products.find((pp: any) => pp.id === draftIdToUse);
        // ОПУБЛИКОВАННЫЙ товар не трогаем при автосохранении выхода (иначе он станет черновиком)
        if (existing && existing.isDraft === false) return;
        const data = {
          id: draftIdToUse,
          kind: currentDraft.kind === "digital" ? ("digital" as const) : ("physical" as const),
          name: currentDraft.name.trim() || existing?.name || "Без названия",
          category: currentDraft.category || existing?.category || "", subcategory: currentDraft.subcategory || (existing as any)?.subcategory || "",
          price: currentDraft.price ? +currentDraft.price : (existing?.price || 0),
          description: currentDraft.description.trim() || existing?.description || "",
          materials: (currentDraft.materials && currentDraft.materials.length) ? currentDraft.materials : (existing?.materials || []),
          manufacturer: currentDraft.manufacturer || existing?.manufacturer || "",
          sku: currentDraft.sku || existing?.sku || "",
          tags: (currentDraft.tags && currentDraft.tags.length) ? currentDraft.tags : (existing?.tags || []),
          style: currentDraft.style || existing?.style || undefined,
          color: currentDraft.color || existing?.color || undefined,
          size: currentDraft.size || existing?.size || undefined,
          weight: currentDraft.weight ? +currentDraft.weight : (existing?.weight || undefined),
          specs: (currentDraft.specs && currentDraft.specs.some((sp: any) => sp.key.trim() && sp.value.trim())) ? currentDraft.specs.filter((sp: any) => sp.key.trim() && sp.value.trim()).map(({ id: specId, key, value }: any) => ({ id: specId, key, value })) : (existing?.specs || []),
          media: (currentDraft.media && currentDraft.media.length) ? currentDraft.media : (existing?.media || []),
          artifacts: currentDraft.artifacts || existing?.artifacts || [],
          sellerCity: currentDraft.sellerCity || existing?.sellerCity || "",
          ...geoPayload(currentDraft),
          instant: currentDraft.instant ?? existing?.instant,
          isDraft: existing ? existing.isDraft !== false : true,
          draftSavedAt: new Date().toISOString(),
          createdAt: existing?.createdAt || new Date().toISOString(),
        };
        
        // Используем getState() для доступа к АКТУАЛЬНОМУ store (не через замыкание acc)
        const store = useSellerAccount.getState();
        if (currentId) {
          store.updateProduct(currentId, data);
        } else if (currentDraftId) {
          store.updateProduct(currentDraftId, data);
        } else {
          store.addProduct(data);
        }
      }
    };
  }, []);

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const list = Array.from(files);
    list.forEach((f) => {
      const r = new FileReader();
      r.onload = () => {
        setDraft((prev) => {
          const base = prev.artifacts && prev.artifacts.length ? prev.artifacts : physicalMediaToArtifacts(prev.media);
          if (base.length >= 10) return prev;
          const art = makeArtifact(f, r.result as string, "local");
          if (!art) return prev;
          const artifacts = assignRoles([...base, art]);
          return { ...prev, artifacts, media: artifactsToPhysicalMedia(artifacts) };
        });
      };
      r.readAsDataURL(f);
    });
  };

  const removeMedia = (idx: number) => {
    setDraft((prev) => {
      const base = prev.artifacts && prev.artifacts.length ? prev.artifacts : physicalMediaToArtifacts(prev.media);
      const artifacts = assignRoles(base.filter((_, i) => i !== idx));
      return { ...prev, artifacts, media: artifactsToPhysicalMedia(artifacts) };
    });
  };

  const dataUrlToFile = async (dataUrl: string, name: string): Promise<File> => {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], name, { type: blob.type || "application/octet-stream" });
  };

  const mediaArtifacts = useMemo(
    () => (draft.artifacts && draft.artifacts.length ? draft.artifacts : physicalMediaToArtifacts(draft.media)),
    [draft.artifacts, draft.media]
  );
  const mediaForPreview = useMemo<{ type: "image" | "video" | "3d"; url: string }[]>(
    () => mediaArtifacts.map((artifact) => ({
      type: artifact.modality === "model3d" ? "3d" : artifact.modality,
      url: artifact.url,
    })),
    [mediaArtifacts]
  );
  const digitalPreviewFields = useMemo(() => artifactsToDigitalFields(mediaArtifacts), [mediaArtifacts]);
  const first3d = mediaArtifacts.find((a) => a.modality === "model3d" && RENDERABLE_3D_EXTS.includes(extOf(a.name)));
  const viewerKind3d = (((digitalCatalog.types as any)["3d_model"]?.viewerKind) || "image") as ViewerKind;
  const currentAICardProductId = draft.kind === "digital"
    ? (id?.startsWith("dp-") ? id : digitalAiProductId)
    : (id || draftId);

  const ensureDigitalAICardProduct = (): string | null => {
    const existingId = id?.startsWith("dp-") ? id : digitalAiProductId;
    if (existingId && digitalProducts.some((product) => product.id === existingId)) return existingId;

    if (useAppStore.getState().session?.role !== "seller") {
      alert("Войдите в аккаунт продавца, чтобы запустить AI-студию.");
      return null;
    }

    const previewMode = draft.previewMode === "video" || draft.previewMode === "demo" || draft.previewMode === "3d"
      ? draft.previewMode
      : "image";
    const licenseType = draft.licenseType === "commercial" || draft.licenseType === "extended" || draft.licenseType === "editorial"
      ? draft.licenseType
      : "personal";
    const productId = existingId || `dp-${Date.now().toString(36)}`;
    const product = createDigitalProduct({
      id: productId,
      type: (draft.type || "3d_model") as DigitalProductType,
      title: draft.name.trim() || "Черновик цифрового товара",
      description: draft.description,
      price: Number(draft.price) || 0,
      licenseType,
      version: draft.version || "1.0",
      fileUrl: draft.fileUrl || "",
      previewUrl: draft.previewUrl || digitalPreviewFields.previewUrl || "",
      previewMode,
      testDriveLimit: draft.testDriveLimit ?? 2,
      status: "draft",
    });
    if (!product) {
      alert("Не удалось сохранить цифровой черновик для AI-студии.");
      return null;
    }
    setDigitalAiProductId(product.id);
    return product.id;
  };

  const updateAICardProduct = (productId: string, patch: AICardStorePatch): boolean => {
    if (draft.kind === "digital") return updateDigitalProduct(productId, patch);
    acc.updateProduct(productId, {
      aiGenerated: patch.aiGenerated,
      ai_status: patch.ai_status,
      ai_assets: patch.ai_assets,
    });
    return true;
  };

  const applyAICardAssets = (productId: string, assets: AICardAssets, videoFirst = false) => {
    const artifacts = aiAssetsToArtifacts(assets);
    const digitalFields = artifactsToDigitalFields(artifacts);
    const media = artifactsToPhysicalMedia(artifacts);
    const video = media.find((item) => item.type === "video");
    const cardMedia = videoFirst && video
      ? [video, ...media.filter((item) => item.type !== "video")]
      : media;

    if (draft.kind === "digital") {
      const previewUrl = videoFirst && video ? video.url : digitalFields.previewUrl || "";
      const previewMode = videoFirst && video ? "video" : digitalFields.previewMode || "image";
      if (!updateAICardProduct(productId, {
        aiGenerated: true,
        ai_status: "ready",
        ai_assets: assets,
        aiCover: assets.hero_image,
        previewUrl,
        previewMode,
        gallery: digitalFields.gallery || [],
        videoPreviewUrl: digitalFields.videoPreviewUrl,
      })) {
        alert("Не удалось применить AI-ассеты к цифровому товару.");
        return;
      }
      setDraft((previous) => ({
        ...previous,
        artifacts,
        media: cardMedia,
        previewUrl,
        previewName: videoFirst && video ? "ai-video.mp4" : digitalFields.previewName,
        previewMode,
        videoPreviewUrl: digitalFields.videoPreviewUrl,
        gallery: digitalFields.gallery || [],
      }));
      return;
    }

    setDraft((previous) => ({ ...previous, media: cardMedia }));
    acc.updateProduct(productId, { media: cardMedia });
  };

  // База знаний для "умных" подсказок ИИ
  const aiSuggestions = {
    vases: {
      material: "Керамика, шамотная глина",
      style: "Бохо, скандинавский минимализм",
      color: "Терракота, шалфей, натуральный",
      tags: ["ваза", "керамика", "ручная работа", "декор", "интерьер"],
      sizeHint: "Например: Ø 15 см, высота 25 см",
      weightHint: "Например: 1.2",
      description: `Уникальная [Название] ручной работы. Идеально дополнит интерьер в стиле [Стиль].

Особенности:
- Материал: [Материал]
- Уход: Протирать влажной тканью, беречь от ударов.

Каждое изделие уникально и может незначительно отличаться от фото.`
    },
    textile: {
      material: "100% хлопок, лен",
      style: "Скандинавский, прованс",
      color: "Натуральный, бежевый, молочный",
      tags: ["текстиль", "хлопок", "уют", "ручная работа", "эко"],
      sizeHint: "Например: 40x60 см",
      weightHint: "Например: 0.3",
      description: `Уютный текстиль ручной работы из натуральных материалов.

Особенности:
- Состав: [Материал]
- Уход: Бережная стирка при 30°C.

Создаст атмосферу тепла и комфорта в вашем доме.`
    },
    candles: {
      material: "Соевый воск, хлопковый фитиль",
      style: "Минимализм, лофт",
      color: "Белый, черный, пастельные тона",
      tags: ["свеча", "соевый воск", "аромат", "уют", "подарок"],
      sizeHint: "Например: Ø 7 см, высота 10 см",
      weightHint: "Например: 0.2",
      description: `Ароматическая свеча ручной работы из натурального воска.

Особенности:
- Материал: [Материал]
- Время горения: около 30-40 часов.

Идеальный подарок или элемент декора для создания атмосферы.`
    },
    toys: {
      material: "Дерево, гипоаллергенные краски",
      style: "Эко, Монтессори",
      color: "Натуральный, пастельный",
      tags: ["игрушка", "дерево", "эко", "для детей", "ручная работа"],
      sizeHint: "Например: 15x10x5 см",
      weightHint: "Например: 0.15",
      description: `Безопасная деревянная игрушка ручной работы.

Особенности:
- Материал: [Материал]
- Безопасность: Покрыта натуральным маслом или гипоаллергенной краской.

Развивает мелкую моторику и воображение ребенка.`
    },
    default: {
      material: "Натуральные материалы",
      style: "Универсальный, современный",
      color: "Уточняется",
      tags: ["ручная работа", "уникальный дизайн", "подарок", "авторская работа"],
      sizeHint: "Укажите точные габариты (ДхШхВ)",
      weightHint: "Укажите вес в кг",
      description: `Уникальное изделие ручной работы.

Особенности:
- Материал: [Материал]
- Уход: [Уточните правила ухода]

Сделано с любовью и вниманием к деталям.`
    }
  };

  const autoFillCharacteristics = () => {
    setIsAiLoading(true);
    
    setTimeout(() => {
      const cat = draft.category.toLowerCase();
      let suggestion = aiSuggestions.default;
      
      if (cat.includes("ваз") || cat.includes("кашпо")) suggestion = aiSuggestions.vases;
      else if (cat.includes("текстиль") || cat.includes("плед") || cat.includes("подушк")) suggestion = aiSuggestions.textile;
      else if (cat.includes("свеч") || cat.includes("мыло")) suggestion = aiSuggestions.candles;
      else if (cat.includes("игруш") || cat.includes("кукл")) suggestion = aiSuggestions.toys;

      setDraft({
        ...draft,
        materials: [suggestion.material],
        style: suggestion.style,
        color: suggestion.color,
        tags: suggestion.tags,
        size: suggestion.sizeHint,
        weight: suggestion.weightHint,
        description: suggestion.description.replace("[Название]", draft.name || "Изделие").replace("[Стиль]", suggestion.style).replace("[Материал]", suggestion.material),
      });
      
      setIsAiLoading(false);
      setSavedDraft(true);
      setTimeout(() => setSavedDraft(false), 2000);
    }, 1500);
  };

  const _generateAIDescription = () => {
    const name = draft.name.trim() || "Изделие";
    const mat = draft.materials.length ? draft.materials.join(", ") : "";
    const style = draft.style;
    const color = draft.color;
    const size = draft.size;
    const specs = draft.specs.filter((sp) => sp.key.trim() && sp.value.trim());
    const specsLines = specs.slice(0, 6).map((s) => `• ${s.key}: ${s.value}`).join("\n");
    const hasSpecs = specs.length > 0;
    const catObj = CATEGORIES.find((c) => c.name === draft.category);
    const group = catObj?.group || "";
    const matLine = mat ? ` Материалы: ${mat.toLowerCase()}.` : "";
    const styleLine = style ? ` Стиль — «${style}».` : "";
    const colorLine = color ? ` Цвет — ${color.toLowerCase()}.` : "";

    const T: Record<string, { e: string; ft: string; bt: string; intro: string; defFeats: string[]; bens: string[]; close: string }> = {
      tech: { e: "🔧", ft: "Ключевые характеристики", bt: "Почему выбирают", intro: `${name} — современное технологическое решение для требовательных пользователей.${styleLine} Надёжность, эргономика и продуманная функциональность.`, defFeats: ["Высокая производительность", "Энергоэффективность", "Современная элементная база", "Простота настройки"], bens: ["Гарантия качества и надёжности", "Поддержка производителя", "Совместимость со стандартами", "Долгий срок службы"], close: "📦 В комплекте: устройство, документация, фирменная упаковка.\n🚚 Отправка в день заказа по всей России." },
      decor_home: { e: "🏺", ft: "Особенности изделия", bt: "Для вашего дома", intro: `${name} — авторский предмет декора, который оживляет интерьер.${matLine}${styleLine} Каждая деталь продумана и сделана с любовью.`, defFeats: ["Ручная работа", "Уникальный дизайн", "Экологичные материалы", "Гармоничные пропорции"], bens: ["Преображает интерьер", "Создаёт уют и настроение", "Отличный подарок", "Долго радует глаз"], close: "🎁 Бережно упакуем для доставки или подарка.\n🚚 Отправка по всей России с надёжной упаковкой." },
      furniture_textile: { e: "🛋️", ft: "Параметры изделия", bt: "Почему это удобно", intro: `${name} — комфорт и стиль для вашего дома.${matLine}${styleLine} Продуманная эргономика и качественные материалы.`, defFeats: ["Прочная конструкция", "Износостойкие материалы", "Продуманная эргономика", "Лёгкий уход"], bens: ["Комфорт каждый день", "Долговечность", "Впишется в любой интерьер", "Практичность в уходе"], close: "🚚 Доставка в собранном или разобранном виде — как удобнее.\n📦 Надёжная упаковка гарантирует сохранность." },
      clothing_shoes: { e: "👗", ft: "Детали изделия", bt: "Преимущества", intro: `${name} — стиль и комфорт в каждой детали.${matLine}${styleLine}${colorLine}`, defFeats: ["Аккуратные швы и фурнитура", "Комфортная посадка", "Износостойкие материалы", "Лёгкий уход"], bens: ["Комфорт при носке весь день", "Сохраняет вид после стирки", "Универсальный стиль", "Подходит для любого случая"], close: "📏 Поможем подобрать размер — напишите нам.\n🚚 Быстрая отправка и примерка при получении." },
      accessories: { e: "👜", ft: "Особенности", bt: "Почему выбирают", intro: `${name} — аксессуар, который завершает образ.${matLine}${styleLine}${colorLine} Качество деталей и внимание к мелочам.`, defFeats: ["Качественная фурнитура", "Продуманная организация", "Износостойкие материалы", "Универсальный дизайн"], bens: ["Подходит к любому образу", "Вместительность и удобство", "Долговечность", "Статусный внешний вид"], close: "🎁 Упакуем в подарочный пакет по запросу.\n🚚 Отправка в день заказа." },
      hardware: { e: "🔩", ft: "Технические параметры", bt: "Почему выбирают", intro: `${name} — надёжное решение для монтажа и сборки.${matLine} Проверенное качество и точность изготовления.`, defFeats: ["Точные размеры и допуски", "Коррозийная стойкость", "Высокая нагрузочная способность", "Простой монтаж"], bens: ["Надёжность крепления", "Долгий срок службы", "Совместимость со стандартами", "Проверенный производитель"], close: "📦 Комплектация согласно спецификации.\n🚚 Отгрузка со склада в день заказа." },
      home_garden: { e: "🪴", ft: "Особенности", bt: "Преимущества", intro: `${name} — практичный помощник для дома и сада.${matLine} Удобство, надёжность и продуманность.`, defFeats: ["Прочные материалы", "Удобство в использовании", "Компактное хранение", "Лёгкий уход"], bens: ["Экономит время и силы", "Служит несколько сезонов", "Безопасен для семьи и питомцев", "Универсальное применение"], close: "📦 Компактная упаковка для удобной доставки.\n🚚 Отправка по всей России." },
      beauty: { e: "🧴", ft: "Состав и действие", bt: "Почему выбирают", intro: `${name} — забота о вашей красоте и самочувствии.${matLine} Мягкие формулы и продуманный состав.`, defFeats: ["Натуральные компоненты", "Без агрессивных добавок", "Подходит для ежедневного ухода", "Приятная текстура и аромат"], bens: ["Видимый результат", "Безопасный состав", "Комфорт в применении", "Подходит для чувствительной кожи"], close: "🧴 Гигиеничная упаковка сохраняет свойства.\n🚚 Отправка с соблюдением условий хранения." },
      hobby: { e: "🎨", ft: "Особенности набора", bt: "Почему это увлекает", intro: `${name} — для творчества и вдохновения.${matLine}${styleLine} Качество, которое ценят мастера и новички.`, defFeats: ["Всё необходимое в комплекте", "Качественные материалы", "Понятная инструкция", "Подходит для любого уровня"], bens: ["Развивает навыки", "Отвлекает от рутины", "Готовый результат радует", "Отличный подарок творческим людям"], close: "🎨 Дополнения и расходники всегда в наличии.\n🚚 Бережная упаковка и быстрая отправка." },
      construction: { e: "🧱", ft: "Технические характеристики", bt: "Почему выбирают", intro: `${name} — прочность и надёжность для вашего объекта.${matLine} Соответствие стандартам и стабильное качество.`, defFeats: ["Высокая прочность", "Стойкость к нагрузкам", "Долговечность", "Соответствие ГОСТ"], bens: ["Проверенное качество", "Точная геометрия", "Удобство монтажа", "Долгий срок службы"], close: "🚚 Доставка на объект по графику.\n📦 Паллетная упаковка для сохранности." },
      finishing: { e: "🖌️", ft: "Характеристики покрытия", bt: "Преимущества отделки", intro: `${name} — эстетика и долговечность отделки.${matLine}${styleLine} Ровное покрытие и стойкий цвет.`, defFeats: ["Стойкий цвет", "Ровное нанесение", "Влагостойкость", "Экологичный состав"], bens: ["Преображает интерьер", "Скрывает неровности", "Лёгкий уход", "Долго сохраняет вид"], close: "📦 Бесплатно поможем рассчитать количество.\n🚚 Отправка по всей России." },
      plumbing_comms: { e: "🚿", ft: "Технические параметры", bt: "Почему выбирают", intro: `${name} — надёжность инженерных систем вашего дома.${matLine} Точность изготовления и герметичность.`, defFeats: ["Герметичность соединений", "Стойкость к давлению", "Коррозийная стойкость", "Простой монтаж"], bens: ["Без протечек и поломок", "Долгий срок службы", "Совместимость с системами", "Гарантия производителя"], close: "📦 Комплектация: изделие, паспорт, крепёж.\n🚚 Отправка в день заказа." },
      digital: { e: "🤖", ft: "Что входит", bt: "Преимущества", intro: `${name} — цифровой продукт нового поколения.${styleLine} Мгновенный доступ после оплаты.`, defFeats: ["Полный исходный комплект", "Инструкция по установке", "Поддержка при запуске", "Обновления включены"], bens: ["Мгновенная доставка", "Не требует склада и логистики", "Масштабируемость", "Экономия времени"], close: "⚡ Файл придёт сразу после оплаты.\n💬 Поддержка в чате 7 дней после покупки." },
      services: { e: "🛠️", ft: "Что входит в услугу", bt: "Почему доверяют", intro: `${name} — профессиональное выполнение под ключ.${matLine} Опыт, аккуратность и соблюдение сроков.`, defFeats: ["Консультация и замер", "Выполнение под ключ", "Уборка после работ", "Гарантия на работы"], bens: ["Опытные мастера", "Соблюдение сроков", "Прозрачная смета", "Гарантия результата"], close: "📅 Запись на удобное время в чате.\n📍 Работаем по городу и области." },
      foodcourt: { e: "🍽️", ft: "Состав и особенности", bt: "Почему выбирают", intro: `${name} — свежесть и вкус домашней кухни.${matLine} Готовим из проверенных локальных продуктов.`, defFeats: ["Натуральные ингредиенты", "Без консервантов", "Готовим в день заказа", "Порции как дома"], bens: ["Свежесть каждый день", "Домашний вкус", "Честные порции", "Гигиеничная упаковка"], close: "🍽 Доставка по слотам — выберите удобное время.\n❄️ Термоупаковка сохраняет температуру." },
      default: { e: "📋", ft: "Особенности", bt: "Преимущества", intro: `${name} — качественное изделие, созданное с вниманием к деталям.${matLine}${styleLine}`, defFeats: ["Продуманные пропорции", "Качественное исполнение", "Внимание к деталям", "Универсальное применение"], bens: ["Высокое качество", "Экологичность", "Долговечность", "Подходит в качестве подарка"], close: "📦 Фирменная упаковка, инструкция по уходу.\n🚚 Отправка в день заказа по России." },
    };

    const t = T[group] || T.default;
    const feats = hasSpecs ? specsLines : t.defFeats.map((f) => "• " + f).join("\n");
    const bens = t.bens.map((b) => "• " + b).join("\n");
    const extra = [size ? `• Размер: ${size}` : "", color && group !== "clothing_shoes" && group !== "accessories" ? `• Цвет: ${color}` : ""].filter(Boolean).join("\n");
    const desc = `${t.intro}\n\n${t.e} ${t.ft}:\n${feats}${extra ? "\n" + extra : ""}\n\n✅ ${t.bt}:\n${bens}\n\n${t.close}`;
    setDraft({ ...draft, description: desc });
  };

  const handlePublish = async () => {
    /* Цифровой товар: публикация через useDigitalStore — тот же путь, что в мастере */
    if (draft.kind === "digital") {
      setPublishing(true);
      const srv: DigitalMediaFields = {};
      try {
        const arts = (draft.artifacts && draft.artifacts.length ? draft.artifacts : physicalMediaToArtifacts(draft.media));
        const ttype = (draft.type || "3d_model") as any;
        for (const a of arts) {
          const f = await dataUrlToFile(a.url, a.name);
          if (a.modality === "model3d") {
            if (!srv.fileUrl) {
              srv.fileUrl = await uploadDigitalAsset("product", f, ttype);
              srv.fileName = a.name;
              if (RENDERABLE_3D_EXTS.includes(extOf(a.name))) {
                srv.preview3dUrl = await uploadDigitalAsset("preview", f, ttype);
                srv.preview3dName = a.name;
              }
            }
          } else if (a.modality === "image") {
            if (!srv.previewUrl) {
              const wf = await makeWatermarkedFile(f);
              srv.previewUrl = await uploadDigitalAsset("preview", wf, ttype);
              srv.previewName = a.name;
              srv.previewMode = "image";
            } else if ((srv.gallery?.length || 0) < 10) {
              srv.gallery = [...(srv.gallery || []), await uploadDigitalAsset("preview", f, ttype)];
            }
          } else if (a.modality === "video" && !srv.videoPreviewUrl) {
            srv.videoPreviewUrl = await uploadDigitalAsset("preview", f, ttype);
          }
        }
      } catch (e) {
        setPublishing(false);
        alert(e instanceof DigitalUploadError ? e.message : "Не удалось загрузить медиа на сервер.");
        return;
      }
      try {
        await useTariffStore.getState().assertLimit("product_create");
      } catch (e) {
        setPublishing(false);
        alert(e instanceof LimitReachedError ? "Лимит товаров исчерпан. Улучшите тариф или докупите пакет." : "Сервер лимитов недоступен, попробуйте позже.");
        return;
      }
      const errs: string[] = [];
      if (!draft.category) errs.push("Выберите категорию.");
      if (!draft.name.trim() || draft.name.trim().length < 5) errs.push("Название: минимум 5 символов.");
      if (!draft.description || draft.description.trim().length < 20) errs.push("Описание: минимум 20 символов.");
      if (draft.price === "" || !(Number(draft.price) >= 0 && Number(draft.price) <= 1000000)) errs.push("Цена: 0–1 000 000.");
      if (!srv.fileUrl) errs.push("Загрузите файл продукта (3D/документ).");
      if (!srv.previewUrl) errs.push("Загрузите превью (png/jpg).");
      if (errs.length) { setPublishing(false); alert(errs.join("\n")); return; }
      const reg = useSellerReg.getState();
      const finalId = id || draftId || "dp-" + Date.now().toString(36);
      const data = {
        id: finalId,
        name: draft.name.trim(),
        category: draft.category,
        subcategory: draft.subcategory,
        price: +draft.price,
        description: draft.description.trim(),
        kind: "digital" as const,
        digitalMeta: {
          type: draft.type || "",
          fileUrl: srv.fileUrl,
          previewUrl: srv.previewUrl,
          preview3dUrl: srv.preview3dUrl,
          videoPreviewUrl: srv.videoPreviewUrl,
          gallery: srv.gallery,
          licenseType: draft.licenseType || "personal",
          version: draft.version || "1.0",
          testDriveLimit: draft.testDriveLimit ?? 2,
          downloadLimit: draft.downloadLimit || 0,
          instant: draft.instant,
          techStack: draft.techStack,
          demoUrl: draft.demoUrl,
          includesSourceCode: draft.includesSourceCode,
          systemPrompt: draft.systemPrompt,
          targetAI: draft.targetAI,
          agentConfig: draft.agentConfig,
          modelProvider: draft.modelProvider,
          requiresHosting: draft.requiresHosting,
          monthlyTokenLimit: draft.monthlyTokenLimit,
          billingCycle: draft.billingCycle,
          includedProducts: draft.includedProducts,
        },
        sellerCity: reg.city || "",
        ownerId: useAppStore.getState().session?.userId,
        isDraft: false,
        createdAt: new Date().toISOString(),
      };
      fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      })
        .then((r) => r.json())
        .then((d) => {
          if (d && d.ok) {
            acc.addProduct(data);
            setPublished(true);
            alert("Цифровой товар опубликован!");
          } else {
            setPublishing(false);
            alert("Ошибка публикации: " + (d && d.error || "неизвестно"));
          }
        })
        .catch((e) => { setPublishing(false); alert("Ошибка сети: " + e.message); });
      return;
    }
    if (!draft.name.trim() || !draft.price || draft.media.length === 0) {
      alert("Заполните название, цену и загрузите хотя бы одно фото");
      return;
    }
    
    setPublishing(true);
    setTimeout(() => {
      // Единый id: URL -> черновик -> новый
      const finalId = id || draftId || "p" + Date.now().toString(36);
      const reg = useSellerReg.getState();
      const data = {
        id: finalId,
        name: draft.name.trim(),
        category: draft.category, subcategory: draft.subcategory,
        price: +draft.price,
        description: draft.description.trim(),
        materials: draft.materials,
        style: draft.style || undefined,
        color: draft.color || undefined,
        size: draft.size || undefined,
        weight: draft.weight ? +draft.weight : undefined,
        specs: draft.specs.filter((s) => s.key.trim() && s.value.trim()).map(({ id, key, value }) => ({ id, key, value })),
        media: draft.media,
        manufacturer: draft.manufacturer || undefined,
        sku: draft.sku || undefined,
        tags: draft.tags || [],
        /* ИСПРАВЛЕНИЕ видимости товара: раньше при пустом поле города в
           форму подставлялась строка "Россия" — не-город, который ломал
           серверный geo-фильтр и калькулятор логистики. Теперь fallback:
           город профиля продавца; если и он пуст — sellerCity остаётся
           пустым, а зона = nationwide (товар виден всем). */
        sellerCity: draft.sellerCity || reg.city || "",
        ...geoPayload({ ...draft, sellerCity: draft.sellerCity || reg.city || "" }),
        shopName: reg.shopName || "Мастерская",
        legalType: reg.legalType || "self_employed",
        inn: reg.inn || "",
        avatar: reg.shopLogo || reg.masterAvatar || "",
        ownerId: useAppStore.getState().session?.userId,
        instant: draft.instant,
        isDraft: false,
        draftSavedAt: undefined,
        createdAt: editItem?.createdAt || new Date().toISOString(),
      };
      
      // Всегда обновляем существующую запись (addProduct только для brand-new)
      const existing = acc.products.find((x) => x.id === finalId);
      if (existing) {
        acc.updateProduct(finalId, data);
      } else {
        acc.addProduct(data);
      }
      
      /* Синхронизация с сервером. ИСПРАВЛЕНИЕ: витрина (useMarketProducts)
         теперь читает публичный кэш, который наполняется ответом ЭТОГО же
         POST /api/products — сразу после подтверждения публикации. Без
         обновления кэша новый товар продавца был бы виден только ему
         (из локального persist-стора), а покупатель увидел бы его лишь
         после перезагрузки страницы. */
      fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
        .then((r) => r.json().catch(() => null))
        .then((d) => {
          if (d && d.ok) {
            publicProductsUpsert(data);
          } else if (d && d.error) {
            console.warn('[Product Sync] сервер отклонил публикацию:', d.error);
          }
        })
        .catch(e => console.error('[Product Sync] error', e));
      
      // Обновляем URL чтобы не создавать дубликаты при следующем автосохранении
      if (!id) {
        navigate(`/seller/product/${finalId}/edit`, { replace: true });
      }
      
      setPublishing(false);
      setPublished(true);
      // Очищаем pending-буфер
      localStorage.removeItem(`pending-${finalId}`);
      setTimeout(() => navigate("/seller/dashboard"), 1500);
    }, 1000);
  };



  // Автосохранение черновика (вызывается при изменениях с дебаунсом)

  const importantLabelsForScore = getGroupsForCategory(draft.category).flatMap((g: SpecGroupDef) => g.fields.filter((f: SpecFieldDef) => f.important && !(f.hideIf && f.hideIf.test(draft.category))).map((f: SpecFieldDef) => f.unit ? `${f.label}, ${f.unit}` : f.label));
  const qualityPercent = calculateQualityScore(draft, importantLabelsForScore);


  /* ===== AI-КОМПОЗИТОР ОПИСАНИЯ ===== */
  const buildDescription = (d: any): string => {
    const name = (d.name || "").trim();
    const cat = (d.category || "").trim();
    if (name.length < 3 || !cat) return "";
    if (d.kind === "digital") {
      const format = d.type ? digitalFormatByType[d.type as DigitalProductType] : null;
      const categoryName = CATEGORIES.find((category) => category.slug === cat)?.name || cat;
      const parts = [`${name} — цифровой товар${format ? ` «${format.label}»` : ""} в категории ${categoryName.toLowerCase()}.`];
      const facts: string[] = [];
      if (d.licenseType || format?.defaultLicense) facts.push(`лицензия — ${d.licenseType || format?.defaultLicense}`);
      if (format?.hasVersion && d.version) facts.push(`версия — ${d.version}`);
      if (d.techStack?.trim()) facts.push(`технологии — ${d.techStack.trim()}`);
      if (d.demoUrl?.trim()) facts.push(`демо — ${d.demoUrl.trim()}`);
      if (facts.length) parts.push(`Параметры продукта: ${facts.join(", ")}.`);
      const specs = (d.specs || []).filter((sp: any) => sp.key && sp.value && sp.value !== "—").slice(0, 6);
      if (specs.length) parts.push("Особенности:\n" + specs.map((sp: any) => `• ${sp.key}: ${sp.value}`).join("\n"));
      parts.push("Доступ к цифровому товару предоставляется после оплаты через защищённую выдачу.");
      return parts.join("\n\n");
    }
    const mat = (d.materials && d.materials[0] || "").trim();
    const parts: string[] = [];
    parts.push(`${name} — ${cat.toLowerCase()}${d.subcategory ? ` (${d.subcategory.toLowerCase()})` : ""}${d.manufacturer ? ` от ${d.manufacturer}` : ""}.`);
    const facts: string[] = [];
    if (mat) facts.push(`материал — ${mat.toLowerCase()}`);
    if ((d.color || "").trim()) facts.push(`цвет — ${d.color.trim().toLowerCase()}`);
    if ((d.style || "").trim()) facts.push(`стиль — ${d.style.trim().toLowerCase()}`);
    if ((d.size || "").trim()) facts.push(`размер — ${d.size.trim()}`);
    if ((d.weight || "").trim()) facts.push(`вес — ${d.weight.trim()} кг`);
    if (facts.length) parts.push(`Ключевые параметры: ${facts.join(", ")}.`);
    const specs = (d.specs || []).filter((sp: any) => sp.key && sp.value && sp.value !== "—").slice(0, 6);
    if (specs.length) parts.push("Особенности:\n" + specs.map((sp: any) => `• ${sp.key}: ${sp.value}`).join("\n"));
    parts.push("Каждое изделие создаётся с любовью и вниманием к деталям. 🚚 Отправка по всей России.");
    return parts.join("\n\n");
  };
  const descFacts = draft.kind === "digital" ? [
    { ok: (draft.name || "").trim().length >= 3, label: "название" },
    { ok: !!draft.category, label: "категория" },
    { ok: !!draft.type, label: "тип цифрового товара" },
    { ok: !!(draft.licenseType || (draft.type && digitalFormatByType[draft.type as DigitalProductType]?.defaultLicense)), label: "лицензия" },
    { ok: mediaArtifacts.length > 0 || !!draft.previewUrl, label: "превью" },
  ] : [
    { ok: (draft.name || "").trim().length >= 3, label: "название" },
    { ok: !!draft.category, label: "категория" },
    { ok: !!(draft.materials && draft.materials[0]), label: "материал" },
    { ok: (draft.specs || []).filter((s2: any) => s2.value && s2.value !== "—").length >= 2, label: "характеристики" },
  ];
  const descFactsLine = descFacts.map((f) => (f.ok ? `✅ ${f.label}` : `⚠️ ${f.label}`)).join(" · ");
  const suggestedTags = draft.kind === "digital"
    ? ["цифровой продукт", draft.type ? digitalFormatByType[draft.type as DigitalProductType]?.label.toLowerCase() : "цифровой файл", "цифровой файл", "лицензия", "загрузка", "онлайн-доступ"]
    : ["ручная работа", "декор", "интерьер", "подарок", "эко", "дизайн"];
  useEffect(() => {
    if (descTouched) return;
    const t = setTimeout(() => {
      const gen = buildDescription(draft);
      if (gen && gen !== draft.description) setDraft({ ...draft, description: gen });
    }, 800);
    return () => clearTimeout(t);
  }, [draft, descTouched]);
  const autoCorrectDescription = () => {
    const before = draft.description || "";
    let t = before;
    t = t.replace(/[ \t]+/g, " ");
    t = t.replace(/ +([.,;:!?)])/g, "$1");
    t = t.replace(/([.,;!?])\s*([а-яa-zё])/g, (_m, p1, p2) => p1 + " " + p2.toUpperCase());
    t = t.replace(/(^|\n)\s*([а-яa-zё])/g, (_m, a, c) => a + c.toUpperCase());
    t = t.trim();
    if (t && !/[.!?…]$/.test(t)) t += ".";
    setDescChecked(true);
    if (t !== before) setDraft({ ...draft, description: t });
  };
  const regenDescription = () => {
    const gen = buildDescription(draft);
    if (gen) { setDescTouched(false); setDescChecked(true); setDraft({ ...draft, description: gen }); }
  };

  return (
    <div className="min-h-screen bg-[#f5f1eb]">
<QualityScore draft={draft} importantLabels={importantLabelsForScore} />

      {/* Хедер страницы */}
      <div className="bg-white border-b border-line-soft">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate("/seller/dashboard")} className="w-9 h-9 rounded-lg bg-line-soft text-ink-mute hover:bg-line flex items-center justify-center cursor-pointer">
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="font-display font-bold text-[20px] text-ink">{isPublishedMode ? "Редактирование опубликованной позиции" : (id ? "Редактирование черновика" : "Создание позиции товара")}</h1>
              <p className="text-[12px] text-ink-soft">Заполните все блоки и опубликуйте товар</p>
            </div>
          </div>
          <div className="flex gap-2">
            
            {isPublishedMode ? (
              <button onClick={handlePublish} disabled={publishing} className="h-10 px-4 rounded-[10px] bg-accent text-ink font-bold hover:bg-accent-deep transition-colors disabled:opacity-50 cursor-pointer flex items-center">
                {publishing ? "Применение..." : <><Check size={16} className="mr-2" /> Применить изменения</>}
              </button>
            ) : (
              <button onClick={handlePublish} disabled={publishing || published} className="h-10 px-4 rounded-[10px] bg-dark text-cream font-bold hover:bg-accent-deep transition-colors disabled:opacity-50 cursor-pointer flex items-center">
                {published ? <><Check size={16} className="mr-2" /> Опубликовано!</> : publishing ? "Публикация..." : <><Send size={16} className="mr-2" /> Опубликовать товар</>}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* БЛОК 1: МЕДИА */}

{(
        <section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">1</span>
              <h2 className="font-display font-bold text-[18px] text-ink">{draft.kind === "digital" ? "📦 Медиа товара: файл, превью, галерея" : "📸 Фото и видео товара"}</h2>
            </div>
            <div className="flex gap-2">
            </div>
          </div>
          <p className="text-[13px] text-ink-soft mb-4">{draft.kind === "digital" ? "Загрузите до 10 файлов: исходный файл, изображение, видео или 3D-модель. Выберите превью и галерею для карточки." : "Загрузите до 10 файлов: фото, видео и 3D-модели. Первое фото станет обложкой. Видео повышает конверсию на 30%."}</p>
          
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mb-4">
            {mediaArtifacts.map((a, i) => (
              <div key={a.id} className="relative aspect-square rounded-xl overflow-hidden border border-line-soft group">
                {a.modality === "video" ? (
                  <video src={a.url} className="w-full h-full object-cover" muted />
                ) : a.modality === "model3d" ? (
                  <div className="w-full h-full bg-teal-50 flex flex-col items-center justify-center gap-1 text-ink-mute">
                    <span className="text-[22px]">🧊</span>
                    <span className="text-[9px] px-1 text-center truncate max-w-full" title={a.name}>{a.name}</span>
                  </div>
                ) : (
                  <img src={a.url} alt={a.name} className="w-full h-full object-cover" />
                )}
                {a.role === "cover" && <span className="absolute top-1 left-1 text-[10px] font-bold bg-dark text-cream px-1.5 py-0.5 rounded">Обложка</span>}
                {a.modality === "video" && <span className="absolute top-1 left-1 text-[10px] font-bold bg-purple-600 text-white px-1.5 py-0.5 rounded">Видео</span>}
                {a.modality === "model3d" && <span className="absolute top-1 left-1 text-[10px] font-bold bg-teal-600 text-white px-1.5 py-0.5 rounded">3D</span>}
                <button onClick={() => removeMedia(i)} className="absolute top-1 right-1 w-6 h-6 rounded-full bg-error text-white flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer">×</button>
              </div>
            ))}
            {mediaArtifacts.length < 10 && (
              <label className="aspect-square rounded-xl border-2 border-dashed border-line-soft flex flex-col items-center justify-center gap-1 text-ink-mute hover:border-accent cursor-pointer transition-colors">
                <input type="file" accept="image/*,video/*,.glb,.gltf,.stl,.3mf,.obj,.blend,.fbx" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} ref={fileRef} />
                <Upload size={20} />
                <span className="text-[10px] text-center">Загрузить</span>
              </label>
            )}
          </div>
          {first3d && (
            <div className="mb-4 rounded-xl border border-line-soft overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 bg-surface border-b border-line-soft">
                <p className="text-[11px] font-bold uppercase tracking-wide text-ink-mute">Живое 3D-превью</p>
                <span className="text-[11px] text-ink-mute truncate max-w-[200px]" title={first3d.name}>{first3d.name}</span>
              </div>
              <div className="w-full h-[280px]">
                <DigitalViewer kind={viewerKind3d} url={first3d.url} filename={first3d.name} />
              </div>
            </div>
          )}
          <p className="text-[11px] text-ink-mute bg-cream p-3 rounded-lg">{draft.kind === "digital" ? "💡 Совет: добавьте наглядное превью, видео или 3D-модель, чтобы покупатель понимал содержимое цифрового товара." : "💡 Совет: используйте качественные фото с разных ракурсов при хорошем освещении — так товар выглядит дороже и получает больше заказов."}</p>
        </section>
)}

        {/* БЛОК 2: ОСНОВНАЯ ИНФОРМАЦИЯ */}
        {draft.kind === "digital" && !draft.type && (
<section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
  <div className="flex items-center gap-2 mb-4">
    <h2 className="font-display font-bold text-[18px] text-ink">✨ Тип цифрового товара</h2>
  </div>
  <p className="text-[13px] text-ink-soft mb-4">Выберите тип — сервис подскажет нужные поля. Загруженные медиа сохранятся и распределятся по ролям автоматически.</p>
  <DigitalTypeCards value={draft.type || ""} onChange={(t) => {
    const fmt = digitalFormatByType[t];
    const catSlug = Object.entries((digitalCatalog as any).categories || {}).find(([k, v]) => (v as any[]).includes(t))?.[0];
    setDraft({ ...draft, type: t, category: catSlug || draft.category, subcategory: "", containerType: fmt.containerType, deliveryConfig: { ...fmt.deliveryLimits }, previewMode: fmt.defaultPreviewMode, licenseType: fmt.defaultLicense, testDriveLimit: fmt.hasTestDrive ? draft.testDriveLimit ?? 2 : 0 });
  }} />
</section>
)}
<section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">2</span>
            <h2 className="font-display font-bold text-[18px] text-ink">📋 Основная информация</h2>
          </div>
          
          <div className="space-y-4">
            <Field label="Тип товара">
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setDraft({ ...draft, kind: "physical", category: "", subcategory: "" })} disabled={!!id}
                  className={`h-11 rounded-xl border-2 font-bold text-[13px] transition-colors cursor-pointer ${draft.kind === "digital" ? "border-line-soft text-ink-mute hover:border-line" : "border-accent bg-accent/10 text-ink"} ${id ? "opacity-60 cursor-not-allowed" : ""}`}>📦 Физический</button>
                <button type="button" onClick={() => {
                    setDraft({ ...draft, kind: "digital" });
                  }} disabled={!!id}
                  className={`h-11 rounded-xl border-2 font-bold text-[13px] transition-colors cursor-pointer ${draft.kind === "digital" ? "border-accent bg-accent/10 text-ink" : "border-line-soft text-ink-mute hover:border-line"} ${id ? "opacity-60 cursor-not-allowed" : ""}`}>✨ Цифровой</button>
              </div>
              {!!id && <p className="text-[11px] text-ink-mute mt-1">Тип существующего товара не меняется.</p>}
            </Field>
            <Field label="Название товара *" hint="Минимум 3 символа. Используйте ключевые слова">
              <input className="field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Например: Ваза керамическая «Утро» в стиле бохо, 25 см" maxLength={120} />
            </Field>

            <div className="grid sm:grid-cols-2 gap-3">
              {draft.kind !== "digital" && (<Field label="Категория *">
                <CategoryPicker 
                value={draft.category} 
                sub={draft.subcategory} 
                excludeDigital={true}
                onChange={(cat, sb) => {
                  const catObj = CATEGORIES.find(c => c.slug === cat);
                  if (catObj && catObj.group === 'digital') {
                    setDraft({ ...draft, category: cat, subcategory: sb, kind: 'digital' });
                    return;
                  }
                  setDraft({ ...draft, category: cat, subcategory: sb, kind: 'physical' });
                }} 
              />
              </Field>)}
              <Field label="Цена, ₽ *">
                <input className="field" inputMode="numeric" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value.replace(/\D/g, "") })} placeholder="4900" />
              </Field>
            </div>
            
            <div className="grid sm:grid-cols-2 gap-3">
              {draft.kind !== "digital" && (<Field label="Производитель / Бренд" hint="Автозаполнено из профиля | Можно изменить">
                <input className="field" value={draft.manufacturer} onChange={(e) => setDraft({ ...draft, manufacturer: e.target.value })} placeholder="Например: Мастерская «Утро», ИП Иванова" />
              </Field>)}
              {draft.kind !== "digital" && (<Field label="Артикул (SKU)">
                <div className="flex gap-2">
                  <input className="field flex-1" value={draft.sku} onChange={(e) => setDraft({ ...draft, sku: e.target.value })} placeholder="SP-123456" />
                  <button type="button" onClick={() => setDraft({ ...draft, sku: "SP-" + Math.floor(100000 + Math.random() * 900000) })} className="h-9 px-3 rounded-[8px] bg-line-soft text-ink-mute hover:bg-line cursor-pointer" title="Сгенерировать заново">🔄</button>
                </div>
              </Field>)}
            </div>

          </div>

</section>

        {/* БЛОК 3: ХАРАКТЕРИСТИКИ */}
        {draft.kind !== "digital" && (
        <section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">3</span>
              <h2 className="font-display font-bold text-[18px] text-ink">📊 Характеристики товара</h2>
            </div>
            <button type="button" onClick={autoFillCharacteristics} className="h-9 px-3 rounded-[8px] bg-accent text-ink text-[11px] font-bold hover:bg-accent-deep hover:text-cream transition-colors cursor-pointer flex items-center gap-1.5">✨ Автозаполнить ИИ</button>
          </div>
          <p className="text-[13px] text-ink-soft mb-4">Заполните характеристики для лучшей видимости в поиске.</p>



<SpecGroupsEditor key={draft.category} category={draft.category} sub={draft.subcategory} material={draft.materials[0] || ""} specs={draft.specs} onChange={(next) => setDraft({ ...draft, specs: next })} basic={{ material: draft.materials[0] || "", color: draft.color, style: draft.style, size: draft.size, weight: draft.weight, matLabel, show: { mat: showMat, style: showStyle, color: showColor, size: showSize, weight: showWeight }, onChange: (patch) => setDraft({ ...draft, ...(patch.material !== undefined ? { materials: [patch.material] } : {}), ...(patch.color !== undefined ? { color: patch.color } : {}), ...(patch.style !== undefined ? { style: patch.style } : {}), ...(patch.size !== undefined ? { size: patch.size } : {}), ...(patch.weight !== undefined ? { weight: patch.weight } : {}) }) }} />
        </section>
        )}

        {/* БЛОК 3.5: ЦИФРОВЫЕ ПОЛЯ (для digital) */}
{draft.kind === "digital" && draft.type && (
        <section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">3</span>
              <h2 className="font-display font-bold text-[18px] text-ink">⚙️ Параметры цифрового товара</h2>
            </div>
          </div>
          <p className="text-[13px] text-ink-soft mb-4">Настройте параметры выдачи, лицензию и технические характеристики.</p>
          <DigitalFieldsEditor
            category={draft.category}
            subcategory={draft.subcategory}
            draft={draft}
            setDraft={setDraft}
          />
        </section>
)}

        {/* БЛОК 4: ЛОГИСТИКА */}
{draft.kind === "digital" ? (
<section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
  <div className="flex items-center gap-2 mb-4">
    <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">4</span>
    <h2 className="font-display font-bold text-[18px] text-ink">🔐 Доступ и выдача</h2>
  </div>
  <p className="text-[13px] text-ink-soft mb-4">Настройте параметры доступа к цифровому товару после оплаты.</p>
  <div className="space-y-4">
    <label className="flex items-center gap-3 p-3 rounded-lg border border-line-soft hover:bg-surface-soft cursor-pointer">
      <input type="checkbox" checked={draft.instant} onChange={(e) => setDraft({...draft, instant: e.target.checked})} className="w-4 h-4 accent-dark" />
      <div>
        <span className="text-[13px] font-bold text-ink">⚡ Мгновенная выдача</span>
        <p className="text-[11px] text-ink-soft">Файл отправляется покупателю сразу после оплаты через presigned-ссылку (15 минут)</p>
      </div>
    </label>
    <Field label="Лимит скачиваний (0 = безлимит)">
      <input className="field" type="number" min="0" value={draft.downloadLimit || 0} onChange={(e) => setDraft({...draft, downloadLimit: Number(e.target.value)})} placeholder="0" />
    </Field>
    <div className="rounded-xl bg-accent/5 border border-accent/20 p-3">
      <p className="text-[12px] text-ink-soft"><strong>🔒 Безопасность:</strong> Файл хранится в приватной зоне сервера. Покупатель получает временную ссылку с HMAC-подписью, действительную 15 минут. Повторная выдача — через личный кабинет.</p>
    </div>
  </div>
</section>
) : (
        <section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">4</span>
            <h2 className="font-display font-bold text-[18px] text-ink">🚚 Логистика и условия продажи</h2>
          </div>
          
          <div className="grid sm:grid-cols-2 gap-4 mb-4">
            <Field label="Город отправления">
              <input className="field" value={draft.sellerCity} onChange={(e) => setDraft({...draft, sellerCity: e.target.value})} placeholder="Москва" />
            </Field>
            <Field label="Срок обработки заказа (дней)">
              <input className="field" type="number" min="0" max="30" value={draft.processingDays || "1"} onChange={(e) => setDraft({...draft, processingDays: e.target.value})} />
            </Field>
          </div>

          <p className="text-[12px] font-bold text-ink-mute mb-2">СПОСОБЫ ДОСТАВКИ</p>
          <div className="space-y-2 mb-4">
            <label className="flex items-center gap-3 p-3 rounded-lg border border-line-soft hover:bg-surface-soft cursor-pointer">
              <input type="checkbox" checked={draft.deliveryPickup} onChange={(e) => setDraft({...draft, deliveryPickup: e.target.checked})} className="w-4 h-4 accent-dark" />
              <div>
                <span className="text-[13px] font-bold text-ink">Самовывоз</span>
                <p className="text-[11px] text-ink-soft">Покупатель забирает товар лично по адресу</p>
              </div>
            </label>
            <label className="flex items-center gap-3 p-3 rounded-lg border border-line-soft hover:bg-surface-soft cursor-pointer">
              <input type="checkbox" checked={draft.deliveryCourier} onChange={(e) => setDraft({...draft, deliveryCourier: e.target.checked})} className="w-4 h-4 accent-dark" />
              <div>
                <span className="text-[13px] font-bold text-ink">Курьер по городу</span>
                <p className="text-[11px] text-ink-soft">Доставка силами продавца или Яндекс.Доставки</p>
              </div>
            </label>
            <label className="flex items-center gap-3 p-3 rounded-lg border border-line-soft hover:bg-surface-soft cursor-pointer">
              <input type="checkbox" checked={draft.deliveryRussia} onChange={(e) => setDraft({...draft, deliveryRussia: e.target.checked})} className="w-4 h-4 accent-dark" />
              <div>
                <span className="text-[13px] font-bold text-ink">Доставка по РФ (СДЭК / Почта)</span>
                <p className="text-[11px] text-ink-soft">Отправка транспортными компаниями в любой регион</p>
              </div>
            </label>
            <label className="flex items-center gap-3 p-3 rounded-lg border border-line-soft hover:bg-surface-soft cursor-pointer">
              <input type="checkbox" checked={draft.instant} onChange={(e) => setDraft({...draft, instant: e.target.checked})} className="w-4 h-4 accent-dark" />
              <div>
                <span className="text-[13px] font-bold text-ink">⚡ Мгновенная цифровая доставка</span>
                <p className="text-[11px] text-ink-soft">Для цифровых товаров: файл приходит сразу после оплаты</p>
              </div>
            </label>
          </div>

          {/* ЭТАП 2 (п.1): география деятельности — жёсткий серверный фильтр ленты по этим спискам */}
          {!draft.deliveryRussia && (
            <div className="mb-4">
              <Field label="Города доставки (через запятую)">
                <input className="field" value={draft.deliveryCitiesText} onChange={(e) => setDraft({...draft, deliveryCitiesText: e.target.value})} placeholder="Курск, Белгород, Воронеж" />
              </Field>
              <p className="text-[11px] text-ink-soft mt-1">Товар будет виден в лентах и поиске только покупателям из этих городов (фильтр на уровне сервера). Если список пуст — доставка только в город отправления.</p>
            </div>
          )}
          <div>
            <Field label="Города монтажа / установки (для крупногабарита, через запятую)">
              <input className="field" value={draft.installCitiesText} onChange={(e) => setDraft({...draft, installCitiesText: e.target.value})} placeholder="Курск, Липецк" />
            </Field>
            <p className="text-[11px] text-ink-soft mt-1">В карточке товара покупателю из этих городов будет показано подтверждение возможности монтажа и ориентировочные сроки установки.</p>
          </div>
        </section>
)}

        {/* БЛОК 5: ПРЕДПРОСМОТР */}
        {/* БЛОК 5: ОПИСАНИЕ (AI-КОМПОЗИТОР) */}
        <section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">5</span>
              <h2 className="font-display font-bold text-[18px] text-ink">📝 Описание товара</h2>
            </div>
            <div className="flex items-center gap-2">
              {descChecked && <span className="h-8 px-3 rounded-full bg-success/10 text-success text-[11px] font-bold flex items-center gap-1.5">✓ Проверено ИИ</span>}
              <button type="button" onClick={regenDescription} className="h-9 px-3 rounded-[8px] bg-accent text-ink text-[11px] font-bold hover:bg-accent-deep hover:text-cream transition-colors cursor-pointer flex items-center gap-1.5" title="Пересобрать описание из данных карточки">🔄 Пересобрать</button>
            </div>
          </div>
          <p className="text-[13px] text-ink-soft mb-3">{draft.kind === "digital" ? "Описание формируется из типа, лицензии и цифровых параметров товара. Отредактируйте его вручную, чтобы уточнить содержимое." : "Описание собирается автоматически из фактов карточки — без абстракций. Отредактируйте вручную, и автогенерация уступит место вашему тексту."}</p>
          <textarea className="field min-h-[220px] leading-relaxed" value={draft.description} onChange={(e) => { setDescTouched(true); setDraft({ ...draft, description: e.target.value }); }} onBlur={() => autoCorrectDescription()} placeholder="Описание появится само, когда вы укажете название и категорию…" />
          <div className="flex items-center justify-between gap-2 flex-wrap mt-2 mb-5">
            <p className="text-[10.5px] text-ink-mute">AI использует: {descFactsLine}</p>
            <p className="text-[10.5px] text-ink-mute">{draft.description.length} символов · {descTouched ? "✍️ ручной режим" : "🤖 авто-режим"}</p>
          </div>

                  {/* ТЕГИ */}
          <div className="mb-4">
            <Field label="Теги (ключевые слова для поиска)" hint="Максимум 10 тегов. Нажмите Enter или введите через запятую">
              <div className="flex flex-wrap gap-2 mb-2">
                {draft.tags.map((tag, i) => (
                  <span key={i} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-accent/10 text-accent-deep text-[12px] font-medium border border-accent/20">
                    {tag}
                    <button type="button" onClick={() => setDraft({ ...draft, tags: draft.tags.filter((_, idx) => idx !== i) })} className="hover:text-error cursor-pointer">×</button>
                  </span>
                ))}
                {draft.tags.length < 10 && (
                  <input 
                    className="field flex-1 min-w-[120px] text-[13px] py-1" 
                    placeholder={draft.tags.length === 0 ? "Введите тег и нажмите Enter..." : "Ещё тег..."}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        const val = (e.target as HTMLInputElement).value.trim().replace(',', '');
                        if (val && !draft.tags.includes(val)) {
                          setDraft({ ...draft, tags: [...draft.tags, val] });
                          (e.target as HTMLInputElement).value = "";
                        }
                      }
                    }}
                    onBlur={(e) => {
                      const val = e.target.value.trim().replace(',', '');
                      if (val && !draft.tags.includes(val) && draft.tags.length < 10) {
                        setDraft({ ...draft, tags: [...draft.tags, val] });
                        e.target.value = "";
                      }
                    }}
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <span className="text-[11px] text-ink-mute mr-1">🏷️ Популярные:</span>
                {suggestedTags.filter((tag, index, tags) => tags.indexOf(tag) === index).map(t => (
                  <button key={t} type="button" onClick={() => {
                    if (!draft.tags.includes(t) && draft.tags.length < 10) {
                      setDraft({ ...draft, tags: [...draft.tags, t] });
                    }
                  }} className="text-[11px] px-2 py-0.5 rounded-full bg-line-soft text-ink-soft hover:bg-accent/10 hover:text-accent-deep transition-colors cursor-pointer">
                    + {t}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </section>

        <section className="bg-white rounded-2xl shadow-card p-6 border border-line-soft">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-accent/10 text-accent flex items-center justify-center font-bold text-[14px]">6</span>
              <h2 className="font-display font-bold text-[18px] text-ink">👁 Предпросмотр карточки</h2>
            </div>
            <button 
              type="button" 
              onClick={() => setShowPreview(!showPreview)} 
              className="h-8 px-3 rounded-[8px] bg-line-soft text-ink-mute text-[12px] font-bold hover:bg-line cursor-pointer flex items-center gap-1.5"
            >
              {showPreview ? "🙈 Скрыть" : "👁 Показать"}
            </button>
          </div>
          
          <div className="mb-4 p-4 rounded-xl bg-gradient-to-r from-accent/5 to-transparent border border-accent/20">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="font-bold text-[14px] text-ink">✨ AI-Студия профессиональной карточки</p>
                <p className="text-[12px] text-ink-soft">Сгенерирует 10 инфо-слайдов и видео до 15 секунд на основе ваших данных</p>
              </div>
              <button
                type="button"
                disabled={qualityPercent < 80}
                onClick={() => {
                  if (draft.kind === "digital") {
                    const currentId = ensureDigitalAICardProduct();
                    if (!currentId) return;
                    if (!triggerDigitalAIGeneration(currentId)) {
                      alert("Не удалось запустить AI-студию для цифрового товара.");
                      return;
                    }
                  } else {
                    const currentId = id || draftId || "p" + Date.now().toString(36);
                    if (!acc.products.find((p) => p.id === currentId)) {
                      acc.addProduct({
                        id: currentId,
                        kind: "physical",
                        name: draft.name,
                        category: draft.category,
                        price: Number(draft.price),
                        createdAt: new Date().toISOString(),
                        isDraft: true,
                        draftSavedAt: new Date().toISOString(),
                        media: draft.media,
                        description: draft.description,
                        materials: draft.materials,
                        style: draft.style,
                        color: draft.color,
                        size: draft.size,
                        weight: draft.weight ? Number(draft.weight) : undefined,
                        manufacturer: draft.manufacturer,
                        sku: draft.sku,
                        tags: draft.tags,
                        specs: draft.specs,
                      });
                    }
                    acc.triggerAIGeneration(currentId);
                  }
                  alert("🚀 AI-студия начала работу в фоновом режиме!\n\nВы можете закрыть эту вкладку. Когда будет готово, в списке товаров появится зеленая точка.");
                }}
                className={`h-10 px-4 rounded-[10px] font-bold text-[13px] transition-all cursor-pointer flex items-center gap-2 ${qualityPercent >= 80 ? "bg-dark text-cream hover:bg-accent-deep shadow-lg hover:shadow-xl hover:-translate-y-0.5" : "bg-line-soft text-ink-mute cursor-not-allowed"}`}
              >
                {qualityPercent >= 80 ? "✨ Сгенерировать карточку" : `Заполните ещё ${80 - qualityPercent}%`}
              </button>
            </div>
          </div>

          {(() => {
            const currentProduct = draft.kind === "digital"
              ? digitalProducts.find((product) => product.id === currentAICardProductId)
              : acc.products.find((product) => product.id === currentAICardProductId);
            const aiStatus = currentProduct?.ai_status;
            const aiAssets = currentProduct?.ai_assets;

            if (aiStatus === "processing") {
              return (
                <div key={forceRender} className="mb-6 p-8 rounded-2xl bg-gradient-to-br from-amber-50 to-accent/5 border-2 border-amber-200 flex flex-col items-center justify-center text-center">
                  <div className="w-12 h-12 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                  <h3 className="font-bold text-[18px] text-amber-800">⏳ AI-студия работает...</h3>
                  <p className="text-[14px] text-amber-700 mt-2">Генерируем 10 профессиональных слайдов и видео. Это займет несколько секунд.</p>
                </div>
              );
            }

            if (aiStatus === "ready" && aiAssets) {
              return (
                <div key={forceRender} className="mb-6 p-6 rounded-2xl bg-gradient-to-br from-emerald-50 to-accent/5 border-2 border-emerald-200">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="font-bold text-[18px] text-emerald-800">✨ AI-карточка готова!</h3>
                      <p className="text-[13px] text-emerald-700">Сгенерировано 10 профессиональных слайдов + видео {videoDuration ? `(${Math.round(videoDuration)} сек)` : "(до 15 сек)"}</p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-emerald-500 text-cream text-[12px] font-bold">Готово</span>
                  </div>
                  
                  <div className="mb-4">
                    <p className="text-[13px] font-bold text-ink mb-2">🎬 Видеообложка {videoDuration ? `(${Math.round(videoDuration)} сек)` : "(до 15 сек)"}</p>
                    <div className="relative rounded-xl overflow-hidden border-2 border-line-soft">
                      <video src={aiAssets.video_15s} className="w-full" controls autoPlay loop muted onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration)} />
                    </div>
                    <div className="flex justify-end gap-1.5 mt-2 pr-1">
                      <button type="button" onClick={(e) => {
                        e.stopPropagation();
                        const currentId = currentAICardProductId;
                        if (currentId) {
                          applyAICardAssets(currentId, aiAssets, true);
                          setTimeout(() => setForceRender((prev: number) => prev + 1), 100);
                        }
                      }} className="h-8 px-3 rounded-[10px] bg-surface border border-line-soft text-ink-mute shadow-sm font-bold flex items-center justify-center gap-1.5 hover:text-cream hover:bg-amber-500 hover:border-amber-500 hover:scale-105 transition-all cursor-pointer" title="Сделать видео обложкой товара">
                        <Star size={14} /> Поставить главным
                      </button>
                      <button type="button" onClick={(e) => {
                        e.stopPropagation();
                        const currentId = currentAICardProductId;
                        if (currentId) {
                          const pool = ["https://www.w3schools.com/html/mov_bbb.mp4", "https://www.w3schools.com/html/movie.mp4", "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"];
                          const next = pool.find((u) => u !== aiAssets.video_15s) || pool[0];
                          const nextAssets = { ...aiAssets, video_15s: next };
                          updateAICardProduct(currentId, { ai_assets: nextAssets, videoPreviewUrl: next });
                          if (draft.kind === "digital") {
                            applyAICardAssets(currentId, nextAssets);
                          } else {
                            const newMedia = (draft.media || []).map((m) => m.type === "video" ? { ...m, url: next } : m);
                            setDraft((previous) => ({ ...previous, media: newMedia }));
                            acc.updateProduct(currentId, { media: newMedia, ai_assets: nextAssets });
                          }
                          setTimeout(() => setForceRender((prev: number) => prev + 1), 100);
                        }
                      }} className="h-8 px-3 rounded-[10px] bg-surface border border-line-soft text-ink-mute shadow-sm font-bold flex items-center justify-center gap-1.5 hover:text-cream hover:bg-accent-deep hover:border-accent-deep hover:scale-105 transition-all cursor-pointer" title="Заменить видео на новое">
                        <RefreshCw size={14} /> Перегенерировать
                      </button>
                    </div>
                  </div>

                  <div>
                    <p className="text-[13px] font-bold text-ink mb-3">📸 Сгенерированные слайды ({aiAssets.info_slides?.length || 0})</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                      {aiAssets.info_slides?.map((slide: string, idx: number) => (
                        <div key={slide} className="flex flex-col">
                          <div className="relative aspect-square rounded-2xl overflow-hidden border-2 border-line-soft/50 cursor-pointer hover:border-accent/60 transition-all duration-300 hover:shadow-xl">
                            <img src={slide} alt="" className="w-full h-full object-cover" />
                            <div className="absolute top-2 left-2"><span className="px-2 py-1 rounded-md bg-black/60 text-cream text-[11px] font-bold">{idx + 1}</span></div>
                          </div>
                          <div className="flex justify-end gap-1.5 mt-2 pr-1">
                            <button type="button" onClick={async (e) => {
                              e.stopPropagation();
                              if (slide.startsWith('data:')) {
                                const response = await fetch(slide);
                                const blob = await response.blob();
                                const url = window.URL.createObjectURL(blob);
                                const a = document.createElement("a");
                                a.href = url; a.download = `slide-${idx + 1}.jpg`;
                                document.body.appendChild(a); a.click(); document.body.removeChild(a);
                                window.URL.revokeObjectURL(url);
                              } else {
                                const a = document.createElement("a");
                                a.href = slide; a.download = `slide-${idx + 1}.jpg`;
                                document.body.appendChild(a); a.click(); document.body.removeChild(a);
                              }
                            }} className="w-8 h-8 rounded-[10px] bg-surface border border-line-soft text-ink-mute shadow-sm flex items-center justify-center hover:text-cream hover:bg-dark hover:border-dark hover:scale-105 transition-all cursor-pointer" title="Скачать слайд">
                              <Download size={14} />
                            </button>
                            <button type="button" onClick={(e) => {
                              e.stopPropagation();
                              const slides = [...(aiAssets.info_slides || [])];
                              const [removed] = slides.splice(idx, 1);
                              slides.unshift(removed);
                              const currentId = currentAICardProductId;
                              if (currentId) {
                                const nextAssets = { ...aiAssets, info_slides: slides };
                                updateAICardProduct(currentId, { ai_assets: nextAssets });
                                applyAICardAssets(currentId, nextAssets);
                                setTimeout(() => {
                                  setForceRender((prev: number) => prev + 1);
                                }, 100);
                              }
                            }} className="w-8 h-8 rounded-[10px] bg-surface border border-line-soft text-ink-mute shadow-sm flex items-center justify-center hover:text-cream hover:bg-amber-500 hover:border-amber-500 hover:scale-105 transition-all cursor-pointer" title="Сделать главным фото">
                              <Star size={14} />
                            </button>
                            <button type="button" onClick={(e) => {
                              e.stopPropagation();
                              const newSlides = [...(aiAssets.info_slides || [])];
                              const hex = Math.floor(Math.random()*16777215).toString(16).padStart(6, '0');
                              newSlides[idx] = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='800'%3E%3Crect fill='%23${hex}' width='800' height='800'/%3E%3Ctext fill='white' font-size='48' x='50%25' y='50%25' text-anchor='middle' dominant-baseline='middle'%3E${idx + 1}%3C/text%3E%3C/svg%3E`;
                              const currentId = currentAICardProductId;
                              const nextAssets = { ...aiAssets, info_slides: newSlides };
                              if (currentId) {
                                updateAICardProduct(currentId, { ai_assets: nextAssets });
                                if (draft.kind === "digital") applyAICardAssets(currentId, nextAssets);
                              }
                              setForceRender((prev: number) => prev + 1);
                            }} className="w-8 h-8 rounded-[10px] bg-surface border border-line-soft text-ink-mute shadow-sm flex items-center justify-center hover:text-cream hover:bg-accent-deep hover:border-accent-deep hover:scale-105 transition-all cursor-pointer" title="Перегенерировать">
                              <RefreshCw size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex gap-3 mt-6">
                    <button type="button" onClick={() => {
                      if (aiAssets?.info_slides) {
                        aiAssets.info_slides.forEach((slide: string, i: number) => {
                          fetch(slide).then(res => res.blob()).then(blob => {
                            const url = window.URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url; a.download = `slide-${i + 1}.jpg`;
                            document.body.appendChild(a); a.click(); document.body.removeChild(a);
                          });
                        });
                        alert(`✅ Загрузка ${aiAssets.info_slides.length} слайдов началась!`);
                      }
                    }} className="h-10 px-4 rounded-[10px] bg-line-soft text-ink font-bold hover:bg-line transition-colors cursor-pointer">📥 Скачать все</button>
                    <button type="button" onClick={() => {
                      const cid = draft.kind === "digital" ? ensureDigitalAICardProduct() : id || draftId;
                      if (cid) {
                        const started = draft.kind === "digital"
                          ? triggerDigitalAIGeneration(cid)
                          : (acc.triggerAIGeneration(cid), true);
                        if (!started) {
                          alert("Не удалось перезапустить AI-студию для этого товара.");
                          return;
                        }
                        setTimeout(() => setForceRender((p: number) => p + 1), 5500); 
                      }
                    }} className="h-10 px-4 rounded-[10px] bg-accent text-ink font-bold hover:bg-accent-deep transition-colors cursor-pointer">🔄 Перегенерировать всё</button>
                    <button type="button" onClick={() => {
                      if (aiAssets && currentAICardProductId) {
                        applyAICardAssets(currentAICardProductId, aiAssets);
                        alert(`✅ Применено ${aiAssets.info_slides.length + 1} ассетов к карточке!`);
                      }
                    }} className="flex-1 h-10 px-4 rounded-[10px] bg-dark text-cream font-bold hover:bg-accent-deep transition-colors cursor-pointer">✅ Применить к карточке</button>
                  </div>
                </div>
              );
            }
            return null;
          })()}

          {showPreview && (
            <ProductViewCore
              name={draft.name}
              price={draft.price ? +draft.price : 0}
              media={draft.kind === "digital" ? mediaForPreview : draft.media}
              description={draft.description}
              categoryName={draft.category}
              manufacturer={draft.manufacturer}
              sku={draft.sku}
              tags={draft.tags}
              specs={draft.specs}
              sellerCity={draft.sellerCity}
              sellerName={(sellerReg as any)?.fullName || (sellerReg as any)?.name || (sellerReg as any)?.city || "Продавец"}
              processingDays={draft.processingDays}
              /* ЭТАП 2 (п.3): серверный калькулятор логистики в карточке —
                 персональное предложение для города покупателя.
                 FIX аудита: id может приходить с префиксом витрины "sp-" —
                 серверный эндпоинт /api/products/:id/logistics ожидает чистый id,
                 иначе калькулятор молчал на редактировании опубликованных товаров. */
              productId={id ? (id.startsWith("sp-") ? id.slice(3) : id) : undefined}
              buyerCity={useAppStore.getState().viewerCity || sellerReg.city || undefined}
              hasInstall={!!(draft as any).serviceMode && (draft as any).serviceMode !== "delivery"}
              kind={draft.kind as "physical" | "digital" | undefined}
  digitalMeta={draft.kind === "digital" ? {
    type: draft.type,
    previewUrl: draft.previewUrl || digitalPreviewFields.previewUrl,
    preview3dUrl: draft.preview3dUrl || digitalPreviewFields.preview3dUrl,
    preview3dName: draft.preview3dName || digitalPreviewFields.preview3dName,
    videoPreviewUrl: draft.videoPreviewUrl || digitalPreviewFields.videoPreviewUrl,
    gallery: draft.gallery?.length ? draft.gallery : digitalPreviewFields.gallery,
    testDriveLimit: draft.testDriveLimit,
    licenseType: draft.licenseType,
    version: draft.version,
  } : undefined}
/>
          )}
        </section>

        {/* Кнопки публикации */}
        <div className="flex gap-3 pb-8">
          <button onClick={() => navigate("/seller/dashboard")} className="h-10 px-4 rounded-[10px] bg-line-soft text-ink font-bold hover:bg-line transition-colors cursor-pointer">← Отмена</button>
          <button onClick={handlePublish} disabled={publishing || published} className="flex-1 h-10 px-4 rounded-[10px] bg-dark text-cream font-bold hover:bg-accent-deep transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center">
            {published ? <><Check size={16} className="mr-2" /> Опубликовано! Переход в кабинет...</> : publishing ? "Публикация..." : <><Send size={16} className="mr-2" /> Опубликовать товар</>}
          </button>
        </div>
      </div>

      
    </div>
  );
}
