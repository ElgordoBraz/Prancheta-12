import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, Trash2, X } from 'lucide-react';
import {
  getSuggestedPromptsForRole,
  parseSituationalInstruction,
} from './situationalParser';
import { INTENT_LABELS, STATUS_LABELS } from './tacticalCommands';
import { ParsedRulePreview, SandboxMatchState, SandboxPlayer } from './types';
import { useContinuousSpeech } from './useContinuousSpeech';

export interface PlayerInstructionModalProps {
  player: SandboxPlayer;
  state: SandboxMatchState;
  lastFeedback: {
    outcome: 'CONFUSED' | 'PARTIAL' | 'LEARNED' | 'COOLDOWN' | 'IGNORED' | 'QUEUED';
    comprehension: number;
    text: string;
  } | null;
  onApplyRule: (preview: ParsedRulePreview) => void;
  onForgetItem: (id: string) => void;
  onClose: () => void;
}

export const PlayerInstructionModal: React.FC<PlayerInstructionModalProps> = ({
  player,
  state,
  lastFeedback,
  onApplyRule,
  onForgetItem,
  onClose,
}) => {
  const [inputText, setInputText] = useState('');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const speech = useContinuousSpeech({
    onFinalTranscript: (chunk) => {
      setInputText((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
    },
  });

  const suggestions = useMemo(
    () => getSuggestedPromptsForRole(player.role, player.number),
    [player.role, player.number]
  );

  const combinedText = speech.interimText
    ? inputText.trim()
      ? `${inputText.trim()} ${speech.interimText}`
      : speech.interimText
    : inputText;

  const parsedPreview = useMemo(
    () => parseSituationalInstruction(combinedText, player.number, state),
    [combinedText, player.number, state]
  );

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleApply = () => {
    if (!parsedPreview) return;
    onApplyRule(parsedPreview);
    setInputText('');
  };

  const iqColor =
    player.attributes.tacticalIQ >= 80
      ? 'text-emerald-300'
      : player.attributes.tacticalIQ >= 50
        ? 'text-amber-300'
        : 'text-rose-300';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Instruções do camisa ${player.number}`}
      className="fixed inset-0 z-40 bg-black/55 flex items-center justify-center p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-[#101B16] border border-[#2B4338] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#1E3128] bg-[#0B1410]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-emerald-500 text-[#06130E] font-display font-extrabold text-2xl border-2 border-emerald-200">
              {player.number}
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-xl font-bold text-[#EDF3EF] tracking-wide">
                  Camisa {player.number} · {player.role}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-400/40 text-amber-200 font-semibold uppercase tracking-wider">
                  Pausado
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-[11px] font-mono-num text-[#93ACA0] mt-0.5">
                <span>
                  QI <strong className={iqColor}>{player.attributes.tacticalIQ}</strong>
                </span>
                <span>Vel {player.attributes.speed}</span>
                <span>Pas {player.attributes.passing}</span>
                <span>
                  {player.role === 'ZAG' || player.role === 'LD' || player.role === 'LE'
                    ? `Def ${player.attributes.defending}`
                    : `Fin ${player.attributes.shooting}`}
                </span>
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

        <div className="p-4 space-y-3.5 overflow-y-auto">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="situational-rule-input"
                className="text-xs font-semibold text-[#D6E4DC]"
              >
                Diga ou digite uma situação para o #{player.number}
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

            <textarea
              ref={inputRef}
              id="situational-rule-input"
              rows={2}
              value={combinedText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleApply();
                }
              }}
              placeholder={`Ex.: "${suggestions[0]}"`}
              className="w-full rounded-xl bg-[#09120E] border border-[#243B31] focus:border-emerald-400/70 focus:outline-none px-3 py-2 text-xs text-[#EDF3EF] placeholder:text-[#5B7669] resize-none"
            />

            {speech.error && (
              <div className="text-[11px] text-amber-300">{speech.error}</div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => setInputText(sug)}
                  className="text-left text-[10.5px] px-2.5 py-1 rounded-lg bg-[#14221C] hover:bg-[#1B2F26] border border-[#253C31] text-[#B9CEC3] hover:text-white transition-colors cursor-pointer"
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>

          {combinedText.trim().length > 0 && (
            <div
              className={`rounded-xl border px-3 py-2.5 text-xs ${
                parsedPreview
                  ? 'bg-emerald-950/50 border-emerald-500/45 text-emerald-100'
                  : 'bg-[#17201C] border-[#2C3F36] text-[#9BB0A5]'
              }`}
            >
              {parsedPreview ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    <Sparkles className="w-3 h-3" />
                    O jogo entendeu:
                    {parsedPreview.polarity === 'NEGATIVE' && (
                      <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-400/50 text-rose-200">
                        Restrição
                      </span>
                    )}
                  </div>
                  <div data-testid="parsed-rule-preview" className="font-semibold text-[#ECFDF5]">
                    {parsedPreview.summaryLabel}
                  </div>
                </div>
              ) : (
                <div>
                  Ainda não reconheci o comando. Tente citar ações como{' '}
                  <strong>não chutar de fora da área</strong>, <strong>fechem as linhas de passe</strong>,{' '}
                  <strong>segura e toca</strong>, <strong>facão</strong> ou{' '}
                  <strong>cobrir goleiro</strong>.
                </div>
              )}
            </div>
          )}

          {lastFeedback && (
            <div
              data-testid="rule-feedback-banner"
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                lastFeedback.outcome === 'LEARNED'
                  ? 'bg-emerald-950/60 border-emerald-400/50 text-emerald-200'
                  : lastFeedback.outcome === 'PARTIAL'
                    ? 'bg-amber-950/60 border-amber-400/50 text-amber-200'
                    : lastFeedback.outcome === 'CONFUSED'
                      ? 'bg-rose-950/60 border-rose-400/50 text-rose-200'
                      : 'bg-sky-950/60 border-sky-400/45 text-sky-200'
              }`}
            >
              {lastFeedback.text}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!parsedPreview}
              onClick={handleApply}
              className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-[#06130E] font-bold text-xs transition-colors cursor-pointer"
            >
              Aplicar ordem
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#16251E] hover:bg-[#1E3329] border border-[#2B4338] text-[#D8E5DE] font-semibold text-xs transition-colors cursor-pointer"
            >
              Voltar pro jogo
            </button>
          </div>

          {(player.situationalRules.length > 0 || player.learnedInstructions.length > 0) && (
            <div className="pt-2 border-t border-[#1E3128] space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#7FA090]">
                Na memória do #{player.number}
              </div>

              <div className="space-y-1.5">
                {player.situationalRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0A1410] border border-[#20362C] text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="text-[#E2EFE8] font-medium leading-snug">
                        {rule.polarity === 'NEGATIVE' && (
                          <span className="mr-1.5 text-[9.5px] font-bold uppercase text-rose-300">
                            [Restrição]
                          </span>
                        )}
                        {rule.summaryLabel}
                      </div>
                      <div
                        className={`font-mono-num text-[10px] ${
                          rule.status === 'LEARNED'
                            ? 'text-emerald-300'
                            : rule.status === 'PARTIAL'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }`}
                      >
                        {rule.comprehension}% · {STATUS_LABELS[rule.status]}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onForgetItem(rule.id)}
                      title="Esquecer regra"
                      className="p-1 rounded hover:bg-rose-950/60 text-[#7F9A8D] hover:text-rose-300 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                {player.learnedInstructions.map((instr) => (
                  <div
                    key={instr.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0A1410] border border-[#20362C] text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="text-[#E2EFE8] font-medium leading-snug">
                        Seta: {INTENT_LABELS[instr.intent]} ·{' '}
                        <span className="text-[#9AB5A8]">{instr.situation.summaryLabel}</span>
                      </div>
                      <div
                        className={`font-mono-num text-[10px] ${
                          instr.status === 'LEARNED'
                            ? 'text-emerald-300'
                            : instr.status === 'PARTIAL'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }`}
                      >
                        {instr.comprehension}% · {STATUS_LABELS[instr.status]}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onForgetItem(instr.id)}
                      title="Esquecer seta"
                      className="p-1 rounded hover:bg-rose-950/60 text-[#7F9A8D] hover:text-rose-300 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
