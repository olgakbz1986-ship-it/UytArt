interface Props {
  items: { title: string; description?: string; price?: number }[];
  compact?: boolean;
}

export function ComboViewer({ items, compact = false }: Props) {
  if (!items || items.length === 0) return <div className="text-ink-mute text-sm">Состав пуст</div>;

  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="bg-surface rounded-xl border border-line-soft p-3">
          <div className="font-bold text-ink text-sm">{item.title}</div>
          {item.description && <div className="text-xs text-ink-mute mt-1">{item.description}</div>}
          {item.price !== undefined && <div className="text-xs text-accent mt-1">{item.price} ₽</div>}
        </div>
      ))}
    </div>
  );
}
