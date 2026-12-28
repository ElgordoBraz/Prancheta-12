import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Brain, Play, RefreshCw, RotateCcw, Zap } from 'lucide-react';
import { FORMATION_LIST, movePlayerFormationPos } from './formations';
import { countSavedMemoryItems } from './persistence';
import {
  canvasToPitch,
  computePitchTransform,
  findHomePlayerAtPoint,
  PitchTransform,
  renderPitch,
} from './pitchRenderer';
import { getKickoffPositionForPlayer } from './teams';
import {
  FormationId,
  PITCH_MID_X,
  PITCH_MID_Y,
  SandboxMatchState,
  SandboxPlayer,
  Vec2,
} from './types';

function toFormationDisplayState(match: SandboxMatchState): SandboxMatchState {
  return {
    ...match,
    players: match.players.map((p) => ({
      ...p,
      pos: p.side === 'HOME' ? { ...p.tacticalHomePos } : getKickoffPositionForPlayer(p),
      vel: { x: 0, y: 0 },
    })),
    ball: {
      ...match.ball,
      carrierId: null,
      pos: { x: PITCH_MID_X, y: PITCH_MID_Y },
      vel: { x: 0, y: 0 },
      trail: [],
    },
  };
}

export interface PreMatchSetupProps {
  match: SandboxMatchState;
  onSelectFormation: (formationId: FormationId) => void;
  onUpdateMatch: (next: SandboxMatchState) => void;
  onSwapPlayers: (starterId: string, benchId: string) => void;
  onSelectFreeKickTaker: (playerNumber: number) => void;
  onCycleOpponent: () => void;
  onResetCycle: () => void;
  onStartMatch: () => void;
}

function AttrChip({
  label,
  value,
  highlight,
}: {
  label: string;
  value: number;
  highlight?: boolean;
}) {
  const color = highlight
    ? 'text-amber-300'
    : value >= 82
      ? 'text-emerald-300'
      : value >= 65
        ? 'text-[#D6E5DD]'
        : 'text-rose-300';
  return (
    <span className="inline-flex items-center gap-0.5 text-[9.5px] font-mono-num">
      <span className="text-[#6F8D7E]">{label}</span>
      <strong className={color}>{value}</strong>
    </span>
  );
}

