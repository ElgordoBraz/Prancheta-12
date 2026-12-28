import React, { useEffect, useRef, useState } from 'react';
import { FastForward, Gavel, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { SPECIAL_ABILITIES } from '../data/players';
import {
  advanceAuctionLot,
  applyBidToAuction,
  canClubBid,
  createNegotiationState,
  decideNextBotBid,
  evaluateNegotiationOffer,
  getEmptySlots,
  getMaxAllowedBid,
  getMinimumNextBid,
  handleBrokenNegotiationFallback,
  INCENTIVE_META,
  LOT_BASE_TIME,
  MAX_SQUAD_SIZE,
  signPlayerToClub,
  simulateRemainingAuction,
} from '../engine/auctionEngine';
import { soundFx } from '../engine/soundFx';
import {
  AuctionState,
  Club,
  ContractIncentive,
  SquadRole,
} from '../types/game';
import { AbilityIcon, ClubCrest } from './ClubCrest';
import { NegotiationModal } from './NegotiationModal';

interface AuctionRoomProps {
  clubs: Club[];
  humanClubId: string;
  auction: AuctionState;
  muted: boolean;
  onToggleMute: () => void;
  onUpdateAuction: (clubs: Club[], auction: AuctionState) => void;
  onAuctionFinished: (clubs: Club[], auction: AuctionState) => void;
}

const POSITION_PT: Record<string, string> = {
  GK: 'GOL',
  DEF: 'DEF',
  MID: 'MEI',
  ATT: 'ATA',
};

export const AuctionRoom: React.FC<AuctionRoomProps> = ({
  clubs,
  humanClubId,
  auction,
  muted,
  onToggleMute,
  onUpdateAuction,
  onAuctionFinished,
}) => {
  const [rightTab, setRightTab] = useState<'CLUBS' | 'ROSTER'>('CLUBS');
  const clubsRef = useRef(clubs);
  const auctionRef = useRef(auction);
  clubsRef.current = clubs;
  auctionRef.current = auction;

  const humanClub = clubs.find((c) => c.id === humanClubId)!;
  const currentPlayer = auction.pool[auction.currentIndex];
  const emptySlots = getEmptySlots(humanClub);
  const maxSafeBid = getMaxAllowedBid(humanClub);
  const reserveLocked = Math.max(0, emptySlots - 1);
  const minNextBid = getMinimumNextBid(auction.currentBid, auction.highestBidderId);
  const humanHasPassed = auction.passedClubIds.includes(humanClubId);
  const isHumanLeading = auction.highestBidderId === humanClubId;
  const highestBidder = clubs.find((c) => c.id === auction.highestBidderId) ?? null;

  // Settle current lot when timer hits 0 or everyone else passed
  const settleCurrentLot = (currClubs: Club[], currAuction: AuctionState) => {
    const player = currAuction.pool[currAuction.currentIndex];
    if (!player) return;

    soundFx.playGavel();

    if (currAuction.highestBidderId === humanClubId) {
      // Open post-hammer negotiation!
      const neg = createNegotiationState(player, currAuction.currentBid);
      onUpdateAuction(currClubs, {
        ...currAuction,
        timeLeft: 0,
        negotiation: neg,
      });
      return;
    }

    let nextClubs = currClubs;
    const logs = [...currAuction.log];
    if (currAuction.highestBidderId) {
      const winner = currClubs.find((c) => c.id === currAuction.highestBidderId)!;
      nextClubs = signPlayerToClub(currClubs, winner.id, player, currAuction.currentBid, 'TITULAR_ABSOLUTO');
      logs.unshift(`${winner.shortName} arrematou ${player.shortName} por R$ ${currAuction.currentBid}.`);
    } else {
      logs.unshift(`${player.shortName} passou sem lances.`);
    }

    const advanced = advanceAuctionLot(nextClubs, { ...currAuction, log: logs.slice(0, 30) });
    if (advanced.auction.completed) {
      onAuctionFinished(advanced.clubs, advanced.auction);
    } else {
      onUpdateAuction(advanced.clubs, advanced.auction);
    }
  };

  // Real-time 10s auction countdown + organic bot bids
  useEffect(() => {
    if (auction.completed || auction.negotiation || !currentPlayer) return;

    let botThinkAccum = 0;
    const interval = setInterval(() => {
      const currAuction = auctionRef.current;
      const currClubs = clubsRef.current;
      if (currAuction.completed || currAuction.negotiation) return;

      const dt = 0.25;
      botThinkAccum += dt;
      let nextAuction = {
        ...currAuction,
        timeLeft: Math.max(0, Number((currAuction.timeLeft - dt).toFixed(2))),
      };

      // Bots evaluate roughly every 0.75s (faster if human already passed)
      const humanPassedNow = nextAuction.passedClubIds.includes(humanClubId) || getEmptySlots(currClubs[0]) === 0;
      const thinkThreshold = humanPassedNow ? 0.35 : 0.85;

      if (botThinkAccum >= thinkThreshold && nextAuction.timeLeft > 0.3) {
        botThinkAccum = 0;
        const botDecision = decideNextBotBid(currClubs, nextAuction);
        if (botDecision) {
          const botClub = currClubs.find((c) => c.id === botDecision.clubId);
          if (botClub) {
            nextAuction = applyBidToAuction(nextAuction, botClub, botDecision.amount, botDecision.note);
            soundFx.playBid();
            onUpdateAuction(currClubs, nextAuction);
            return;
          }
        } else if (humanPassedNow && nextAuction.highestBidderId !== null) {
          // No more bots want to outbid & human passed -> settle immediately!
          settleCurrentLot(currClubs, nextAuction);
          return;
        } else if (humanPassedNow && nextAuction.highestBidderId === null) {
          // Nobody wants this player -> pass lot immediately
          settleCurrentLot(currClubs, nextAuction);
          return;
        }
      }

      if (nextAuction.timeLeft <= 0) {
        settleCurrentLot(currClubs, nextAuction);
      } else {
        onUpdateAuction(currClubs, nextAuction);
      }
    }, 250);

    return () => clearInterval(interval);
  }, [auction.currentIndex, auction.completed, Boolean(auction.negotiation), humanClubId]);

  const handleHumanBid = (increment: number) => {
    if (!currentPlayer || auction.negotiation || humanHasPassed || isHumanLeading) return;
    const targetBid = auction.highestBidderId === null ? increment : auction.currentBid + increment;
    if (!canClubBid(humanClub, targetBid, auction.currentBid, auction.highestBidderId)) return;

    soundFx.playBid();
    const next = applyBidToAuction(auction, humanClub, targetBid);
    onUpdateAuction(clubs, next);
  };

  const handlePassLot = () => {
    if (!currentPlayer || auction.negotiation || isHumanLeading) return;
    const nextPassed = auction.passedClubIds.includes(humanClubId)
      ? auction.passedClubIds
      : [...auction.passedClubIds, humanClubId];

    // Fast-resolve remaining bot battle if human passes
    let currAuction: AuctionState = { ...auction, passedClubIds: nextPassed };
    let guard = 0;
    while (guard < 25) {
      const botDecision = decideNextBotBid(clubs, currAuction);
      if (!botDecision) break;
      const botClub = clubs.find((c) => c.id === botDecision.clubId);
      if (!botClub) break;
      currAuction = applyBidToAuction(currAuction, botClub, botDecision.amount, botDecision.note);
      guard++;
    }
    settleCurrentLot(clubs, currAuction);
  };

  const handleNegotiationOffer = (role: SquadRole, incentive: ContractIncentive) => {
    if (!auction.negotiation) return;
    const nextNeg = evaluateNegotiationOffer(auction.negotiation, role, incentive, humanClub);
    if (nextNeg.resolved === 'ACCEPTED') soundFx.playAccept();
    else if (nextNeg.resolved === 'BROKEN') soundFx.playReject();
    else soundFx.playBid();

    onUpdateAuction(clubs, {
      ...auction,
      negotiation: nextNeg,
    });
  };

  const handleNegotiationClose = () => {
    const neg = auction.negotiation;
    if (!neg) return;

    let nextClubs = clubs;
    const logs = [...auction.log];

    if (neg.resolved === 'ACCEPTED') {
      const totalCost = neg.hammerPrice + INCENTIVE_META[neg.selectedIncentive].cost;
      nextClubs = signPlayerToClub(clubs, humanClubId, neg.player, totalCost, neg.selectedRole);
      logs.unshift(`CONTRATO FECHADO: ${neg.player.shortName} assina por R$ ${totalCost}!`);
    } else {
      const fallback = handleBrokenNegotiationFallback(clubs, neg.player, neg.hammerPrice);
      nextClubs = fallback.clubs;
      if (fallback.signedByClub) {
        logs.unshift(
          `Negociação rompida com ${neg.player.shortName}! ${fallback.signedByClub.shortName} aproveitou e fechou por R$ ${fallback.price}.`
        );
      } else {
        logs.unshift(`Negociação rompida com ${neg.player.shortName}. Atleta dispensado do lote.`);
      }
    }

    const advanced = advanceAuctionLot(nextClubs, { ...auction, log: logs.slice(0, 30) });
    if (advanced.auction.completed) {
      onAuctionFinished(advanced.clubs, advanced.auction);
    } else {
      onUpdateAuction(advanced.clubs, advanced.auction);
    }
  };

  const handleFastFinishAuction = () => {
    const result = simulateRemainingAuction(clubs, auction, true);
    soundFx.playWhistle();
    onAuctionFinished(result.clubs, result.auction);
  };

  const timerPct = Math.max(0, Math.min(100, (auction.timeLeft / LOT_BASE_TIME) * 100));

  return (
    <div className="min-h-screen bg-[#0B1210] text-[#EDF3EF] flex flex-col">
      {/* Compact Game HUD Top Bar */}
      <header className="border-b border-[#1E2E26] bg-[#0E1714] px-4 md:px-8 py-3">
        <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Gavel className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <h1 className="font-display text-2xl font-bold tracking-wide leading-none">
                Leilão Offline — Pré-Temporada
              </h1>
              <p className="text-xs text-[#8CA397] mt-0.5">
                Lote {Math.min(auction.currentIndex + 1, auction.pool.length)} de {auction.pool.length} · 4 clubes · 14 vagas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-5">
            <div className="flex items-center gap-5 text-xs">
              <div>
                <div className="text-[#88A094]">Seu Caixa</div>
                <div className="font-mono-num text-base font-bold text-emerald-400">R$ {humanClub.budget}</div>
              </div>
              <div className="h-7 w-px bg-[#22332B]" />
              <div>
                <div className="text-[#88A094]">Vagas</div>
                <div className="font-mono-num text-base font-bold text-[#EDF3EF]">
                  {humanClub.roster.length}/{MAX_SQUAD_SIZE}
                </div>
              </div>
              <div className="h-7 w-px bg-[#22332B] hidden sm:block" />
              <div className="hidden sm:block">
                <div className="text-[#88A094]">Lance Máx. Seguro</div>
                <div className="font-mono-num text-base font-bold text-amber-300">
                  R$ {maxSafeBid}{' '}
                  <span className="text-[11px] font-normal text-[#7E968A]">(trava R$ {reserveLocked})</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleFastFinishAuction}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16231E] hover:bg-[#1E2F28] border border-[#2A3F35] text-xs font-medium text-[#DCE7E1] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FastForward className="w-3.5 h-3.5 text-emerald-400" />
                Simular Restante
              </button>
              <button
                type="button"
                aria-label={muted ? 'Ativar som' : 'Silenciar som'}
                onClick={onToggleMute}
                className="p-2 rounded-lg bg-[#16231E] hover:bg-[#1E2F28] border border-[#2A3F35] text-[#C5D6CC] cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Auction Workspace */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 md:px-8 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Center: Active Player Spotlight & Bidding Console (7 cols) */}
        <section className="lg:col-span-7 space-y-5">
          {currentPlayer ? (
            <div className="rounded-xl bg-[#121C18] border border-[#25362E] p-6 space-y-6">
              {/* Top Row: Player Identity & Overall */}
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#9EB3A7]">
                    <span className="font-mono-num font-bold text-emerald-400">
                      {POSITION_PT[currentPlayer.position]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{currentPlayer.roleLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">Ref. Mercado R$ {currentPlayer.baseValue}</span>
                  </div>
                  <h2 className="font-display text-4xl font-bold tracking-tight text-[#EDF3EF] truncate">
                    {currentPlayer.name}
                  </h2>
                </div>

                <div className="text-right shrink-0 px-3.5 py-2 rounded-lg bg-[#0D1512] border border-[#22332B]">
                  <div className="text-[10px] text-[#88A094] tracking-wider uppercase">Overall</div>
                  <div
                    className={`font-display text-3xl font-extrabold font-mono-num leading-none mt-0.5 ${
                      currentPlayer.overall >= 82
                        ? 'text-amber-300'
                        : currentPlayer.overall >= 74
                          ? 'text-emerald-400'
                          : 'text-[#DCE7E1]'
                    }`}
                  >
                    {currentPlayer.overall}
                  </div>
                </div>
              </div>

              {/* Special Ability Highlight if Craque */}
              {currentPlayer.ability ? (
                <div className="flex items-start gap-3 px-4 py-3 rounded-lg bg-[#1A241E] border border-amber-500/35">
                  <AbilityIcon ability={currentPlayer.ability} size={20} />
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-amber-300">
                      Habilidade Especial — {SPECIAL_ABILITIES[currentPlayer.ability].name} (Arrasto Individual)
                    </div>
                    <p className="text-xs text-[#C5D6CC]">
                      {SPECIAL_ABILITIES[currentPlayer.ability].description}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#7E968A] px-1">
                  Peça de bloco tático (movimentação sincronizada com a formação e arrasto por setor).
                </div>
              )}

              {/* 6 Key Attributes Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {(
                  [
                    ['Velocidade', currentPlayer.attributes.velocidade, 'Tempo entre zonas'],
                    ['Físico / Fôlego', currentPlayer.attributes.fisico, 'Resiste a transições'],
                    ['Técnica / Drible', currentPlayer.attributes.tecnica, 'Segura em zona vermelha'],
                    ['Visão de Jogo', currentPlayer.attributes.visao, 'Inversão p/ espaço livre'],
                    ['Finalização', currentPlayer.attributes.finalizacao, 'Chance Clara de gol'],
                    ['Defesa', currentPlayer.attributes.defesa, 'Cerco e bloqueio'],
                  ] as const
                ).map(([label, val, hint]) => (
                  <div key={label} className="p-3 rounded-lg bg-[#0E1613] border border-[#1E2E26] space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-[#C5D6CC]">{label}</span>
                      <span
                        className={`font-mono-num text-sm font-bold ${
                          val >= 82 ? 'text-amber-300' : val >= 72 ? 'text-emerald-400' : 'text-[#DCE7E1]'
                        }`}
                      >
                        {val}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#1B2A23] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          val >= 82 ? 'bg-amber-400' : val >= 72 ? 'bg-emerald-500' : 'bg-[#6D8579]'
                        }`}
                        style={{ width: `${val}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-[#738A7E]">{hint}</div>
                  </div>
                ))}
              </div>

              {/* Countdown Timer & Current Bid Box */}
              <div className="p-4 rounded-xl bg-[#0D1512] border border-[#24362D] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-[#88A094]">Lance Atual</div>
                    <div className="flex items-baseline gap-2.5 mt-0.5">
                      <span className="font-display text-4xl font-extrabold font-mono-num text-[#EDF3EF]">
                        {auction.currentBid > 0 ? `R$ ${auction.currentBid}` : 'Sem lances'}
                      </span>
                      {highestBidder && (
                        <span className="text-sm font-semibold" style={{ color: highestBidder.primaryColor }}>
                          {highestBidder.isHuman ? 'Você lidera!' : highestBidder.name}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="flex items-center justify-end gap-2 text-xs">
                      {auction.antiSnipeTriggered && (
                        <span className="font-semibold text-amber-300">+3s Anti-Snipe</span>
                      )}
                      <span className="text-[#88A094]">Cronômetro</span>
                    </div>
                    <div
                      className={`font-mono-num text-3xl font-bold leading-none mt-1 ${
                        auction.timeLeft <= 3.5 ? 'text-rose-400' : 'text-[#EDF3EF]'
                      }`}
                    >
                      {auction.timeLeft.toFixed(1)}s
                    </div>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-2 rounded-full bg-[#1A2822] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      auction.timeLeft <= 3.5 ? 'bg-rose-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${timerPct}%` }}
                  />
                </div>

                {/* Bidding Action Buttons (+1, +5, +10, Passar) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                  {[1, 5, 10].map((inc) => {
                    const nextVal = auction.highestBidderId === null ? inc : auction.currentBid + inc;
                    const legal =
                      !humanHasPassed &&
                      !isHumanLeading &&
                      emptySlots > 0 &&
                      canClubBid(humanClub, nextVal, auction.currentBid, auction.highestBidderId);

                    return (
                      <button
                        key={inc}
                        type="button"
                        disabled={!legal}
                        onClick={() => handleHumanBid(inc)}
                        className={`py-3 px-4 rounded-lg font-semibold text-sm transition-colors whitespace-nowrap ${
                          legal
                            ? 'bg-emerald-500 hover:bg-emerald-400 text-[#06130E] cursor-pointer'
                            : 'bg-[#17241F] text-[#53695E] border border-[#203028] cursor-not-allowed'
                        }`}
                      >
                        +{inc}{' '}
                        <span className="font-mono-num opacity-90">
                          (R$ {nextVal})
                        </span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    disabled={isHumanLeading || humanHasPassed}
                    onClick={handlePassLot}
                    className={`inline-flex items-center justify-center gap-1.5 py-3 px-4 rounded-lg font-semibold text-sm border transition-colors whitespace-nowrap ${
                      !isHumanLeading && !humanHasPassed
                        ? 'bg-[#17241F] hover:bg-[#22342C] border-[#2E463B] text-[#DCE7E1] cursor-pointer'
                        : 'bg-[#111A16] border-[#1B2822] text-[#53695E] cursor-not-allowed'
                    }`}
                  >
                    <SkipForward className="w-4 h-4" />
                    Passar
                  </button>
                </div>

                {emptySlots === 0 && (
                  <p className="text-xs text-emerald-400">
                    Seu elenco atingiu as 14 vagas! Clique em &ldquo;Simular Restante&rdquo; para encerrar o pregão dos bots.
                  </p>
                )}
                {emptySlots > 0 && minNextBid > maxSafeBid && !isHumanLeading && (
                  <p className="text-xs text-amber-300">
                    Trava anti-falência ativa: você precisa reservar R$ {reserveLocked} para completar as demais {reserveLocked} vagas.
                  </p>
                )}
              </div>
            </div>
          ) : null}

          {/* Recent Auction Log */}
          <div className="rounded-xl bg-[#111A16] border border-[#1E2E26] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#8CA397]">
              <span className="font-semibold text-[#C5D6CC]">Histórico do Pregão</span>
              <span>Últimos lances e arremates</span>
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {auction.bidHistory.slice(0, 4).map((b) => (
                <div key={b.id} className="flex items-center justify-between text-xs text-[#DCE7E1]">
                  <span>
                    <strong className="font-mono-num text-emerald-400">{b.clubName}</strong> deu lance{' '}
                    {b.note ? <span className="text-[#8CA397]">· {b.note}</span> : null}
                  </span>
                  <span className="font-mono-num font-semibold">R$ {b.amount}</span>
                </div>
              ))}
              {auction.log.slice(0, 6).map((line, i) => (
                <div key={i} className="text-xs text-[#8CA397]">
                  {line}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Right Column: 4 Clubs Budgets & Roster Inspector (5 cols) */}
        <aside className="lg:col-span-5 rounded-xl bg-[#121C18] border border-[#25362E] overflow-hidden">
          <div className="p-2 bg-[#0E1613] border-b border-[#22332B] grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setRightTab('CLUBS')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                rightTab === 'CLUBS' ? 'bg-[#1D2D26] text-[#EDF3EF]' : 'text-[#88A094] hover:text-[#DCE7E1]'
              }`}
            >
              Sala dos 4 Clubes
            </button>
            <button
              type="button"
              onClick={() => setRightTab('ROSTER')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                rightTab === 'ROSTER' ? 'bg-[#1D2D26] text-[#EDF3EF]' : 'text-[#88A094] hover:text-[#DCE7E1]'
              }`}
            >
              Seu Elenco ({humanClub.roster.length}/{MAX_SQUAD_SIZE})
            </button>
          </div>

          {rightTab === 'CLUBS' ? (
            <div className="divide-y divide-[#1E2E26]">
              {clubs.map((c) => {
                const isLeading = auction.highestBidderId === c.id;
                const clubMaxBid = getMaxAllowedBid(c);
                const gkCount = c.roster.filter((p) => p.position === 'GK').length;
                const defCount = c.roster.filter((p) => p.position === 'DEF').length;
                const midCount = c.roster.filter((p) => p.position === 'MID').length;
                const attCount = c.roster.filter((p) => p.position === 'ATT').length;

                return (
                  <div
                    key={c.id}
                    className={`p-4 flex items-center justify-between gap-3 transition-colors ${
                      isLeading ? 'bg-emerald-950/35' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ClubCrest shortName={c.shortName} primaryColor={c.primaryColor} accentColor={c.accentColor} size={38} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#EDF3EF] truncate">{c.name}</span>
                          {isLeading && <span className="text-[11px] font-bold text-emerald-400">Lidera</span>}
                        </div>
                        <div className="text-xs text-[#88A094]">
                          {c.archetypeLabel}
                        </div>
                        <div className="text-[11px] font-mono-num text-[#738A7E] mt-0.5">
                          GOL {gkCount} · DEF {defCount} · MEI {midCount} · ATA {attCount}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-base font-bold text-[#EDF3EF]">R$ {c.budget}</div>
                      <div className="text-[11px] font-mono-num text-[#8CA397]">
                        {c.roster.length}/14 · máx R$ {clubMaxBid}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 space-y-2 max-h-[540px] overflow-y-auto">
              {humanClub.roster.length === 0 ? (
                <p className="text-sm text-[#88A094] py-8 text-center">
                  Nenhum atleta contratado ainda. Dê lances para montar seu time de 14 vagas.
                </p>
              ) : (
                humanClub.roster.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#0E1613] border border-[#1E2E26]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-num text-xs font-bold text-emerald-400 w-8">
                        {POSITION_PT[p.position]}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#EDF3EF] truncate flex items-center gap-1.5">
                          {p.name}
                          {p.ability && <AbilityIcon ability={p.ability} size={14} />}
                        </div>
                        <div className="text-[11px] text-[#88A094]">
                          {p.roleLabel} · OVR {p.overall}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono-num text-xs font-bold text-amber-300 shrink-0">
                      R$ {p.paidPrice ?? p.baseValue}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </aside>
      </main>

      {/* Post-Hammer Contract Negotiation Modal */}
      {auction.negotiation && (
        <NegotiationModal
          negotiation={auction.negotiation}
          humanClub={humanClub}
          onSubmitOffer={handleNegotiationOffer}
          onCloseAfterResolution={handleNegotiationClose}
        />
      )}
    </div>
  );
};
