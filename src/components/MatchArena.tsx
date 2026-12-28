import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  FastForward,
  Flame,
  Megaphone,
  Pause,
  Play,
  ShieldAlert,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SPECIAL_ABILITIES } from '../data/players';
import {
  commandMoveBlock,
  commandMoveStarPlayer,
  isPlayerAllowedInZone,
  LANE_LABELS,
  LINE_LABELS,
  makeSubstitution,
  stepMatch,
  triggerShout,
  zonesEqual,
} from '../engine/matchEngine';
import { soundFx } from '../engine/soundFx';
import {
  Club,
  MatchPiece,
  MatchState,
  ShoutId,
  TacticalBlockId,
  ZoneCoord,
} from '../types/game';
import { AbilityIcon, ClubCrest } from './ClubCrest';

interface MatchArenaProps {
  initialState: MatchState;
  homeClub: Club;
  awayClub: Club;
  round: 1 | 2 | 3;
  muted: boolean;
  onToggleMute: () => void;
  onPauseStateChange: (paused: boolean) => void;
  onFinishMatch: (finalState: MatchState) => void;
}

type DragSelection =
  | { type: 'BLOCK'; block: TacticalBlockId }
  | { type: 'STAR'; playerId: string; playerName: string }
  | null;

const BLOCK_META: { id: TacticalBlockId; label: string; short: string }[] = [
  { id: 'DEFESA', label: 'Linha Defensiva', short: 'DEF' },
  { id: 'ALAS', label: 'Alas / Laterais', short: 'ALA' },
  { id: 'MEIO', label: 'Bloco de Meio', short: 'MEI' },
  { id: 'ATAQUE', label: 'Bloco de Ataque', short: 'ATA' },
];

