import { useState } from "react";

interface Props {
  productId?: string;  /* для режима витрины */
  exampleInputs?: string[];
  exampleOutputs?: string[];
  compact?: boolean;
}

interface Message {
  role: "user" | "assistant";
  content: string;
}

export function ChatSimulator({ productId, exampleInputs = [], exampleOutputs = [], compact = false }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSend = async () => {
    if (!input.trim()) return;
    if (!productId) {
      // Режим превью в мастере: локальная симуляция
      setMessages((m) => [...m, { role: "user", content: input }]);
      setInput("");
      setLoading(true);
      setTimeout(() => {
        setMessages((m) => [...m, { role: "assistant", content: "Симуляция: ответ будет доступен после публикации товара" }]);
        setLoading(false);
      }, 500);
      return;
    }
    // Режим витрины: вызов API
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/digital/${productId}/test-drive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ input }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ошибка симуляции");
      }
      setMessages((m) => [...m, { role: "user", content: input }, { role: "assistant", content: data.result || "Ответ получен" }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Неизвестная ошибка");
    } finally {
      setLoading(false);
    }
    setInput("");
  };

  return (
    <div className="bg-surface rounded-xl border border-line-soft overflow-hidden">
      {/* Окно чата */}
      <div className={`p-3 space-y-2 ${compact ? "max-h-[200px]" : "max-h-[300px]"} overflow-y-auto`}>
        {messages.length === 0 && exampleInputs.length > 0 && (
          <div className="text-xs text-ink-mute mb-2">Примеры:</div>
        )}
        {exampleInputs.slice(0, 2).map((inp, i) => (
          <div key={i} className="text-xs bg-cream rounded p-2">
            <div className="font-bold text-ink-mute mb-1">Вход:</div>
            <div>{inp}</div>
            {exampleOutputs[i] && (
              <>
                <div className="font-bold text-ink-mute mt-1 mb-1">Выход:</div>
                <div>{exampleOutputs[i]}</div>
              </>
            )}
          </div>
        ))}
        {messages.map((msg, i) => (
          <div key={i} className={`text-sm rounded p-2 ${msg.role === "user" ? "bg-accent-soft ml-4" : "bg-surface mr-4 border border-line-soft"}`}>
            <div className="text-[10px] font-bold text-ink-mute mb-1">{msg.role === "user" ? "Вы" : "Модель"}</div>
            <div className="whitespace-pre-wrap">{msg.content}</div>
          </div>
        ))}
        {loading && <div className="text-xs text-ink-mute">Модель думает...</div>}
        {error && <div className="text-xs text-red-600 bg-red-50 rounded p-2">{error}</div>}
      </div>
      {/* Поле ввода */}
      <div className="border-t border-line-soft p-2 flex gap-2">
        <input
          className="field flex-1 text-sm"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSend()}
          placeholder="Введите запрос..."
          disabled={loading}
        />
        <button
          onClick={handleSend}
          disabled={loading || !input.trim()}
          className="px-3 py-1 bg-accent text-white rounded-lg text-sm disabled:opacity-50 hover:bg-accent-deep"
        >
          {loading ? "..." : "→"}
        </button>
      </div>
    </div>
  );
}
