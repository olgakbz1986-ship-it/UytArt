import { useMemo, useRef, useState, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { CATEGORIES } from "../data/seed";

const fuzzyMatch = (text: string, query: string): boolean => {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (t.includes(q)) return true;
  let j = 0;
  for (let i = 0; i < t.length && j < q.length; i++) if (t[i] === q[j]) j++;
  return j === q.length;
};

const GROUP_LABELS: Record<string, string> = {
  decor_home: "🏠 Декор и дом",
  clothing_shoes: "👗 Одежда и обувь",
  accessories: "👜 Аксессуары",
  beauty: "💄 Красота и уход",
  construction: "🏗 Строительство",
  digital: "💾 Цифровые товары",
  finishing: "🖌 Отделка",
  foodcourt: "🍽 Продукты",
  furniture_textile: "🛋 Мебель и текстиль",
  hardware: "🔧 Инструменты",
  hobby: "🎨 Хобби и творчество",
  home_garden: "🌿 Дом и сад",
  plumbing_comms: "🚿 Сантехника",
  services: "🤝 Услуги",
  tech: "📱 Электроника",
  medicine: "🩺 Медицина",
};

const POPULAR_SLUGS = ["vases-cachepots", "figurines-sculptures", "paintings-posters-panels", "womens-clothing", "home-aromas", "candles-holders", "photo-frames-albums", "decorative-figures-souvenirs"];

function computePosition(boxRef: HTMLDivElement | null): { top: number; left: number; width: number } {
  if (!boxRef) return { top: 0, left: 16, width: 500 };
  const rect = boxRef.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  /* Ровняем dropdown по карточке формы (section) — края совпадают с контентом */
  const card = (boxRef.closest("section") as HTMLElement | null) || boxRef;
  const cardRect = card.getBoundingClientRect();
  let left = cardRect.left;
  let width = cardRect.width;
  /* Не даём вылезать за экран */
  if (left < 16) { width -= 16 - left; left = 16; }
  if (left + width > viewportWidth - 16) width = viewportWidth - 16 - left;
  return { top: rect.bottom + 8, left, width };
}

export function CategoryPicker({ value, sub, onChange, excludeDigital }: { value: string; sub: string; onChange: (category: string, sub: string) => void; excludeDigital?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const boxRef = useRef<HTMLDivElement>(null);
  const CATEGORIES_FILTERED = excludeDigital
    ? CATEGORIES.filter((c) => c.group !== "digital")
    : CATEGORIES;
  const current = CATEGORIES_FILTERED.find((c) => c.name === value) || null;

  /* Позиция вычисляется в layout-эффекте: он выполняется ДО отрисовки,
     поэтому портал появляется сразу на правильном месте, без мигания.
     Ref читается только внутри эффекта — требование правила react-hooks/refs. */
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => setPos(computePosition(boxRef.current));
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return CATEGORIES_FILTERED;
    const words = query.split(/\s+/).filter(Boolean);
    return CATEGORIES_FILTERED.filter((c) => {
      const hay = [c.name, GROUP_LABELS[c.group] || c.group, c.desc || "", ...c.subs.map((s) => s.name)];
      return words.every((w) => hay.some((h) => fuzzyMatch(h, w)));
    });
  }, [q]);

  const grouped = useMemo(() => {
    const order: string[] = [];
    const map: Record<string, typeof CATEGORIES> = {};
    filtered.forEach((c) => {
      if (!map[c.group]) { map[c.group] = []; order.push(c.group); }
      map[c.group].push(c);
    });
    return order.map((g) => [g, map[g]] as [string, typeof CATEGORIES]);
  }, [filtered]);

  const popular = useMemo(() => CATEGORIES_FILTERED.filter((c) => POPULAR_SLUGS.includes(c.slug)), [CATEGORIES_FILTERED]);
  const pick = (name: string) => { onChange(name, ""); setQ(""); setOpen(false); };


  return (
    <div className="relative" ref={boxRef}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="field relative z-50 w-full flex items-center justify-between gap-2 text-left cursor-pointer">
        <span className={current ? "text-ink font-bold" : "text-ink-mute"}>
          {current ? `${current.emoji} ${current.name}` : "Выберите категорию…"}
          {current && sub ? <span className="ml-1 text-[11px] text-accent-deep font-bold">› {sub}</span> : null}
        </span>
        <span className="text-ink-mute text-[12px]">{open ? "▴" : "▾"}</span>
      </button>

      {open && pos.width > 0 && createPortal(
        <>
          <div className="fixed inset-0 z-[90]" onClick={() => setOpen(false)} />
          <div className="fixed z-[100] rounded-[14px] border border-line bg-white shadow-card overflow-hidden"
            style={{ top: pos.top, left: pos.left, width: pos.width }}>
            <div className="p-2 border-b border-line-soft">
              <input autoFocus className="field" placeholder="🔍 Поиск: кашпо, платье, ваза…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="max-h-96 overflow-auto p-2 space-y-3">
              {!q && (
                <div>
                  <p className="text-[11px] font-bold text-ink-mute mb-1.5">🏆 Популярные</p>
                  <div className="flex flex-wrap gap-1.5">
                    {popular.map((c) => (
                      <button key={c.slug} type="button" onClick={() => pick(c.name)}
                        className="h-7 px-2.5 rounded-full bg-accent/10 text-accent-deep text-[11px] font-bold hover:bg-accent hover:text-ink cursor-pointer transition-colors">
                        {c.emoji} {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {grouped.map(([g, list]) => (
                <div key={g}>
                  <p className="text-[11px] font-bold text-ink-mute mb-1.5">{GROUP_LABELS[g] || g}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((c) => (
                      <button key={c.slug} type="button" onClick={() => pick(c.name)}
                        className={"h-7 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors border " + (c.name === value ? "bg-dark text-cream border-dark" : "bg-cream text-ink border-line-soft hover:border-accent hover:text-accent-deep")}>
                        {c.emoji} {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {grouped.length === 0 && <p className="text-[12px] text-ink-mute p-2">Ничего не найдено по запросу «{q}»</p>}
            </div>
            <button type="button" onClick={() => setOpen(false)}
              className="w-full h-10 border-t border-line-soft bg-cream text-[12.5px] font-bold text-accent-deep hover:bg-accent hover:text-cream transition-colors cursor-pointer">
              ✓ Готово · выбрано: {value.length}
            </button>
          </div>
        </>,
        document.body
      )}

      {current && current.subs.length > 0 && (
        <div className="relative z-50 flex flex-wrap gap-1.5 mt-2">
          <button type="button" onClick={() => onChange(current.name, "")}
            className={"h-7 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors border " + (!sub ? "bg-accent text-ink border-accent" : "bg-cream text-ink-mute border-line-soft hover:border-accent")}>
            Без подкатегории
          </button>
          {current.subs.map((s) => (
            <button key={s.slug} type="button" onClick={() => onChange(current.name, s.name)}
              className={"h-7 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors border " + (sub === s.name ? "bg-accent text-ink border-accent" : "bg-cream text-ink-mute border-line-soft hover:border-accent")}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function CategoryMultiPicker({ value, onChange }: { value: string[]; onChange: (next: string[])=> void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const current = CATEGORIES.filter((c) => value.includes(c.slug));
  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return CATEGORIES;
    const words = query.split(/\s+/).filter(Boolean);
    return CATEGORIES.filter((c) => {
      const hay = [c.name, GROUP_LABELS[c.group] || c.group, c.desc || "", ...c.subs.map((s) => s.name)];
      return words.every((w) => hay.some((h) => fuzzyMatch(h, w)));
    });
  }, [q]);
  const grouped = useMemo(() => {
    const order: string[] = [];
    const map: Record<string, typeof CATEGORIES> = {};
    filtered.forEach((c) => { if (!map[c.group]) { map[c.group] = []; order.push(c.group); } map[c.group].push(c); });
    return order.map((g) => [g, map[g]] as [string, typeof CATEGORIES]);
  }, [filtered]);
  const popular = useMemo(() => CATEGORIES.filter((c) => POPULAR_SLUGS.includes(c.slug)), []);
  const toggle = (slug: string) => onChange(value.includes(slug) ? value.filter((v) => v !== slug) : [...value, slug]);
  const chip = (c: (typeof CATEGORIES)[number]) => {
    const on = value.includes(c.slug);
    return (
      <button key={c.slug} type="button" onClick={() => toggle(c.slug)}
        className={"h-7 px-2.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors border " + (on ? "bg-dark text-cream border-dark" : "bg-cream text-ink border-line-soft hover:border-accent hover:text-accent-deep")}>
        {on ? "✓ " : ""}{c.emoji} {c.name}
      </button>
    );
  };
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="field relative z-50 w-full flex items-center justify-between gap-2 text-left cursor-pointer">
        <span className={current.length ? "text-ink font-bold" : "text-ink-mute"}>
          {current.length ? `Выбрано категорий: ${current.length}` : "Выберите категории (можно несколько)…"}
        </span>
        <span className="text-ink-mute text-[12px]">{open ? "▴" : "▾"}</span>
      </button>
      {current.length > 0 && (
        <div className="relative z-50 flex flex-wrap gap-1.5 mt-2">
          {current.map((c) => (
            <span key={c.slug} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-dark text-cream text-[11px] font-bold">
              {c.emoji} {c.name}
              <button type="button" onClick={() => toggle(c.slug)} className="ml-0.5 w-4 h-4 rounded-full bg-cream/20 hover:bg-error cursor-pointer text-[10px] leading-none">×</button>
            </span>
          ))}
        </div>
      )}
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[90]" onClick={() => setOpen(false)} />
          <div className="fixed z-[100] rounded-[14px] border border-line bg-white shadow-card overflow-hidden"
            style={{ top: (document.activeElement as HTMLElement)?.getBoundingClientRect().bottom + 8, left: (document.activeElement as HTMLElement)?.getBoundingClientRect().left, minWidth: "500px", maxWidth: "90vw" }}>
            <div className="p-2 border-b border-line-soft">
              <input autoFocus className="field" placeholder="🔍 Поиск: кухня, диван, ваза…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="max-h-96 overflow-auto p-2 space-y-3">
              {!q && (
                <div>
                  <p className="text-[11px] font-bold text-ink-mute mb-1.5">🏆 Популярные</p>
                  <div className="flex flex-wrap gap-1.5">{popular.map(chip)}</div>
                </div>
              )}
              {grouped.map(([g, list]) => (
                <div key={g}>
                  <p className="text-[11px] font-bold text-ink-mute mb-1.5">{GROUP_LABELS[g] || g}</p>
                  <div className="flex flex-wrap gap-1.5">{list.map(chip)}</div>
                </div>
              ))}
              {grouped.length === 0 && <p className="text-[12px] text-ink-mute p-2">Ничего не найдено по запросу «{q}»</p>}
            </div>
            <button type="button" onClick={() => setOpen(false)}
              className="w-full h-10 border-t border-line-soft bg-cream text-[12.5px] font-bold text-accent-deep hover:bg-accent hover:text-cream transition-colors cursor-pointer">
              ✓ Готово · выбрано: {value.length}
            </button>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}
