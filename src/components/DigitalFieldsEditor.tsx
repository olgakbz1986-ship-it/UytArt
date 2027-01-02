import { Field } from "./ui";
import { digitalFormatByCategory, digitalFormatByType, type DigitalProductType, type LicenseType } from "../types/digital";
import { CATEGORIES } from "../data/seed";

interface Props {
  category: string;
  subcategory: string;
  draft: any;
  setDraft: (patch: any) => void;
}

export function DigitalFieldsEditor({ category, subcategory, draft, setDraft }: Props) {
  // Получаем дескриптор формата по категории
  const catObj = CATEGORIES.find(c => c.slug === category);
  const categoryFormat = catObj ? digitalFormatByCategory[catObj.slug] : null;
  const subcategoryType = subcategory.toLowerCase().includes("скилл") ? "skill" : undefined;
  const selectedType = categoryFormat?.types.find((type) => type === draft.type)
    || categoryFormat?.types.find((type) => type === subcategoryType)
    || categoryFormat?.types[0];
  const format = selectedType ? digitalFormatByType[selectedType] : null;
  const allowedLicenses = (format?.licenseTypes || []) as LicenseType[];
  const licenseLabels: Record<LicenseType, string> = {
    personal: "Личное использование",
    commercial: "Коммерческое использование",
    extended: "Расширенная (перепродажа)",
    editorial: "Редакционная",
  };

  if (!format) {
    return (
      <div className="text-[13px] text-ink-mute p-4">
        Выберите категорию цифрового товара, чтобы увидеть специфичные поля.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Информация о формате */}
      <div className="rounded-xl bg-accent/5 border border-accent/20 p-4">
        <p className="text-[13px] font-bold text-ink mb-1">📦 {format.label}</p>
        <p className="text-[12px] text-ink-soft">
          Допустимые форматы: {format.allowedExtensions.join(", ")}
          {format.hasTestDrive && " · Тест-драйв доступен"}
          {format.hasVersion && " · Версионирование"}
        </p>
      </div>

      {categoryFormat && categoryFormat.types.length > 1 && (
        <Field label="Тип цифрового товара">
          <select
            className="field"
            value={selectedType}
            onChange={(e) => {
              const nextType = e.target.value as DigitalProductType;
              const nextFormat = digitalFormatByType[nextType];
              const licenseType = nextFormat.licenseTypes.includes(draft.licenseType)
                ? draft.licenseType
                : nextFormat.defaultLicense;
              setDraft({
                ...draft,
                type: nextType,
                containerType: nextFormat.containerType,
                deliveryConfig: { ...nextFormat.deliveryLimits },
                previewMode: nextFormat.defaultPreviewMode,
                licenseType,
                testDriveLimit: nextFormat.hasTestDrive ? draft.testDriveLimit ?? 2 : 0,
              });
            }}
          >
            {categoryFormat.types.map((type) => (
              <option key={type} value={type}>{digitalFormatByType[type].label}</option>
            ))}
          </select>
        </Field>
      )}

      {/* Поля в зависимости от типа */}
      {selectedType === "site" && (
        <>
          <Field label="Технологии (через запятую)">
            <input
              className="field"
              value={draft.techStack || ""}
              onChange={(e) => setDraft({ ...draft, techStack: e.target.value })}
              placeholder="React, Tailwind, Vite"
            />
          </Field>
          <Field label="Демо-ссылка">
            <input
              className="field"
              type="url"
              value={draft.demoUrl || ""}
              onChange={(e) => setDraft({ ...draft, demoUrl: e.target.value })}
              placeholder="https://demo.example.com"
            />
          </Field>
          <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={draft.includesSourceCode || false}
              onChange={(e) => setDraft({ ...draft, includesSourceCode: e.target.checked })}
              className="w-4 h-4"
            />
            Включить исходный код
          </label>
        </>
      )}

      {selectedType === "prompt" && (
        <>
          <Field label="Системный промт" required>
            <textarea
              className="field min-h-[120px] font-mono text-[12px]"
              value={draft.systemPrompt || ""}
              onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })}
              placeholder="Ты — опытный юрист..."
            />
          </Field>
          <Field label="Целевая модель ИИ">
            <select
              className="field"
              value={draft.targetAI || "gpt4"}
              onChange={(e) => setDraft({ ...draft, targetAI: e.target.value })}
            >
              <option value="gpt4">GPT-4</option>
              <option value="claude">Claude</option>
              <option value="midjourney">Midjourney</option>
              <option value="stable-diffusion">Stable Diffusion</option>
              <option value="other">Другая</option>
            </select>
          </Field>
        </>
      )}

      {selectedType === "agent" && (
        <>
          <Field label="Конфигурация агента (JSON)" required>
            <textarea
              className="field min-h-[140px] font-mono text-[12px]"
              value={draft.agentConfig || "{}"}
              onChange={(e) => setDraft({ ...draft, agentConfig: e.target.value })}
            />
          </Field>
          <Field label="Провайдер модели">
            <select
              className="field"
              value={draft.modelProvider || "openai"}
              onChange={(e) => setDraft({ ...draft, modelProvider: e.target.value })}
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="local">Локальная</option>
              <option value="other">Другой</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-[13px] text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={draft.requiresHosting || false}
              onChange={(e) => setDraft({ ...draft, requiresHosting: e.target.checked })}
              className="w-4 h-4"
            />
            Требуется облачный хостинг
          </label>
          <Field label="Лимит токенов в месяц">
            <input
              className="field"
              type="number"
              value={draft.monthlyTokenLimit || 1000000}
              onChange={(e) => setDraft({ ...draft, monthlyTokenLimit: Number(e.target.value) })}
            />
          </Field>
        </>
      )}

      {selectedType === "subscription" && (
        <>
          <Field label="Цикл оплаты">
            <select
              className="field"
              value={draft.billingCycle || "monthly"}
              onChange={(e) => setDraft({ ...draft, billingCycle: e.target.value })}
            >
              <option value="monthly">Ежемесячно</option>
              <option value="yearly">Ежегодно</option>
            </select>
          </Field>
          <Field label="Включённые продукты (ID через запятую)">
            <input
              className="field"
              value={draft.includedProducts || ""}
              onChange={(e) => setDraft({ ...draft, includedProducts: e.target.value })}
              placeholder="prod-1, prod-2"
            />
          </Field>
        </>
      )}

      {/* Общие поля для всех цифровых товаров */}
      <Field label="Лицензия">
        <select
          className="field"
          value={allowedLicenses.includes(draft.licenseType) ? draft.licenseType : format.defaultLicense}
          onChange={(e) => setDraft({ ...draft, licenseType: e.target.value })}
        >
          {allowedLicenses.map((license) => (
            <option key={license} value={license}>{licenseLabels[license]}</option>
          ))}
        </select>
      </Field>

      {format.hasVersion && (
        <Field label="Версия">
          <input
            className="field"
            value={draft.version || "1.0"}
            onChange={(e) => setDraft({ ...draft, version: e.target.value })}
            placeholder="1.0"
            pattern="\d+\.\d+"
          />
        </Field>
      )}

      {format.hasTestDrive && (
        <Field label="Лимит бесплатных тест-драйвов">
          <input
            className="field"
            type="number"
            min="0"
            max="10"
            value={draft.testDriveLimit ?? 2}
            onChange={(e) => setDraft({ ...draft, testDriveLimit: Number(e.target.value) })}
          />
        </Field>
      )}
    </div>
  );
}
