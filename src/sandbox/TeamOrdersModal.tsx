import React, { useMemo, useState } from 'react';
import { Mic, MicOff, Sparkles, Trash2, Users, X } from 'lucide-react';
import {
  parseTeamOrderFromText,
  TEAM_ORDER_CATALOG,
  TEAM_ORDER_GROUPS,
  TEAM_ORDER_LIST,
} from './teamOrders';
import { ActiveTeamOrder, TeamOrderId } from './types';
import { useContinuousSpeech } from './useContinuousSpeech';

export interface TeamOrdersModalProps {
  activeOrders: ActiveTeamOrder[];
  onToggleOrder: (orderId: TeamOrderId) => void;
  onApplyOrder: (orderId: TeamOrderId) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export const TeamOrdersModal: React.FC<TeamOrdersModalProps> = ({
  activeOrders,
  onToggleOrder,
  onApplyOrder,
  onClearAll,
  onClose,
}) => {
  const [inputText, setInputText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const speech = useContinuousSpeech({
    onFinalTranscript: (text) => {
      setInputText(text);
      const parsed = parseTeamOrderFromText(text);
      if (parsed?.type === 'SET') {
        onApplyOrder(parsed.orderId);
        setFeedback(`✓ Aplicado: ${TEAM_ORDER_CATALOG[parsed.orderId].label}`);
      } else if (parsed?.type === 'CLEAR_ALL') {
        onClearAll();
        setFeedback('✓ Ordens do time limpas.');
      } else {
        setFeedback(`Ouvi "${text}" — tente "sobe a marcação", "fecha a casinha" ou "joga aberto".`);
      }
    },
  });

  const parsedPreview = useMemo(
    () => parseTeamOrderFromText(inputText),
    [inputText]
  );

  const activeIds = useMemo(
    () => new Set(activeOrders.map((o) => o.id)),
    [activeOrders]
  );

  const handleApplyText = () => {
    if (!parsedPreview) return;
    if (parsedPreview.type === 'CLEAR_ALL') {
      onClearAll();
      setFeedback('✓ Ordens do time limpas.');
    } else {
      onApplyOrder(parsedPreview.orderId);
      setFeedback(`✓ Aplicado: ${TEAM_ORDER_CATALOG[parsedPreview.orderId].label}`);
    }
    setInputText('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ordens para o time todo"
      className="fixed inset-0 z-40 bg-black/55 flex items-center justify-center p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#101B16] border border-[#2B4338] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#1E3128] bg-[#0B1410]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/45 text-emerald-300">
              <Users className="w-5 h-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-xl font-bold text-[#EDF3EF] tracking-wide">
                  Ordens do Time Todo
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-400/40 text-amber-200 font-semibold uppercase tracking-wider">
                  Pausado
                </span>
              </div>
              <div className="text-[11px] text-[#8FA89C]">
                Ordens do mesmo grupo se substituem; grupos diferentes combinam entre si.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg bg-[#14231C] hover:bg-[#1E3329] text-[#A9C0B4] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Texto livre + Mic contínuo */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="team-order-input" className="text-xs font-semibold text-[#D6E4DC]">
                Fale ou digite uma ordem coletiva
              </label>
              <button
                type="button"
                onClick={speech.toggle}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  speech.listening
                    ? 'bg-rose-500 text-white animate-pulse'
                    : speech.supported
                      ? 'bg-sky-500/20 border border-sky-400/50 text-sky-200 hover:bg-sky-500/30'
                      : 'bg-zinc-800 border border-zinc-600/50 text-zinc-400'
                }`}
              >
                {speech.listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {speech.listening ? 'Mic aberto (fechar)' : 'Falar (contínuo)'}
              </button>
            </div>

            <div className="flex gap-2">
              <input
                id="team-order-input"
                type="text"
                value={speech.interimText || inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyText();
                  }
                }}
                placeholder='Ex.: "sobe a marcação", "fecha a casinha", "joga aberto"...'
                className="flex-1 rounded-xl bg-[#09120E] border border-[#243B31] focus:border-emerald-400/70 focus:outline-none px-3 py-2 text-xs text-[#EDF3EF] placeholder:text-[#5B7669]"
              />
              <button
                type="button"
                disabled={!parsedPreview}
                onClick={handleApplyText}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-[#06130E] font-bold text-xs cursor-pointer"
              >
                Aplicar
              </button>
            </div>

            {speech.error && <div className="text-[11px] text-amber-300">{speech.error}</div>}

            {parsedPreview && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-200 bg-emerald-950/45 border border-emerald-500/35 rounded-lg px-2.5 py-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {parsedPreview.type === 'CLEAR_ALL'
                    ? 'Limpar todas as ordens coletivas'
                    : `Time todo → ${TEAM_ORDER_CATALOG[parsedPreview.orderId].label}`}
                </span>
              </div>
            )}

            {feedback && (
              <div className="text-[11px] text-sky-200 bg-sky-950/50 border border-sky-400/35 rounded-lg px-2.5 py-1.5">
                {feedback}
              </div>
            )}
          </div>

          {/* Grid dos 8 presets agrupados */}
          <div className="space-y-3">
            {TEAM_ORDER_GROUPS.map((grp) => {
              const items = TEAM_ORDER_LIST.filter((o) => o.group === grp.id);
              return (
                <div key={grp.id} className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#7FA090]">
                    {grp.title}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {items.map((item) => {
                      const isActive = activeIds.has(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onToggleOrder(item.id)}
                          className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                              : 'bg-[#0B1410] border-[#21362C] hover:border-[#345446] text-[#D2E2DA]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold">{item.label}</span>
                            {isActive && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-400 text-[#06130E] font-bold">
                                Ativa
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-[#90ABA0] mt-0.5 leading-snug">
                            {item.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Ações finais */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E3128]">
            <button
              type="button"
              disabled={activeOrders.length === 0}
              onClick={onClearAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#16251E] hover:bg-rose-950/60 disabled:opacity-35 border border-[#2B4338] text-xs text-[#C7D7CF] hover:text-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Voltar ao normal
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-bold text-xs cursor-pointer"
            >
              Voltar pro jogo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
