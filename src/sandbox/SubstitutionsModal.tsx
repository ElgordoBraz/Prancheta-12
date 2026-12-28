import React, { useState } from 'react';
import { ArrowLeftRight, X, Zap } from 'lucide-react';
import { SandboxMatchState } from './types';

export interface SubstitutionsModalProps {
  state: SandboxMatchState;
  onSubstitute: (outPlayerId: string, inBenchPlayerId: string) => void;
  onSelectFreeKickTaker: (playerNumber: number) => void;
  onClose: () => void;
}

export const SubstitutionsModal: React.FC<SubstitutionsModalProps> = ({
  state,
  onSubstitute,
  onSelectFreeKickTaker,
  onClose,
}) => {
  const [outId, setOutId] = useState<string | null>(null);
  const [inId, setInId] = useState<string | null>(null);

  const starters = state.players.filter((p) => p.side === 'HOME' && !p.sentOff);
  const canSub = state.subsUsed < state.maxSubs && state.bench.length > 0;
  const fkCandidates = [...starters]
    .filter((p) => p.role !== 'GK')
    .sort((a, b) => b.attributes.freeKick - a.attributes.freeKick);

  const handleConfirm = () => {
    if (!outId || !inId || !canSub) return;
    onSubstitute(outId, inId);
    setOutId(null);
    setInId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Banco e substituições"
      className="fixed inset-0 z-40 bg-black/55 flex items-center justify-center p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#101B16] border border-[#2B4338] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#1E3128] bg-[#0B1410]">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="w-5 h-5 text-sky-300" />
            <div>
              <div className="font-display text-xl font-bold text-[#EDF3EF]">
                Banco &amp; Substituições
              </div>
              <div className="text-[11px] text-[#8FA89C]">
                Trocas usadas: <strong className="text-emerald-300">{state.subsUsed}/{state.maxSubs}</strong> · Jogo pausado
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg bg-[#14231C] hover:bg-[#1E3329] text-[#A9C0B4] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {/* Batedor oficial em jogo */}
          <label className="flex items-center gap-2 text-xs text-[#C7DBD1] bg-[#0A1310] border border-[#1E3128] rounded-xl px-3 py-2">
            <Zap className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Batedor oficial de faltas e pênaltis:</span>
            <select
              value={state.freeKickTakerNumber}
              onChange={(e) => onSelectFreeKickTaker(Number(e.target.value))}
              className="ml-auto bg-[#13221C] border border-[#2A4237] rounded-lg px-2 py-1 text-xs font-bold text-amber-200 focus:outline-none cursor-pointer"
            >
              {fkCandidates.map((p) => (
                <option key={p.id} value={p.number}>
                  #{p.number} {p.shortName} (FLT {p.attributes.freeKick})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Quem sai */}
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-rose-300">
                1. Quem sai (em campo)
              </div>
              <div className="space-y-1 max-h-[280px] overflow-y-auto pr-1">
                {starters.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setOutId(p.id)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                      outId === p.id
                        ? 'bg-rose-500/20 border-rose-400 text-white'
                        : 'bg-[#09120E] border-[#1E3128] text-[#D3E2DA] hover:border-rose-400/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">
                        #{p.number} {p.shortName} · <span className="text-[#8FA89C]">{p.role}</span>
                      </span>
                      <span className="font-mono-num text-[11px] font-bold text-emerald-300">{p.overall}</span>
                    </div>
                    <div className="text-[10px] font-mono-num text-[#7E9B8D] mt-0.5">
                      VEL {p.attributes.speed} · PAS {p.attributes.passing} · AGR {p.attributes.aggression} · FLT {p.attributes.freeKick} · QI {p.attributes.tacticalIQ}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Quem entra */}
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-sky-300">
                2. Quem entra (banco)
              </div>
              <div className="space-y-1 max-h-[280px] overflow-y-auto pr-1">
                {state.bench.length === 0 ? (
                  <div className="text-xs text-[#7E9B8D] p-3 rounded-lg bg-[#09120E] border border-[#1E3128]">
                    Nenhum reserva disponível.
                  </div>
                ) : (
                  state.bench.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setInId(p.id)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                        inId === p.id
                          ? 'bg-sky-500/20 border-sky-400 text-white'
                          : 'bg-[#09120E] border-[#1E3128] text-[#D3E2DA] hover:border-sky-400/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">
                          #{p.number} {p.shortName} · <span className="text-sky-200">{p.role}</span>{' '}
                          {p.attributes.freeKick >= 85 && <span className="text-amber-300">⚡</span>}
                        </span>
                        <span className="font-mono-num text-[11px] font-bold text-sky-300">{p.overall}</span>
                      </div>
                      <div className="text-[10px] font-mono-num text-[#7E9B8D] mt-0.5">
                        VEL {p.attributes.speed} · PAS {p.attributes.passing} · AGR {p.attributes.aggression} · FLT {p.attributes.freeKick} · QI {p.attributes.tacticalIQ}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E3128]">
            <button
              type="button"
              disabled={!outId || !inId || !canSub}
              onClick={handleConfirm}
              className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-[#06130E] font-bold text-xs cursor-pointer"
            >
              Confirmar substituição
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#16251E] hover:bg-[#1E3329] border border-[#2B4338] text-xs font-semibold text-[#D8E5DE] cursor-pointer"
            >
              Voltar pro jogo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