export const MatchArena: React.FC<MatchArenaProps> = ({
  initialState,
  homeClub,
  awayClub,
  round,
  muted,
  onToggleMute,
  onPauseStateChange,
  onFinishMatch,
}) => {
  const [match, setMatch] = useState<MatchState>(initialState);
  const [selection, setSelection] = useState<DragSelection>(null);
  const [dragHoverKey, setDragHoverKey] = useState<string | null>(null);
  const [subsOpen, setSubsOpen] = useState(false);
  const [subOutId, setSubOutId] = useState<string | null>(null);

  const matchRef = useRef(match);
  matchRef.current = match;

  const prevScoreRef = useRef({ h: 0, a: 0 });
  const prevChanceIdRef = useRef<string | null>(null);

  // Sync paused state for body data-state
  useEffect(() => {
    onPauseStateChange(match.paused);
  }, [match.paused, onPauseStateChange]);

  // Audio feedback on goals / clear chances
  useEffect(() => {
    if (match.homeScore !== prevScoreRef.current.h || match.awayScore !== prevScoreRef.current.a) {
      soundFx.playGoal();
      prevScoreRef.current = { h: match.homeScore, a: match.awayScore };
    } else if (match.activeChance && match.activeChance.id !== prevChanceIdRef.current) {
      if (match.activeChance.outcome !== 'GOL') soundFx.playSave();
    }
    prevChanceIdRef.current = match.activeChance?.id ?? null;
  }, [match.homeScore, match.awayScore, match.activeChance]);

  // Main real-time simulation interval (~12.5 Hz smooth React updates; pure engine dt clamped)
  useEffect(() => {
    let lastTime = performance.now();
    const interval = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (matchRef.current.paused || matchRef.current.finished) return;
      setMatch((prev) => {
        if (prev.paused || prev.finished) return prev;
        return stepMatch(prev, dt);
      });
    }, 80);

    return () => clearInterval(interval);
  }, []);

  // Spacebar toggles Free Tactical Pause anytime!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        setMatch((prev) => (prev.finished ? prev : { ...prev, paused: !prev.paused }));
      } else if (e.key === 'Escape') {
        setSelection(null);
        setSubsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const togglePause = () => {
    if (match.finished) return;
    setMatch((prev) => ({ ...prev, paused: !prev.paused }));
  };

  const toggleSpeed = () => {
    setMatch((prev) => ({ ...prev, speedMultiplier: prev.speedMultiplier === 1 ? 2 : 1 }));
  };

  const handleZoneDropOrClick = (targetZone: ZoneCoord, explicitSelection?: DragSelection) => {
    const active = explicitSelection ?? selection;
    if (!active || match.finished) return;

    if (active.type === 'BLOCK') {
      soundFx.playTacticalMove();
      setMatch((prev) => commandMoveBlock(prev, active.block, targetZone));
      setSelection(null);
      setDragHoverKey(null);
    } else if (active.type === 'STAR') {
      const piece = match.pieces.find((p) => p.side === 'HOME' && p.playerId === active.playerId);
      if (piece && isPlayerAllowedInZone(piece.player, targetZone)) {
        soundFx.playTacticalMove();
        setMatch((prev) => commandMoveStarPlayer(prev, active.playerId, targetZone));
        setSelection(null);
        setDragHoverKey(null);
      }
    }
  };

  const handleShoutClick = (shoutId: ShoutId) => {
    const shout = match.shouts[shoutId];
    if (shout.cooldownRemaining > 0 || match.finished) return;
    if (shoutId === 'INVERSAO' && match.possession !== 'HOME') return;
    if (shoutId === 'LINHA_IMPEDIMENTO' && match.possession === 'HOME') return;

    soundFx.playShout();
    setMatch((prev) => triggerShout(prev, shoutId));
  };

  const handleConfirmSub = (inPlayerId: string) => {
    if (!subOutId) return;
    soundFx.playTacticalMove();
    setMatch((prev) => makeSubstitution(prev, subOutId, inPlayerId));
    setSubOutId(null);
  };

  const homePieces = match.pieces.filter((p) => p.side === 'HOME');
  const homeStars = homePieces.filter((p) => p.player.ability !== null);
  const inTransitHome = homePieces.filter((p) => p.transitRemaining > 0.05);

  const selectedStarPiece =
    selection?.type === 'STAR'
      ? homePieces.find((p) => p.playerId === selection.playerId) ?? null
      : null;

  const humanHasBall = match.possession === 'HOME';
  const activeFormationLabel = humanHasBall
    ? `Com a Bola · ${match.homeOffFormation}`
    : `Sem a Bola · ${match.homeDefFormation}`;

  const totalPossTicks = Math.max(1, match.stats.homePossessionTicks + match.stats.awayPossessionTicks);
  const homePossPct = Math.round((match.stats.homePossessionTicks / totalPossTicks) * 100);

  return (
    <div className="min-h-screen bg-[#0B1210] text-[#EDF3EF] flex flex-col select-none">
      {/* === TOP BROADCAST HUD & CLOCK === */}
      <header className="border-b border-[#1E2E26] bg-[#0E1714] px-3 md:px-6 py-2.5">
        <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Scoreboard */}
          <div className="flex items-center gap-3 md:gap-4">
            <div className="flex items-center gap-2">
              <ClubCrest shortName={homeClub.shortName} primaryColor={homeClub.primaryColor} size={32} />
              <div className="hidden sm:block">
                <div className="text-xs font-bold text-[#EDF3EF] leading-tight">{homeClub.shortName}</div>
                <div className="text-[10px] text-emerald-400 font-mono-num">Posse {homePossPct}%</div>
              </div>
            </div>

            <div className="px-3.5 py-1 rounded-lg bg-[#09100D] border border-[#24362D] flex items-center gap-3">
              <span className="font-display text-3xl font-extrabold font-mono-num text-emerald-400">
                {match.homeScore}
              </span>
              <div className="text-center">
                <div className="font-mono-num text-sm font-bold text-[#EDF3EF]">
                  {Math.floor(match.clockMinutes).toString().padStart(2, '0')}&apos;
                </div>
                <div className="text-[9px] text-[#88A094] uppercase tracking-wider">R{round}</div>
              </div>
              <span className="font-display text-3xl font-extrabold font-mono-num text-rose-400">
                {match.awayScore}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="hidden sm:block text-right">
                <div className="text-xs font-bold text-[#EDF3EF] leading-tight">{awayClub.shortName}</div>
                <div className="text-[10px] text-[#88A094] font-mono-num">{awayClub.archetypeLabel}</div>
              </div>
              <ClubCrest shortName={awayClub.shortName} primaryColor={awayClub.primaryColor} size={32} />
            </div>
          </div>

          {/* Live Possession & Formation Indicator */}
          <div
            className={`px-3.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-2.5 ${
              humanHasBall
                ? 'bg-emerald-950/60 border-emerald-500/45 text-emerald-200'
                : 'bg-rose-950/60 border-rose-500/45 text-rose-200'
            }`}
          >
            <span>{activeFormationLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {humanHasBall ? `Ataque ${Math.round(match.ballProgress)}%` : `Cerco ${Math.round(match.encirclementMeter)}%`}
            </span>
          </div>

          {/* Primary Match Controls: Pause (Space), Speed, Subs, Sound */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                togglePause();
              }}
              disabled={match.finished}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                match.paused
                  ? 'bg-amber-400 hover:bg-amber-300 text-[#0B1210]'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-[#06130E]'
              }`}
            >
              {match.paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
              {match.paused ? 'Retomar [Espaço]' : 'Pausa Tática [Espaço]'}
            </button>

            <button
              type="button"
              onClick={toggleSpeed}
              aria-label="Alternar velocidade da partida"
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border text-xs font-mono-num font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                match.speedMultiplier === 2
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-[#16231E] border-[#2A3F35] text-[#C5D6CC]'
              }`}
            >
              <FastForward className="w-3.5 h-3.5" />
              {match.speedMultiplier}×
            </button>

            <button
              type="button"
              onClick={() => setSubsOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16231E] hover:bg-[#1E2F28] border border-[#2A3F35] text-xs font-medium text-[#DCE7E1] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Users className="w-3.5 h-3.5 text-amber-300" />
              Subs ({match.homeSubsUsed}/{match.maxSubs})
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
      </header>

      {/* === MAIN 12-ZONE TACTICAL PITCH === */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-3 md:px-6 py-3 flex flex-col gap-3">
        {/* Contextual Instruction Strip + Active Transit Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
          <div className="flex items-center gap-2 text-[#B7C9BF]">
            {match.paused && !match.finished ? (
              <span className="font-bold text-amber-300">
                PAUSA TÁTICA ATIVA — Arraste ou clique em blocos/craques para reposicionar sem pressa.
              </span>
            ) : selection ? (
              <span className="font-bold text-emerald-300">
                {selection.type === 'BLOCK'
                  ? `Destino para Bloco ${selection.block}: clique em uma zona do campo.`
                  : `Destino para ${selection.playerName}: clique em uma zona destacada em dourado.`}
              </span>
            ) : humanHasBall ? (
              <span>
                <strong className="text-emerald-400">Com a Bola (Caça ao Espaço):</strong> arraste blocos ou craques para os{' '}
                <strong className="text-emerald-300">Espaços Livres</strong> adjacentes à bola.
              </span>
            ) : (
              <span>
                <strong className="text-rose-400">Sem a Bola (Contenção e Cerco):</strong> contenha na zona vermelha e cerque as zonas adjacentes para roubar.
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 font-mono-num text-[11px] text-[#9EB3A7]">
            {inTransitHome.length > 0 ? (
              <span className="text-amber-300">
                Em trânsito: {inTransitHome.length} peça(s) · máx {Math.max(...inTransitHome.map((p) => p.transitRemaining)).toFixed(1)}s
              </span>
            ) : (
              <span>Todas as peças posicionadas</span>
            )}
            {selection && (
              <button
                type="button"
                onClick={() => setSelection(null)}
                className="text-rose-300 hover:underline cursor-pointer"
              >
                Cancelar seleção
              </button>
            )}
          </div>
        </div>

        {/* 12-ZONE PITCH BOARD */}
        <div className="relative rounded-xl border border-[#2A4235] pitch-turf p-2.5 md:p-3.5 shadow-2xl overflow-x-auto">
          <div className="min-w-[560px] md:min-w-0">
          {/* Column Headers (4 Lines) */}
          <div className="grid grid-cols-4 gap-2 mb-2 text-center text-[11px] font-semibold text-[#9EB3A7]">
            {LINE_LABELS.map((lbl, idx) => (
              <div key={lbl} className="flex items-center justify-center gap-1.5">
                <span className="font-mono-num text-[#6F8B7D]">{idx + 1}.</span>
                <span>{lbl}</span>
              </div>
            ))}
          </div>

          {/* 3 Lanes x 4 Lines Interactive Grid */}
          <div className="grid grid-cols-4 grid-rows-3 gap-2 min-h-[410px] md:min-h-[450px]" data-testid="pitch-12-zones">
            {[0, 1, 2].map((lane) =>
              [0, 1, 2, 3].map((line) => {
                const coord: ZoneCoord = { line: line as 0 | 1 | 2 | 3, lane: lane as 0 | 1 | 2 };
                const zKey = `${line}-${lane}`;
                const zoneState = match.zones.find((z) => z.line === line && z.lane === lane);
                const isBallHere = zonesEqual(match.ballZone, coord);
                const isHovered = dragHoverKey === zKey;

                const piecesInZone = match.pieces.filter((p) => zonesEqual(p.currentZone, coord));
                const homeInZone = piecesInZone.filter((p) => p.side === 'HOME');
                const awayInZone = piecesInZone.filter((p) => p.side === 'AWAY');
                const incomingHome = match.pieces.filter(
                  (p) => p.side === 'HOME' && p.transitRemaining > 0.05 && zonesEqual(p.targetZone, coord)
                );

                const isValidStarTarget =
                  selectedStarPiece !== null && isPlayerAllowedInZone(selectedStarPiece.player, coord);
                const isValidBlockTarget =
                  selection?.type === 'BLOCK' && (selection.block === 'DEFESA' || line >= 1);

                // Visual state classes (Sem a Bola vs Com a Bola)
                let zoneBg = 'bg-[#0F241A]/65 border-[#254033]';
                if (!humanHasBall) {
                  if (isBallHere) {
                    zoneBg = 'bg-rose-950/70 border-rose-500/80';
                  } else if (zoneState?.isAdjacentToBall) {
                    zoneBg = 'bg-amber-950/35 border-amber-500/45';
                  } else if (zoneState?.isRedPressure) {
                    zoneBg = 'bg-rose-950/35 border-rose-500/40';
                  }
                } else {
                  if (zoneState?.isOpenSpace) {
                    zoneBg = 'bg-emerald-900/40 border-emerald-400/55';
                  } else if (zoneState?.isHeavyZone) {
                    zoneBg = 'bg-rose-950/35 border-rose-500/40';
                  }
                }

                if (isValidStarTarget) {
                  zoneBg = 'bg-amber-500/20 border-amber-400';
                } else if (isHovered && (isValidBlockTarget || isValidStarTarget)) {
                  zoneBg = 'bg-emerald-500/25 border-emerald-300';
                }

                const pressurePct = Math.round(((zoneState?.pressure ?? 0) + 100) / 2); // 0..100 (50 balanced)

                return (
                  <div
                    key={zKey}
                    data-testid={`zone-${line}-${lane}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverKey(zKey);
                    }}
                    onDragLeave={() => {
                      if (dragHoverKey === zKey) setDragHoverKey(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const raw = e.dataTransfer.getData('text/plain');
                      if (raw.startsWith('BLOCK:')) {
                        const block = raw.replace('BLOCK:', '') as TacticalBlockId;
                        handleZoneDropOrClick(coord, { type: 'BLOCK', block });
                      } else if (raw.startsWith('STAR:')) {
                        const playerId = raw.replace('STAR:', '');
                        const sp = homePieces.find((p) => p.playerId === playerId);
                        if (sp) {
                          handleZoneDropOrClick(coord, {
                            type: 'STAR',
                            playerId,
                            playerName: sp.player.shortName,
                          });
                        }
                      } else {
                        handleZoneDropOrClick(coord);
                      }
                    }}
                    onClick={() => {
                      if (selection) handleZoneDropOrClick(coord);
                    }}
                    className={`rounded-lg border p-2 flex flex-col justify-between relative transition-colors ${zoneBg} ${
                      selection && (isValidBlockTarget || isValidStarTarget) ? 'cursor-pointer' : ''
                    }`}
                  >
                    {/* Top row: Zone State Label + Ball Badge */}
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="text-[#8CA397] font-medium truncate">
                        {lane === 0 ? 'Esq' : lane === 1 ? 'Cen' : 'Dir'}
                        {!humanHasBall && isBallHere ? ' · Pressão Rival' : ''}
                        {!humanHasBall && !isBallHere && zoneState?.isAdjacentToBall ? ' · Cerco' : ''}
                        {humanHasBall && zoneState?.isOpenSpace ? ' · Espaço Livre' : ''}
                        {humanHasBall && zoneState?.isHeavyZone ? ' · Zona Pesada' : ''}
                      </span>

                      {isBallHere && (
                        <span
                          data-testid="ball-indicator"
                          className={`px-1.5 py-0.5 rounded font-mono-num font-bold text-[10px] shrink-0 ${
                            humanHasBall ? 'bg-emerald-400 text-[#06130E]' : 'bg-rose-500 text-white'
                          }`}
                        >
                          BOLA
                        </span>
                      )}
                    </div>

                    {/* Middle: Player Tokens in Zone */}
                    <div className="my-1.5 flex flex-wrap items-center gap-1.5 content-center flex-1">
                      {/* Home Tokens */}
                      {homeInZone.map((piece) => (
                        <PlayerToken
                          key={piece.playerId}
                          piece={piece}
                          isSelected={selection?.type === 'STAR' && selection.playerId === piece.playerId}
                          onSelectStar={() => {
                            if (!piece.player.ability) return;
                            setSelection({
                              type: 'STAR',
                              playerId: piece.playerId,
                              playerName: piece.player.shortName,
                            });
                          }}
                          onDragStartStar={(e) => {
                            if (!piece.player.ability) return;
                            e.dataTransfer.setData('text/plain', `STAR:${piece.playerId}`);
                            setSelection({
                              type: 'STAR',
                              playerId: piece.playerId,
                              playerName: piece.player.shortName,
                            });
                          }}
                        />
                      ))}

                      {/* Away Tokens */}
                      {awayInZone.map((piece) => (
                        <div
                          key={piece.playerId}
                          title={`${piece.player.name} (${piece.block}) · Fôlego ${Math.round(piece.stamina)}%`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500/60 text-[10px] text-rose-100"
                        >
                          <span className="font-mono-num font-bold">{piece.block === 'GOLEIRO' ? 'GOL' : piece.block.slice(0, 3)}</span>
                          {piece.transitRemaining > 0.05 && (
                            <span className="font-mono-num text-[9px] text-rose-300">
                              →{piece.transitRemaining.toFixed(1)}s
                            </span>
                          )}
                        </div>
                      ))}

                      {/* Incoming Home Transit Ghost */}
                      {incomingHome.map((p) => (
                        <span
                          key={`in_${p.playerId}`}
                          className="text-[10px] font-mono-num text-amber-300 border border-dashed border-amber-400/60 px-1.5 py-0.5 rounded"
                        >
                          ⇢ {p.player.shortName} ({p.transitRemaining.toFixed(1)}s)
                        </span>
                      ))}
                    </div>

                    {/* Bottom: Zone Control / Pressure Bar + Encirclement or Progress */}
                    <div className="space-y-1">
                      {isBallHere && (
                        <div className="flex items-center gap-1.5 text-[10px] font-mono-num">
                          <span className={humanHasBall ? 'text-emerald-300' : 'text-amber-300'}>
                            {humanHasBall ? 'Prog.' : 'Cerco'}
                          </span>
                          <div className="flex-1 h-1.5 rounded-full bg-[#09140E] overflow-hidden">
                            <div
                              className={`h-full transition-all duration-150 ${
                                humanHasBall ? 'bg-emerald-400' : 'bg-amber-400'
                              }`}
                              style={{
                                width: `${Math.round(humanHasBall ? match.ballProgress : match.encirclementMeter)}%`,
                              }}
                            />
                          </div>
                          <span className="text-[#C5D6CC]">
                            {Math.round(humanHasBall ? match.ballProgress : match.encirclementMeter)}%
                          </span>
                        </div>
                      )}

                      <div className="flex items-center gap-1.5" title="Controle territorial da zona">
                        <span className="font-mono-num text-[9px] text-emerald-400">{zoneState?.homeCount ?? 0}</span>
                        <div className="flex-1 h-1 rounded-full bg-rose-500/45 overflow-hidden">
                          <div
                            className="h-full bg-emerald-400 transition-all duration-200"
                            style={{ width: `${pressurePct}%` }}
                          />
                        </div>
                        <span className="font-mono-num text-[9px] text-rose-300">{zoneState?.awayCount ?? 0}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          </div>

          {/* Clear Chance Visual Highlight Overlay (non-blocking, auto-clears) */}
          {match.activeChance && (
            <div
              role="status"
              className={`pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-20 px-5 py-3 rounded-xl border shadow-2xl text-center min-w-[290px] ${
                match.activeChance.outcome === 'GOL'
                  ? 'bg-emerald-950/95 border-emerald-400 text-emerald-100'
                  : 'bg-[#111C17]/95 border-amber-400/70 text-[#EDF3EF]'
              }`}
            >
              <div className="font-display text-2xl font-extrabold tracking-wide leading-none">
                {match.activeChance.outcome === 'GOL'
                  ? 'GOL!'
                  : match.activeChance.outcome === 'TRAVE'
                    ? 'NA TRAVE!'
                    : match.activeChance.outcome === 'BLOQUEIO'
                      ? 'CHUTE BLOQUEADO!'
                      : 'DEFESA MILAGROSA!'}
              </div>
              <div className="text-xs mt-1 text-[#DCE7E1]">
                {match.activeChance.shooterName} vs {match.activeChance.goalkeeperName} ·{' '}
                {match.activeChance.triggerReason === 'SUPERIORIDADE'
                  ? 'Superioridade Numérica'
                  : match.activeChance.triggerReason === 'FALHA_IMPEDIMENTO'
                    ? 'Nas Costas da Linha'
                    : 'Duelo 1×1 Limpo'}
              </div>
              <div className="font-mono-num text-[11px] text-[#9EB3A7] mt-0.5">
                Ataque {match.activeChance.attackPower} vs Defesa {match.activeChance.defensePower}
              </div>
            </div>
          )}

          {/* Full-Time Banner */}
          {match.finished && (
            <div className="absolute inset-0 z-30 bg-black/75 rounded-xl flex items-center justify-center p-4">
              <div className="w-full max-w-md rounded-xl bg-[#121C18] border border-[#2A3F35] p-6 text-center space-y-4 shadow-2xl">
                <div className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                  Apito Final — 90&apos;
                </div>
                <div className="font-display text-4xl font-extrabold font-mono-num">
                  {homeClub.shortName} {match.homeScore} × {match.awayScore} {awayClub.shortName}
                </div>
                <div className="flex items-center justify-center gap-4 text-xs text-[#9EB3A7] font-mono-num">
                  <span>Posse {homePossPct}%</span>
                  <span>·</span>
                  <span>Chances {match.stats.homeChances}×{match.stats.awayChances}</span>
                  <span>·</span>
                  <span>Desarmes {match.stats.homeSteals}×{match.stats.awaySteals}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onFinishMatch(match)}
                  className="w-full py-3 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm transition-colors cursor-pointer"
                >
                  Ver Resumo da Rodada e Tabela
                </button>
              </div>
            </div>
          )}
        </div>

        {/* === UNIFIED BOTTOM TACTICAL DOCK === */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Block Drag Handles + Individual Star Quick-Select (5 cols) */}
          <div className="lg:col-span-5 rounded-xl bg-[#121C18] border border-[#25362E] p-3.5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#EDF3EF]">Arrastar Blocos Táticos</span>
              <span className="text-[11px] text-[#88A094]">Arraste p/ zona ou clique</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {BLOCK_META.map((b) => {
                const isSelected = selection?.type === 'BLOCK' && selection.block === b.id;
                const anchor = match.homeBlockTargets[b.id];
                return (
                  <button
                    key={b.id}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', `BLOCK:${b.id}`);
                      setSelection({ type: 'BLOCK', block: b.id });
                    }}
                    onClick={() =>
                      setSelection(isSelected ? null : { type: 'BLOCK', block: b.id })
                    }
                    className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-grab active:cursor-grabbing ${
                      isSelected
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                        : 'bg-[#0E1613] border-[#24362D] hover:border-emerald-500/60 text-[#DCE7E1]'
                    }`}
                  >
                    <div className="text-xs font-bold whitespace-nowrap">{b.short}</div>
                    <div className="text-[10px] text-[#88A094] truncate">
                      L{anchor.line + 1} · {LANE_LABELS[anchor.lane].slice(0, 3)}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Individual Star Players Strip */}
            <div className="pt-2 border-t border-[#1E2E26] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-amber-300">
                <span className="font-semibold flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  Craques com Arrasto Individual ({homeStars.length})
                </span>
                <span className="text-[#88A094]">Somente habilidades especiais</span>
              </div>

              {homeStars.length === 0 ? (
                <p className="text-[11px] text-[#738A7E]">
                  Nenhum craque com habilidade especial em campo (use arrasto por blocos).
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {homeStars.map((piece) => {
                    const isSelected = selection?.type === 'STAR' && selection.playerId === piece.playerId;
                    return (
                      <button
                        key={piece.playerId}
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', `STAR:${piece.playerId}`);
                          setSelection({
                            type: 'STAR',
                            playerId: piece.playerId,
                            playerName: piece.player.shortName,
                          });
                        }}
                        onClick={() =>
                          setSelection(
                            isSelected
                              ? null
                              : {
                                  type: 'STAR',
                                  playerId: piece.playerId,
                                  playerName: piece.player.shortName,
                                }
                          )
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-grab ${
                          isSelected
                            ? 'bg-amber-500/25 border-amber-300 text-amber-100'
                            : 'bg-[#17211B] border-amber-500/35 text-amber-200 hover:border-amber-400'
                        }`}
                      >
                        <AbilityIcon ability={piece.player.ability!} size={13} />
                        <span className="font-semibold whitespace-nowrap">{piece.player.shortName}</span>
                        <span className="font-mono-num text-[10px] text-[#9EB3A7]">
                          {Math.round(piece.stamina)}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 3 Sideline Shouts in Cooldown (4 cols) */}
          <div className="lg:col-span-4 rounded-xl bg-[#121C18] border border-[#25362E] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#EDF3EF] flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5 text-emerald-400" />
                Gritos da Beira do Campo
              </span>
              <span className="text-[11px] text-[#88A094]">Cooldown</span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  { id: 'INVERSAO' as ShoutId, icon: ArrowLeftRight, needsBall: true, needsNoBall: false },
                  { id: 'PRESSAO_POS_PERDA' as ShoutId, icon: Flame, needsBall: false, needsNoBall: false },
                  { id: 'LINHA_IMPEDIMENTO' as ShoutId, icon: ShieldAlert, needsBall: false, needsNoBall: true },
                ] as const
              ).map(({ id, icon: Icon, needsBall, needsNoBall }) => {
                const s = match.shouts[id];
                const onCd = s.cooldownRemaining > 0;
                const wrongPhase = (needsBall && !humanHasBall) || (needsNoBall && humanHasBall);
                const disabled = onCd || wrongPhase || match.finished;

                return (
                  <button
                    key={id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleShoutClick(id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                      s.activeRemaining > 0
                        ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                        : disabled
                          ? 'bg-[#0D1512] border-[#1B2822] text-[#5B7066] cursor-not-allowed'
                          : 'bg-[#15231D] hover:bg-[#1C2F27] border-[#2C4439] text-[#EDF3EF] cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${disabled ? 'text-[#4E6359]' : 'text-emerald-400'}`} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{s.name}</div>
                        <div className="text-[10px] text-[#88A094] truncate">{s.description}</div>
                      </div>
                    </div>
                    <span className="font-mono-num text-xs font-bold shrink-0">
                      {s.activeRemaining > 0
                        ? `Ativo ${s.activeRemaining.toFixed(0)}s`
                        : onCd
                          ? `${Math.ceil(s.cooldownRemaining)}s`
                          : wrongPhase
                            ? needsBall
                              ? 'Com bola'
                              : 'Sem bola'
                            : 'Pronto'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Concise Tactical Log (3 cols) */}
          <div className="lg:col-span-3 rounded-xl bg-[#121C18] border border-[#25362E] p-3.5 flex flex-col">
            <div className="text-xs font-semibold text-[#C5D6CC] mb-2">Lance a Lance Territorial</div>
            <div className="space-y-1.5 max-h-[152px] overflow-y-auto pr-1">
              {match.events.slice(0, 8).map((ev) => (
                <div
                  key={ev.id}
                  className={`text-[11px] leading-snug ${
                    ev.type === 'GOAL'
                      ? 'text-emerald-300 font-bold'
                      : ev.type === 'CHANCE'
                        ? 'text-amber-300 font-medium'
                        : ev.type === 'STEAL'
                          ? 'text-emerald-400'
                          : 'text-[#9EB3A7]'
                  }`}
                >
                  <span className="font-mono-num text-[#6F8B7D] mr-1.5">{ev.minute}&apos;</span>
                  {ev.text}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* === SUBSTITUTIONS DRAWER MODAL === */}
      {subsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Substituições da Partida"
          className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl rounded-xl bg-[#121C18] border border-[#2A3F35] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#22332B] flex items-center justify-between">
              <div>
                <h2 className="font-display text-2xl font-bold">
                  Substituições ({match.homeSubsUsed}/{match.maxSubs} usadas)
                </h2>
                <p className="text-xs text-[#8CA397]">
                  Selecione quem sai (ordenado pelo menor fôlego) e depois escolha um reserva.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar substituições"
                onClick={() => setSubsOpen(false)}
                className="p-2 rounded-lg bg-[#182620] hover:bg-[#22342C] text-[#C5D6CC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* On-pitch players */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-rose-300">1. Quem sai de campo</div>
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {[...homePieces]
                    .sort((a, b) => a.stamina - b.stamina)
                    .map((p) => (
                      <button
                        key={p.playerId}
                        type="button"
                        disabled={match.homeSubsUsed >= match.maxSubs}
                        onClick={() => setSubOutId(p.playerId)}
                        className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between text-xs cursor-pointer ${
                          subOutId === p.playerId
                            ? 'bg-rose-500/20 border-rose-400 text-rose-100'
                            : 'bg-[#0E1613] border-[#22332B] text-[#DCE7E1] hover:border-[#3A5448]'
                        }`}
                      >
                        <span className="truncate font-medium">
                          {p.player.shortName} ({p.block})
                        </span>
                        <span
                          className={`font-mono-num font-bold ${
                            p.stamina < 55 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {Math.round(p.stamina)}%
                        </span>
                      </button>
                    ))}
                </div>
              </div>

              {/* Bench */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-emerald-300">2. Quem entra do banco</div>
                {match.homeBench.length === 0 ? (
                  <p className="text-xs text-[#88A094] py-4">Todos os reservas já entraram em campo.</p>
                ) : (
                  <div className="space-y-2">
                    {match.homeBench.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        disabled={!subOutId || match.homeSubsUsed >= match.maxSubs}
                        onClick={() => handleConfirmSub(b.id)}
                        className={`w-full text-left px-3 py-2.5 rounded-lg border flex items-center justify-between text-xs transition-colors ${
                          subOutId && match.homeSubsUsed < match.maxSubs
                            ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/60 text-[#EDF3EF] cursor-pointer'
                            : 'bg-[#0E1613] border-[#1E2E26] text-[#6D8579] cursor-not-allowed'
                        }`}
                      >
                        <div>
                          <div className="font-semibold flex items-center gap-1.5">
                            {b.name}
                            {b.ability && <AbilityIcon ability={b.ability} size={13} />}
                          </div>
                          <div className="text-[10px] text-[#8CA397]">
                            {b.roleLabel} · OVR {b.overall} · VEL {b.attributes.velocidade}
                          </div>
                        </div>
                        <span className="font-mono-num font-bold text-emerald-400">
                          {Math.round(b.stamina)}%
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface PlayerTokenProps {
  piece: MatchPiece;
  isSelected: boolean;
  onSelectStar: () => void;
  onDragStartStar: (e: React.DragEvent) => void;
}

const PlayerToken: React.FC<PlayerTokenProps> = ({
  piece,
  isSelected,
  onSelectStar,
  onDragStartStar,
}) => {
  const isStar = Boolean(piece.player.ability);
  const inTransit = piece.transitRemaining > 0.05;
  const tired = piece.stamina < 55;

  if (isStar) {
    return (
      <button
        type="button"
        draggable
        onDragStart={onDragStartStar}
        onClick={(e) => {
          e.stopPropagation();
          onSelectStar();
        }}
        title={`${piece.player.name} (${SPECIAL_ABILITIES[piece.player.ability!].name}) · Arraste individualmente · Fôlego ${Math.round(piece.stamina)}%`}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold max-w-full transition-colors cursor-grab active:cursor-grabbing ${
          isSelected
            ? 'bg-amber-400 text-[#0B1210] border-amber-200'
            : 'bg-amber-500/20 border-amber-400/80 text-amber-100 hover:bg-amber-500/35'
        }`}
      >
        <AbilityIcon ability={piece.player.ability!} size={11} />
        <span className="truncate max-w-[68px]">{piece.player.shortName}</span>
        {inTransit ? (
          <span className="font-mono-num text-[9px] text-amber-200">→{piece.transitRemaining.toFixed(1)}s</span>
        ) : (
          <span className={`font-mono-num text-[9px] ${tired ? 'text-rose-300' : 'text-emerald-300'}`}>
            {Math.round(piece.stamina)}%
          </span>
        )}
      </button>
    );
  }

  return (
    <div
      title={`${piece.player.name} (${piece.block}) · Fôlego ${Math.round(piece.stamina)}%`}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] ${
        piece.block === 'GOLEIRO'
          ? 'bg-sky-950/80 border-sky-400/50 text-sky-200'
          : 'bg-emerald-950/90 border-emerald-500/60 text-emerald-100'
      }`}
    >
      <span className="font-mono-num font-bold">{piece.block === 'GOLEIRO' ? 'GOL' : piece.block.slice(0, 3)}</span>
      {inTransit ? (
        <span className="font-mono-num text-[9px] text-amber-300">→{piece.transitRemaining.toFixed(1)}s</span>
      ) : (
        <span className={`font-mono-num text-[9px] ${tired ? 'text-amber-300' : 'text-emerald-300/80'}`}>
          {Math.round(piece.stamina)}%
        </span>
      )}
    </div>
  );
};
