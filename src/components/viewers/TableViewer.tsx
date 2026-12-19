interface Props {
  rows: { label: string; value: string }[];
  compact?: boolean;
}

export function TableViewer({ rows, compact = false }: Props) {
  if (!rows || rows.length === 0) return <div className="text-ink-mute text-sm">Нет данных</div>;

  return (
    <div className="bg-surface rounded-xl border border-line-soft overflow-hidden">
      <table className="w-full text-sm">
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={i % 2 === 0 ? "bg-cream/30" : ""}>
              <td className="px-3 py-2 font-semibold text-ink-mute border-r border-line-soft w-1/3">{row.label}</td>
              <td className="px-3 py-2 text-ink">{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
