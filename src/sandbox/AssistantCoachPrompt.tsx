import React from 'react';
import { Check, UserCheck, X } from 'lucide-react';

export interface AssistantCoachPromptProps {
  heardText: string;
  summary: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Balão não-bloqueante do Auxiliar Técnico no canto superior direito.
 * Não pausa o jogo — permite confirmar/cancelar por clique ou falando "Sim" / "Não".
 */
export const AssistantCoachPrompt: React.FC<AssistantCoachPromptProps> = ({
  heardText,
  summary,
  onConfirm,
  onCancel,
}) => {
  return (
    <div
      role="status"
      data-testid="assistant-coach-prompt"
      className="absolute top-3 right-3 z-30 w-[310px] max-w-[90vw] rounded-2xl bg-[#0B1714]/96 border border-sky-400/60 shadow-2xl shadow-black/50 p-3 space-y-2 backdrop-blur-sm"
    >
      <div className="flex items-start gap-2.5">
        <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-sky-500/20 border border-sky-400/50 text-sky-300 shrink-0 mt-0.5">
          <UserCheck className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
            Auxiliar Técnico
          </div>
          <p className="text-xs text-[#E8F4EE] leading-snug mt-0.5">
            Chefe, entendi: <strong className="text-emerald-300">{summary}</strong>. É pra fazer isso?
          </p>
          <p className="text-[10px] italic text-[#8BA69A] truncate mt-0.5">
            Ouviu: &ldquo;{heardText}&rdquo;
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[10px] text-[#7D9B8D]">
          ou diga <strong>&ldquo;Sim&rdquo;</strong> / <strong>&ldquo;Não&rdquo;</strong>
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1A2923] hover:bg-rose-950/70 border border-[#2C453A] hover:border-rose-400/50 text-[11px] font-semibold text-[#C9D8D1] hover:text-rose-200 transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
            Não
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] text-[11px] font-bold transition-colors cursor-pointer"
          >
            <Check className="w-3 h-3" />
            Sim
          </button>
        </div>
      </div>
    </div>
  );
};
