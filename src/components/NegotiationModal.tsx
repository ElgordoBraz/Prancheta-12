import React, { useState } from 'react';
import { Check, Handshake, XCircle } from 'lucide-react';
import {
  getMaxAllowedBid,
  INCENTIVE_META,
  ROLE_LABELS,
} from '../engine/auctionEngine';
import {
  Club,
  ContractIncentive,
  NegotiationMood,
  NegotiationState,
  SquadRole,
} from '../types/game';
import { AbilityIcon } from './ClubCrest';
import { SPECIAL_ABILITIES } from '../data/players';

interface NegotiationModalProps {
  negotiation: NegotiationState;
  humanClub: Club;
  onSubmitOffer: (role: SquadRole, incentive: ContractIncentive) => void;
  onCloseAfterResolution: () => void;
}

const MOOD_CONFIG: Record<
  NegotiationMood,
  { label: string; colorClass: string; barLevel: number; textClass: string }
> = {
  FELIZ: {
    label: 'Feliz',
    colorClass: 'bg-emerald-500',
    textClass: 'text-emerald-400',
    barLevel: 4,
  },
  RAZOAVEL: {
    label: 'Razoável',
    colorClass: 'bg-amber-400',
    textClass: 'text-amber-300',
    barLevel: 3,
  },
  IRRITADO: {
    label: 'Irritado',
    colorClass: 'bg-orange-500',
    textClass: 'text-orange-400',
    barLevel: 2,
  },
  ROMPIDO: {
    label: 'Rompido',
    colorClass: 'bg-rose-600',
    textClass: 'text-rose-400',
    barLevel: 1,
  },
};

const ALL_ROLES: SquadRole[] = ['TITULAR_ABSOLUTO', 'PECA_CHAVE', 'RODIZIO', 'RESERVA'];
const ALL_INCENTIVES: ContractIncentive[] = [
  'NENHUM',
  'PROMESSA_OFENSIVA',
  'PROMESSA_PROTAGONISMO',
  'LUVAS_2',
  'LUVAS_4',
];

