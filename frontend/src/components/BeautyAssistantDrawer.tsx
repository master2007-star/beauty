import { AnimatePresence, motion } from 'framer-motion';
import { Bot, Send, ShieldAlert, Sparkles, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { useCatalogue } from '../hooks/useCatalogue';
import {
  defaultBeautyAssistant,
  LOCAL_ASSISTANT_DISCLOSURE,
  type AssistantResponse,
} from '../lib/assistant';
import type { Product } from '../types';

interface BeautyAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  focusedProduct?: Product;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  meta?: AssistantResponse;
}

export function BeautyAssistantDrawer({
  isOpen,
  onClose,
  focusedProduct,
}: BeautyAssistantDrawerProps) {
  const { products } = useCatalogue();
  const [input, setInput] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>(focusedProduct?.id ?? '');
  const turnSeq = useRef(0);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask about product ingredients, why retailer prices differ, missing metadata gaps, category guidance, or compare two formulations locally.',
    },
  ]);

  const activeProduct =
    focusedProduct ?? products.find((p) => p.id === selectedProductId) ?? undefined;

  const submitQuery = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    const userTurn: ChatTurn = {
      id: `u-${++turnSeq.current}`,
      role: 'user',
      text: trimmed,
    };

    const reply = await defaultBeautyAssistant.respond(trimmed, {
      products,
      focusedProduct: activeProduct,
    });

    const botTurn: ChatTurn = {
      id: `a-${++turnSeq.current}`,
      role: 'assistant',
      text: reply.answerMarkdown,
      meta: reply,
    };

    setTurns((prev) => [...prev, userTurn, botTurn]);
    setInput('');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuery(input);
  };

  const quickPrompts = activeProduct
    ? [
        'Explain key ingredients and skin suitability',
        'Explain price differences across merchants',
        'Identify missing product information',
        'Recommend similar products under 600 rupees',
      ]
    : [
        'Guide me on choosing a daily sunscreen under 600 rupees',
        'Compare Dot & Key vs Minimalist Niacinamide',
        'Best moisturisers for sensitive skin',
      ];

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-olive-950/50 backdrop-blur-xs">
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            role="dialog"
            aria-modal="true"
            aria-label="Local Rule-Based Beauty Assistant"
            className="flex h-full w-full max-w-md flex-col border-l border-olive-200 bg-ivory shadow-2xl"
          >
            <header className="border-b border-olive-200 bg-white px-5 py-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-olive-800 text-ivory">
                    <Bot className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="font-editorial text-lg font-bold text-olive-950">
                      Beauty Intelligence Assistant
                    </h2>
                    <p className="text-[11px] font-medium text-olive-600">
                      Local rule-based · Offline catalogue engine
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close assistant"
                  className="rounded-full p-2 text-olive-700 hover:bg-ivory-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 flex items-start gap-2 rounded-xl border border-terracotta-200 bg-terracotta-50 px-3 py-2 text-[11px] text-terracotta-900">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-terracotta-600" />
                <span>{LOCAL_ASSISTANT_DISCLOSURE}</span>
              </div>

              {!focusedProduct && (
                <div className="mt-3">
                  <label className="mb-1 block text-[10px] font-bold tracking-wider text-olive-700 uppercase">
                    Optional Product Focus
                  </label>
                  <select
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                    className="w-full rounded-xl border border-olive-200 bg-ivory-100 px-3 py-2 text-xs text-olive-900"
                  >
                    <option value="">All products (General guidance)</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.brand} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-2xl p-3.5 text-xs leading-relaxed whitespace-pre-line ${
                    turn.role === 'user'
                      ? 'ml-8 bg-olive-800 text-ivory'
                      : 'mr-4 border border-olive-200 bg-white text-olive-900'
                  }`}
                >
                  {turn.text}
                </div>
              ))}
            </div>

            <div className="border-t border-olive-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void submitQuery(prompt)}
                    className="inline-flex items-center gap-1 rounded-full border border-olive-200 bg-ivory-100 px-2.5 py-1 text-[11px] font-medium text-olive-800 hover:border-terracotta-400 hover:bg-terracotta-50"
                  >
                    <Sparkles className="h-3 w-3 text-terracotta-500" />
                    {prompt}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about ingredients, missing data, or prices..."
                  className="flex-1 rounded-xl border border-olive-200 bg-ivory-100 px-3.5 py-2.5 text-xs text-olive-950 focus:border-olive-700 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="inline-flex items-center justify-center rounded-xl bg-olive-800 px-4 text-ivory hover:bg-olive-950"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