export const PreMatchSetup: React.FC<PreMatchSetupProps> = ({
  match,
  onSelectFormation,
  onUpdateMatch,
  onSwapPlayers,
  onSelectFreeKickTaker,
  onCycleOpponent,
  onResetCycle,
  onStartMatch,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const transformRef = useRef<PitchTransform>(computePitchTransform(700, 460));
  const stateRef = useRef(match);
  stateRef.current = match;

  const [dragNum, setDragNum] = useState<number | null>(null);
  const [hoveredNum, setHoveredNum] = useState<number | null>(null);
  const [selectedBenchId, setSelectedBenchId] = useState<string | null>(null);
  const [selectedStarterId, setSelectedStarterId] = useState<string | null>(null);

  const dragNumRef = useRef<number | null>(null);
  const hoverRef = useRef<number | null>(null);
  dragNumRef.current = dragNum;
  hoverRef.current = hoveredNum;

  const homeStarters = match.players.filter((p) => p.side === 'HOME');
  const avgOvr = Math.round(
    homeStarters.reduce((acc, p) => acc + p.overall, 0) / Math.max(1, homeStarters.length)
  );
  const fkCandidates = [...homeStarters]
    .filter((p) => p.role !== 'GK')
    .sort((a, b) => b.attributes.freeKick - a.attributes.freeKick);
  const savedMemoryCount = countSavedMemoryItems(match);
  const lastMatch =
    match.matchHistory.length > 0
      ? match.matchHistory[match.matchHistory.length - 1]
      : null;

  useEffect(() => {
    let rafId = 0;

    const resize = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(300, Math.floor(rect.width));
      const cssH = Math.max(220, Math.floor(rect.height));
      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr);
        canvas.height = Math.floor(cssH * dpr);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
      }
      transformRef.current = computePitchTransform(cssW, cssH);
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (containerRef.current) ro.observe(containerRef.current);

    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderPitch(
            ctx,
            canvas.width / dpr,
            canvas.height / dpr,
            toFormationDisplayState(stateRef.current),
            transformRef.current,
            {
              showTacticalIQ: false,
              showShortNames: true,
              hoveredPlayerNumber: hoverRef.current,
              selectedPlayerNumber: dragNumRef.current,
              dragPreview: null,
              interactionMode: 'FORMATION',
              formationDragNum: dragNumRef.current,
              nowMs: now,
            }
          );
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Vec2 => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cp = getCanvasPoint(e);
    const hit = findHomePlayerAtPoint(
      toFormationDisplayState(stateRef.current).players,
      cp,
      transformRef.current
    );
    if (!hit || hit.role === 'GK') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragNum(hit.number);
    setSelectedStarterId(hit.id);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cp = getCanvasPoint(e);
    if (dragNumRef.current !== null) {
      const pp = canvasToPitch(cp, transformRef.current);
      const next = movePlayerFormationPos(stateRef.current, dragNumRef.current, pp);
      stateRef.current = next;
      onUpdateMatch(next);
      return;
    }
    const hit = findHomePlayerAtPoint(
      toFormationDisplayState(stateRef.current).players,
      cp,
      transformRef.current
    );
    setHoveredNum(hit?.number ?? null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragNumRef.current !== null && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragNum(null);
  };

  const handleStarterClick = (player: SandboxPlayer) => {
    if (selectedBenchId) {
      onSwapPlayers(player.id, selectedBenchId);
      setSelectedBenchId(null);
      setSelectedStarterId(null);
      return;
    }
    setSelectedStarterId((prev) => (prev === player.id ? null : player.id));
  };

  const handleBenchClick = (benchPlayer: SandboxPlayer) => {
    if (selectedStarterId) {
      onSwapPlayers(selectedStarterId, benchPlayer.id);
      setSelectedStarterId(null);
      setSelectedBenchId(null);
      return;
    }
    setSelectedBenchId((prev) => (prev === benchPlayer.id ? null : benchPlayer.id));
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B1210] text-[#EDF3EF] flex flex-col select-none">
      {/* Header Tela 1 */}
      <header className="h-[58px] shrink-0 border-b border-[#1D2E26] bg-[#0D1613] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-wide leading-none text-emerald-400">
              PRANCHETA 12
            </h1>
            <div className="text-[10.5px] text-[#8DA89A]">
              Escalação, Formação (PES) e Bola Parada · Elenco OVR{' '}
              <strong className="text-[#EDF3EF] font-mono-num">{avgOvr}</strong>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Seletor de batedor oficial de faltas/pênaltis */}
          <label className="hidden md:flex items-center gap-2 text-[11px] text-[#9CB5A8] bg-[#08100C] border border-[#22352C] rounded-lg px-2.5 py-1">
            <Zap className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>Batedor:</span>
            <select
              value={match.freeKickTakerNumber}
              onChange={(e) => onSelectFreeKickTaker(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-amber-200 focus:outline-none cursor-pointer"
            >
              {fkCandidates.map((p) => (
                <option key={p.id} value={p.number} className="bg-[#0D1613] text-[#EDF3EF]">
                  #{p.number} {p.shortName} (FLT {p.attributes.freeKick})
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            data-testid="start-match-btn"
            onClick={onStartMatch}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-display text-xl font-extrabold tracking-wide shadow-lg shadow-emerald-950/60 transition-transform hover:scale-[1.03] cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            {match.hasStarted && !match.finished ? 'Voltar pro Jogo' : 'Iniciar Partida (2 min)'}
          </button>
        </div>
      </header>

      {/* Conteúdo principal: 2 colunas */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Coluna Esquerda: Adversário + Formações + Prancheta PES */}
        <section className="flex-1 min-w-0 min-h-[280px] flex flex-col border-b lg:border-b-0 lg:border-r border-[#1D2E26]">
          {/* Barra do Próximo Adversário + Memória do Clube */}
          <div className="shrink-0 px-3 py-1.5 bg-[#0C1713] border-b border-[#1A2C23] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-[#14251E] border border-[#244033] text-emerald-300 shrink-0">
                Jogo #{match.matchNumber}
              </span>
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: match.opponent.jerseyPrimary }}
                aria-hidden="true"
              />
              <span className="text-xs font-bold text-[#EDF3EF] truncate">
                {match.opponent.name}
              </span>
              <span className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-black/40 border border-white/15 text-[#F1F5F9] shrink-0">
                {match.opponent.formation}
              </span>
              <span
                title={match.opponent.scoutingNote}
                className="hidden xl:inline text-[10.5px] text-[#9BB5A8] truncate"
              >
                · {match.opponent.styleTitle}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {(savedMemoryCount > 0 || lastMatch) && (
                <div
                  data-testid="club-memory-badge"
                  title="Táticas, escalação e aprendizados salvos automaticamente entre partidas"
                  className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-sky-950/75 border border-sky-400/40 text-[10px] text-sky-200 font-medium"
                >
                  <Brain className="w-3 h-3 shrink-0" />
                  <span>
                    Memória: {savedMemoryCount}
                    {lastMatch ? ` · Últ.: ${lastMatch.homeScore}×${lastMatch.awayScore}` : ''}
                  </span>
                </div>
              )}

              <button
                type="button"
                data-testid="cycle-opponent-btn"
                onClick={onCycleOpponent}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#12221B] hover:bg-[#1A3127] border border-[#2A4638] text-[10.5px] font-semibold text-[#D6E5DD] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Trocar Rival
              </button>

              {(savedMemoryCount > 0 || lastMatch || match.matchNumber > 1) && (
                <button
                  type="button"
                  onClick={onResetCycle}
                  title="Apagar memória salva e reiniciar do Jogo #1"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#181616] hover:bg-rose-950/60 border border-[#342828] hover:border-rose-400/50 text-[10px] text-[#B8A5A5] hover:text-rose-200 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden md:inline">Resetar</span>
                </button>
              )}
            </div>
          </div>

          <div className="shrink-0 px-3 py-1.5 bg-[#0A1410] border-b border-[#1A2C23] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 mr-1">
                Esquema:
              </span>
              {FORMATION_LIST.map((fid) => (
                <button
                  key={fid}
                  type="button"
                  onClick={() => onSelectFormation(fid)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono-num font-bold border transition-colors cursor-pointer ${
                    match.homeFormation === fid
                      ? 'bg-emerald-500 text-[#06130E] border-emerald-300'
                      : 'bg-[#0F1E17] border-[#253D32] text-[#B8CCC1] hover:text-white'
                  }`}
                >
                  {fid}
                </button>
              ))}
            </div>
            <span className="text-[10px] text-[#8DA89A]">
              Arraste os botões no campo para mudar a posição (ex.: <strong className="text-emerald-300">ME → SA</strong>)
            </span>
          </div>

          <div ref={containerRef} className="relative flex-1 min-h-0 bg-[#0B1210]">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={() => setDragNum(null)}
              onPointerLeave={() => {
                if (dragNumRef.current === null) setHoveredNum(null);
              }}
              className={`block w-full h-full touch-none ${
                dragNum !== null ? 'cursor-grabbing' : hoveredNum !== null ? 'cursor-grab' : 'cursor-default'
              }`}
            />
          </div>
        </section>

        {/* Coluna Direita: 11 Titulares + 5 Reservas com OVR e atributos */}
        <aside className="w-full lg:w-[440px] xl:w-[470px] shrink-0 bg-[#0D1613] flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* Aviso de troca */}
            {(selectedBenchId || selectedStarterId) && (
              <div className="px-3 py-1.5 rounded-lg bg-sky-950/75 border border-sky-400/50 text-[11px] text-sky-200 flex items-center gap-2">
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {selectedBenchId
                    ? 'Agora clique em um Titular abaixo para fazer a troca.'
                    : 'Clique em um jogador do Banco para trocar com este Titular.'}
                </span>
              </div>
            )}

            {/* Titulares */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 px-1">
                <span>Titulares ({homeStarters.length})</span>
                <span className="text-[#789687] font-normal normal-case">
                  ⚡ especialista de falta
                </span>
              </div>

              <div className="space-y-1">
                {homeStarters.map((p) => {
                  const isSelected = selectedStarterId === p.id;
                  const isFkTaker = match.freeKickTakerNumber === p.number;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleStarterClick(p)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-500/20 border-emerald-400'
                          : 'bg-[#09120E] border-[#1E3128] hover:border-[#325243]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-emerald-500 text-[#06130E] font-display font-extrabold text-xs inline-flex items-center justify-center shrink-0">
                            {p.number}
                          </span>
                          <span className="text-[11.5px] font-semibold text-[#EDF3EF] truncate">
                            {p.name}
                          </span>
                          <span className="text-[9.5px] font-mono-num px-1.5 py-0.5 rounded bg-[#14251E] text-emerald-200 shrink-0">
                            {p.role}
                          </span>
                          {p.attributes.freeKick >= 85 && (
                            <span title="Especialista em falta" className="text-[10px] text-amber-300 shrink-0">
                              ⚡
                            </span>
                          )}
                          {isFkTaker && (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold shrink-0">
                              COB
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-500/40 text-emerald-300 shrink-0">
                          {p.overall}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 mt-1 flex-wrap pl-7">
                        <AttrChip label="VEL" value={p.attributes.speed} />
                        <AttrChip label="PAS" value={p.attributes.passing} />
                        <AttrChip label="FIN" value={p.attributes.shooting} />
                        <AttrChip label="DEF" value={p.attributes.defending} />
                        <AttrChip label="AGR" value={p.attributes.aggression} />
                        <AttrChip label="FLT" value={p.attributes.freeKick} highlight={p.attributes.freeKick >= 85} />
                        <AttrChip label="QI" value={p.attributes.tacticalIQ} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Banco de Reservas */}
            <div className="space-y-1.5 pt-1 border-t border-[#1D3027]">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-sky-300 px-1">
                Banco de Reservas ({match.bench.length})
              </div>
              <div className="space-y-1">
                {match.bench.map((p) => {
                  const isSelected = selectedBenchId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-testid={`bench-player-${p.number}`}
                      onClick={() => handleBenchClick(p)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-sky-500/20 border-sky-400'
                          : 'bg-[#0A1311] border-[#1F342F] hover:border-sky-400/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-sky-500/25 border border-sky-400/60 text-sky-100 font-display font-extrabold text-xs inline-flex items-center justify-center shrink-0">
                            {p.number}
                          </span>
                          <span className="text-[11.5px] font-semibold text-[#E2ECE7] truncate">
                            {p.name}
                          </span>
                          <span className="text-[9.5px] font-mono-num px-1.5 py-0.5 rounded bg-[#132220] text-sky-200 shrink-0">
                            {p.role}
                          </span>
                          {p.attributes.freeKick >= 85 && (
                            <span title="Especialista em falta" className="text-[10px] text-amber-300 shrink-0">
                              ⚡
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono-num font-bold px-1.5 py-0.5 rounded bg-sky-950/90 border border-sky-500/40 text-sky-200 shrink-0">
                          {p.overall}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 mt-1 flex-wrap pl-7">
                        <AttrChip label="VEL" value={p.attributes.speed} />
                        <AttrChip label="PAS" value={p.attributes.passing} />
                        <AttrChip label="FIN" value={p.attributes.shooting} />
                        <AttrChip label="DEF" value={p.attributes.defending} />
                        <AttrChip label="AGR" value={p.attributes.aggression} />
                        <AttrChip label="FLT" value={p.attributes.freeKick} highlight={p.attributes.freeKick >= 85} />
                        <AttrChip label="QI" value={p.attributes.tacticalIQ} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