export const NegotiationModal: React.FC<NegotiationModalProps> = ({
  negotiation,
  humanClub,
  onSubmitOffer,
  onCloseAfterResolution,
}) => {
  const [selectedRole, setSelectedRole] = useState<SquadRole>(negotiation.selectedRole);
  const [selectedIncentive, setSelectedIncentive] = useState<ContractIncentive>(negotiation.selectedIncentive);

  const moodInfo = MOOD_CONFIG[negotiation.mood];
  const maxTotalAllowed = getMaxAllowedBid(humanClub);
  const extraCost = INCENTIVE_META[selectedIncentive].cost;
  const totalDealCost = negotiation.hammerPrice + extraCost;
  const canAffordIncentive = (inc: ContractIncentive) =>
    negotiation.hammerPrice + INCENTIVE_META[inc].cost <= maxTotalAllowed;

  const isResolved = negotiation.resolved !== 'PENDING';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="neg-modal-title"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl rounded-xl bg-[#121C18] border border-[#2A3F35] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#22332B] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Handshake className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 id="neg-modal-title" className="font-display text-2xl font-bold text-[#EDF3EF] truncate">
                Negociação Pós-Martelo — {negotiation.player.name}
              </h2>
              <p className="text-xs text-[#9EB3A7]">
                {negotiation.player.roleLabel} · OVR {negotiation.player.overall} · Martelo R$ {negotiation.hammerPrice} · Rodada {negotiation.round} de {negotiation.maxRounds}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[11px] text-[#88A094]">Total previsto</div>
            <div className="font-mono-num text-lg font-bold text-emerald-400">R$ {totalDealCost}</div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Special ability note if star */}
          {negotiation.player.ability && (
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#182620] border border-amber-500/30 text-xs text-amber-200">
              <AbilityIcon ability={negotiation.player.ability} size={16} />
              <span>
                <strong>Craque com Arrasto Individual:</strong> {SPECIAL_ABILITIES[negotiation.player.ability].name} —{' '}
                {SPECIAL_ABILITIES[negotiation.player.ability].description}
              </span>
            </div>
          )}

          {/* 4-Level Agent Mood Meter */}
          <div className="p-4 rounded-lg bg-[#0E1613] border border-[#22332B] space-y-3">
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-medium text-[#9EB3A7]">Medidor de Clima do Empresário</span>
              <span className={`text-sm font-bold ${moodInfo.textClass}`}>
                {moodInfo.label} ({negotiation.mood === 'FELIZ' ? 'Acordo' : negotiation.mood === 'ROMPIDO' ? 'Encerrado' : `Rodada ${negotiation.round}/${negotiation.maxRounds}`})
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2" aria-label={`Clima do empresário: ${moodInfo.label}`}>
              {(['ROMPIDO', 'IRRITADO', 'RAZOAVEL', 'FELIZ'] as NegotiationMood[]).map((lvl, idx) => {
                const active = idx < moodInfo.barLevel;
                const label = MOOD_CONFIG[lvl].label;
                return (
                  <div key={lvl} className="space-y-1">
                    <div
                      className={`h-2 rounded-sm transition-colors ${
                        active ? moodInfo.colorClass : 'bg-[#1D2B24]'
                      }`}
                    />
                    <div
                      className={`text-[11px] text-center ${
                        lvl === negotiation.mood ? 'text-[#EDF3EF] font-semibold' : 'text-[#6D8579]'
                      }`}
                    >
                      {label}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-sm text-[#DCE7E1] pt-1 leading-relaxed">
              &ldquo;{negotiation.lastAgentMessage}&rdquo;
            </p>
          </div>

          {!isResolved ? (
            <div className="space-y-4">
              {/* Role Selection */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#9EB3A7]">1. Papel no Elenco</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ALL_ROLES.map((role) => {
                    const isSelected = selectedRole === role;
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => setSelectedRole(role)}
                        className={`px-3 py-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-[#15221D] border-[#25362E] text-[#B7C9BF] hover:border-[#3A5448]'
                        }`}
                      >
                        {ROLE_LABELS[role]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Incentive / Tactical Promise Selection */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#9EB3A7]">2. Incentivo / Luvas ou Promessa Tática</span>
                  <span className="font-mono-num text-[#7D9589]">Teto seguro: R$ {maxTotalAllowed}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_INCENTIVES.map((inc) => {
                    const meta = INCENTIVE_META[inc];
                    const affordable = canAffordIncentive(inc);
                    const isSelected = selectedIncentive === inc;
                    return (
                      <button
                        key={inc}
                        type="button"
                        disabled={!affordable}
                        onClick={() => setSelectedIncentive(inc)}
                        className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors ${
                          !affordable
                            ? 'bg-[#101815] border-[#1B2822] text-[#55695F] cursor-not-allowed'
                            : isSelected
                              ? 'bg-emerald-500/20 border-emerald-400 text-[#EDF3EF] cursor-pointer'
                              : 'bg-[#15221D] border-[#25362E] text-[#C5D6CC] hover:border-[#3A5448] cursor-pointer'
                        }`}
                      >
                        <div className="text-xs font-semibold">{meta.label}</div>
                        <div className="text-[11px] text-[#88A094] mt-0.5">{meta.detail}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`p-4 rounded-lg border flex items-center gap-3 ${
                negotiation.resolved === 'ACCEPTED'
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              }`}
            >
              {negotiation.resolved === 'ACCEPTED' ? (
                <Check className="w-5 h-5 text-emerald-400 shrink-0" />
              ) : (
                <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
              )}
              <div className="text-sm">
                {negotiation.resolved === 'ACCEPTED'
                  ? `${negotiation.player.name} assinou com seu clube por R$ ${totalDealCost} (${ROLE_LABELS[negotiation.selectedRole]}).`
                  : `Negociação rompida. O atleta recusou a oferta e voltará ao mercado / próximo interessado.`}
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA */}
        <div className="px-6 py-4 bg-[#0E1613] border-t border-[#22332B] flex items-center justify-end gap-3">
          {!isResolved ? (
            <button
              type="button"
              onClick={() => onSubmitOffer(selectedRole, selectedIncentive)}
              className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Enviar Proposta (Rodada {negotiation.round})
            </button>
          ) : (
            <button
              type="button"
              onClick={onCloseAfterResolution}
              className="px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Voltar ao Leilão
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
