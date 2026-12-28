import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Eraser,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundFx } from '../engine/soundFx';
import { createSandboxMatch, stepSandboxMatch } from './matchSimulation';
import {
  canvasToPitch,
  computePitchTransform,
  DragPreview,
  findHomePlayerAtPoint,
  PitchTransform,
  renderPitch,
} from './pitchRenderer';
import {
  applyTacticalCommand,
  clearPlayerInstructions,
  flushQueuedCommands,
  inferCommandFromDrag,
  INTENT_LABELS,
  STATUS_LABELS,
} from './tacticalCommands';
import { SandboxMatchState, Vec2 } from './types';

function formatClock(remainingSec: number): string {
  const clamped = Math.max(0, Math.ceil(remainingSec));
  const min = Math.floor(clamped / 60);
  const sec = clamped % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const SandboxArena: React.FC = () => {
  const [match, setMatch] = useState<SandboxMatchState>(() => createSandboxMatch());
  const [showTacticalIQ, setShowTacticalIQ] = useState(true);
  const [muted, setMuted] = useState(false);
  const [hoveredNum, setHoveredNum] = useState<number | null>(null);
  const [selectedNum, setSelectedNum] = useState<number | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const transformRef = useRef<PitchTransform>(computePitchTransform(1000, 600));
  const stateRef = useRef<SandboxMatchState>(match);
  const dragRef = useRef<DragPreview | null>(null);
  const hoveredRef = useRef<number | null>(null);
  const selectedRef = useRef<number | null>(null);
  const showIQRef = useRef<boolean>(showTacticalIQ);
  const prevScoreRef = useRef({ home: 0, away: 0 });
  const lastEventSoundRef = useRef<string>('');

  stateRef.current = match;
  dragRef.current = dragPreview;
  hoveredRef.current = hoveredNum;
  selectedRef.current = selectedNum;
  showIQRef.current = showTacticalIQ;

  // Espelha estado da partida em data-state para acessibilidade/inspeção
  useEffect(() => {
    if (match.finished) {
      document.body.dataset.state = 'gameover';
    } else if (match.paused) {
      document.body.dataset.state = match.hasStarted ? 'paused' : 'ready';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [match.finished, match.paused, match.hasStarted]);

  // Sons sutis de eventos da partida
  useEffect(() => {
    if (
      match.homeScore !== prevScoreRef.current.home ||
      match.awayScore !== prevScoreRef.current.away
    ) {
      soundFx.playGoal();
      prevScoreRef.current = { home: match.homeScore, away: match.awayScore };
      return;
    }
    if (match.lastEvent) {
      const key = `${match.lastEvent.type}_${match.lastEvent.side}_${Math.floor(match.elapsedSec * 5)}`;
      if (key !== lastEventSoundRef.current && match.lastEvent.timer > 0.25) {
        lastEventSoundRef.current = key;
        if (match.lastEvent.type === 'SHOT' || match.lastEvent.type === 'PASS') {
          soundFx.playKick();
        } else if (match.lastEvent.type === 'SAVE') {
          soundFx.playSave();
        } else if (match.lastEvent.type === 'STEAL') {
          soundFx.playSteal();
        }
      }
    }
  }, [match.homeScore, match.awayScore, match.lastEvent, match.elapsedSec]);

  const playOutcomeSound = useCallback((outcome: string) => {
    if (outcome === 'LEARNED') soundFx.playAccept();
    else if (outcome === 'PARTIAL' || outcome === 'QUEUED') soundFx.playTacticalMove();
    else if (outcome === 'CONFUSED') soundFx.playReject();
  }, []);

  const handleTogglePlay = useCallback(() => {
    setMatch((prev) => {
      if (prev.finished) return prev;
      if (prev.paused) {
        const flushed = flushQueuedCommands(prev);
        if (flushed.delivered.length > 0) {
          const hasLearned = flushed.delivered.some((d) => d.outcome === 'LEARNED');
          const hasConfused = flushed.delivered.some((d) => d.outcome === 'CONFUSED');
          if (hasLearned) soundFx.playAccept();
          else if (hasConfused) soundFx.playReject();
          else soundFx.playTacticalMove();
        }
        if (!prev.hasStarted) {
          soundFx.playWhistle();
        }
        return { ...flushed.state, paused: false, hasStarted: true };
      }
      return { ...prev, paused: true };
    });
  }, []);

  const handleRestart = useCallback(() => {
    prevScoreRef.current = { home: 0, away: 0 };
    lastEventSoundRef.current = '';
    setDragPreview(null);
    setSelectedNum(null);
    setMatch(createSandboxMatch());
  }, []);

  const handleCycleSpeed = useCallback((speed: 0.5 | 1 | 2) => {
    setMatch((prev) => ({ ...prev, speedMultiplier: speed }));
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundFx.muted = next;
      return next;
    });
  }, []);

  const handleForgetPlayer = useCallback((playerNumber: number) => {
    setMatch((prev) => clearPlayerInstructions(prev, playerNumber));
    soundFx.playTacticalMove();
  }, []);

  // Atalhos de teclado: Espaço (Play/Pausa), R (Reiniciar), Esc (cancelar arrasto)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        handleRestart();
      } else if (e.key === 'Escape') {
        setDragPreview(null);
        setSelectedNum(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleRestart]);

  // Loop de simulação + renderização Canvas em 60 FPS
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let uiSyncAccum = 0;

    const resizeCanvas = () => {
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

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    if (containerRef.current) ro.observe(containerRef.current);

    const frame = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const cur = stateRef.current;
      if (!cur.paused && !cur.finished) {
        const next = stepSandboxMatch(cur, rawDt);
        stateRef.current = next;
        uiSyncAccum += rawDt;

        // Dispara apito final exatamente ao encerrar
        if (next.finished && !cur.finished) {
          soundFx.playWhistle();
          setMatch(next);
          uiSyncAccum = 0;
        } else if (uiSyncAccum >= 0.08) {
          // Atualiza HUD React ~12.5 Hz mantendo o canvas em 60 FPS
          setMatch(next);
          uiSyncAccum = 0;
        }
      }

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
            stateRef.current,
            transformRef.current,
            {
              showTacticalIQ: showIQRef.current,
              hoveredPlayerNumber: hoveredRef.current,
              selectedPlayerNumber: selectedRef.current,
              dragPreview: dragRef.current,
              nowMs: now,
            }
          );
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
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
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (stateRef.current.finished) return;

    const cp = getCanvasPoint(e);
    const hit = findHomePlayerAtPoint(stateRef.current.players, cp, transformRef.current);
    if (!hit) {
      setSelectedNum(null);
      return;
    }

    setSelectedNum(hit.number);
    if (hit.number === 1) return; // Goleiro apenas selecionável para ver atributos

    e.currentTarget.setPointerCapture(e.pointerId);
    const pp = canvasToPitch(cp, transformRef.current);
    setDragPreview({
      playerNumber: hit.number,
      origin: { ...hit.pos },
      target: pp,
      intent: null,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cp = getCanvasPoint(e);
    const activeDrag = dragRef.current;

    if (activeDrag) {
      const pp = canvasToPitch(cp, transformRef.current);
      const previewCmd = inferCommandFromDrag(stateRef.current, activeDrag.playerNumber, pp);
      setDragPreview({
        ...activeDrag,
        target: previewCmd ? previewCmd.targetPoint : pp,
        intent: previewCmd?.intent ?? null,
      });
      return;
    }

    const hit = findHomePlayerAtPoint(stateRef.current.players, cp, transformRef.current);
    setHoveredNum(hit?.number ?? null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const activeDrag = dragRef.current;
    if (!activeDrag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const cp = getCanvasPoint(e);
    const pp = canvasToPitch(cp, transformRef.current);
    const cmd = inferCommandFromDrag(stateRef.current, activeDrag.playerNumber, pp);
    setDragPreview(null);

    if (cmd) {
      const result = applyTacticalCommand(stateRef.current, cmd);
      stateRef.current = result.state;
      setMatch(result.state);
      playOutcomeSound(result.outcome);
    }
  };

  const handlePointerCancel = () => {
    setDragPreview(null);
  };

  const totalPoss = Math.max(
    0.01,
    match.stats.homePossessionSec + match.stats.awayPossessionSec
  );
  const homePossPct = Math.round((match.stats.homePossessionSec / totalPoss) * 100);

  const inspectedNumber = dragPreview?.playerNumber ?? hoveredNum ?? selectedNum;
  const inspectedPlayer = inspectedNumber
    ? match.players.find((p) => p.side === 'HOME' && p.number === inspectedNumber) ?? null
    : null;
  const inspectedTopInstr = inspectedPlayer?.learnedInstructions[0] ?? null;

  const queuedCount = match.players.filter(
    (p) => p.side === 'HOME' && p.queuedCommand !== null
  ).length;

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B1210] text-[#EDF3EF] flex flex-col select-none">
      {/* === BARRA SUPERIOR MÍNIMA === */}
      <header className="h-[54px] shrink-0 border-b border-[#1D2E26] bg-[#0D1613] px-3 md:px-5 flex items-center justify-between gap-2">
        {/* Placar + Relógio */}
        <div className="flex items-center gap-2.5 md:gap-3.5">
          <div className="flex items-center gap-2 px-3 py-1 rounded-lg bg-[#08100C] border border-[#22352C]">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-wide text-emerald-200 hidden sm:inline">
              VOCÊ
            </span>
            <span
              data-testid="home-score"
              className="font-display text-2xl font-extrabold font-mono-num text-emerald-400 leading-none"
            >
              {match.homeScore}
            </span>
            <span className="text-[#4B6357] text-xs font-bold">×</span>
            <span
              data-testid="away-score"
              className="font-display text-2xl font-extrabold font-mono-num text-rose-400 leading-none"
            >
              {match.awayScore}
            </span>
            <span className="text-[11px] font-semibold tracking-wide text-rose-200 hidden sm:inline">
              RIVAL
            </span>
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden="true" />
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="match-clock"
              className="font-mono-num text-base font-bold text-[#EDF3EF]"
            >
              {formatClock(match.remainingSec)}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                match.finished
                  ? 'bg-zinc-900 border-zinc-600/50 text-zinc-300'
                  : match.paused
                    ? 'bg-amber-950/70 border-amber-400/45 text-amber-300'
                    : 'bg-emerald-950/70 border-emerald-400/45 text-emerald-300'
              }`}
            >
              {match.finished ? 'Fim' : match.paused ? 'Pausado' : 'Ao vivo'}
            </span>
          </div>
        </div>

        {/* Controles diretos */}
        <div className="flex items-center gap-1.5 md:gap-2">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={match.finished}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-[#06130E] text-xs font-bold transition-colors cursor-pointer"
          >
            {match.paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
            <span className="hidden sm:inline">{match.paused ? 'Play' : 'Pausar'}</span>
            <kbd className="hidden md:inline text-[10px] px-1 rounded bg-black/20 font-mono-num">
              Espaço
            </kbd>
          </button>

          <div className="hidden sm:flex items-center rounded-lg bg-[#09110D] border border-[#22352C] p-0.5">
            {([0.5, 1, 2] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => handleCycleSpeed(spd)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono-num font-semibold transition-colors cursor-pointer ${
                  match.speedMultiplier === spd
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : 'text-[#87A195] hover:text-[#EDF3EF]'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowTacticalIQ((v) => !v)}
            title="Mostrar/ocultar QI Tático nos botões"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
              showTacticalIQ
                ? 'bg-emerald-950/60 border-emerald-500/45 text-emerald-200'
                : 'bg-[#09110D] border-[#22352C] text-[#87A195] hover:text-[#EDF3EF]'
            }`}
          >
            <Brain className="w-3.5 h-3.5" />
            <span className="hidden md:inline">QI</span>
          </button>

          <button
            type="button"
            onClick={handleRestart}
            title="Reiniciar partida (R)"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#09110D] border border-[#22352C] text-[#B7CABF] hover:text-[#EDF3EF] text-xs font-semibold transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Reiniciar</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Ativar som' : 'Silenciar'}
            className="p-1.5 rounded-lg bg-[#09110D] border border-[#22352C] text-[#B7CABF] hover:text-[#EDF3EF] transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* === CAMPO 2D CENTRAL === */}
      <main ref={containerRef} className="relative flex-1 min-h-0 w-full bg-[#0B1210]">
        <canvas
          ref={canvasRef}
          data-testid="sandbox-pitch"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={() => {
            if (!dragRef.current) setHoveredNum(null);
          }}
          className={`block w-full h-full touch-none ${
            dragPreview ? 'cursor-grabbing' : hoveredNum ? 'cursor-grab' : 'cursor-default'
          }`}
        />

        {/* Pill inicial não-bloqueante no topo (não cobre botões centrais nem setas pré-kickoff) */}
        {!match.hasStarted && match.paused && !match.finished && (
          <div className="pointer-events-none absolute inset-x-0 top-3 flex flex-col items-center gap-1.5 z-10">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="pointer-events-auto inline-flex items-center gap-2 px-5 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-display text-xl font-extrabold tracking-wide shadow-2xl shadow-emerald-950/70 transition-transform hover:scale-105 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Dar Play (Espaço)
            </button>
            <div className="px-3.5 py-0.5 rounded-full bg-[#0B1210]/88 border border-[#2A4035] text-[11px] text-[#C4D6CC]">
              Arraste os botões verdes para dar instruções · ex.: puxe o <strong className="text-emerald-300">#11</strong> entre os zagueiros
            </div>
          </div>
        )}

        {/* Banner discreto de instrução enfileirada na pausa */}
        {match.hasStarted && match.paused && !match.finished && queuedCount > 0 && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-10 px-3.5 py-1.5 rounded-full bg-cyan-950/90 border border-cyan-400/55 text-cyan-200 text-xs font-semibold shadow-lg">
            {queuedCount} {queuedCount === 1 ? 'instrução planejada' : 'instruções planejadas'} · Dê Play para executar
          </div>
        )}

        {/* Banner de GOL */}
        {match.goalBanner && (
          <div
            role="status"
            className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 z-20 px-8 py-3 rounded-2xl border shadow-2xl text-center animate-pulse"
            style={{
              backgroundColor:
                match.goalBanner.side === 'HOME'
                  ? 'rgba(6, 78, 59, 0.94)'
                  : 'rgba(136, 19, 55, 0.94)',
              borderColor: match.goalBanner.side === 'HOME' ? '#34D399' : '#FB7185',
            }}
          >
            <div className="font-display text-4xl font-extrabold tracking-widest text-white leading-none">
              GOL!
            </div>
            <div className="text-xs font-semibold text-white/90 mt-1">
              {match.goalBanner.side === 'HOME' ? 'VOCÊ' : 'RIVAL'} · {match.homeScore} × {match.awayScore}
            </div>
          </div>
        )}

        {/* Fim de jogo (00:00) */}
        {match.finished && (
          <div className="absolute inset-0 z-30 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#101B16] border border-[#283F34] p-6 text-center space-y-4 shadow-2xl">
              <div className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                Fim de Jogo · 02:00
              </div>
              <div className="font-display text-5xl font-extrabold font-mono-num">
                <span className="text-emerald-400">{match.homeScore}</span>
                <span className="text-[#4E665A] mx-3">×</span>
                <span className="text-rose-400">{match.awayScore}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs font-mono-num pt-1">
                <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                  <div className="text-[10px] text-[#7F9A8D] uppercase">Posse</div>
                  <div className="text-sm font-bold text-[#EDF3EF]">{homePossPct}%</div>
                </div>
                <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                  <div className="text-[10px] text-[#7F9A8D] uppercase">Chutes</div>
                  <div className="text-sm font-bold text-[#EDF3EF]">
                    {match.stats.homeShots} × {match.stats.awayShots}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                  <div className="text-[10px] text-[#7F9A8D] uppercase">Aprendidos</div>
                  <div className="text-sm font-bold text-emerald-300">
                    {match.stats.patternsLearned}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRestart}
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-bold text-sm transition-colors cursor-pointer"
              >
                Jogar de Novo
              </button>
            </div>
          </div>
        )}
      </main>

      {/* === RODAPÉ CONTEXTUAL FINO === */}
      <footer className="h-[46px] shrink-0 border-t border-[#1D2E26] bg-[#0D1613] px-3 md:px-5 flex items-center justify-between gap-3 text-xs">
        {inspectedPlayer ? (
          <div className="flex items-center gap-2.5 md:gap-4 min-w-0">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500 text-[#06130E] font-display font-extrabold text-sm shrink-0">
              {inspectedPlayer.number}
            </span>
            <span className="font-mono-num text-[#B6CCC0] shrink-0">
              {inspectedPlayer.role}
            </span>
            <span className="text-[#3C5247] shrink-0">·</span>
            <span className="font-mono-num shrink-0">
              QI Tático{' '}
              <strong
                className={
                  inspectedPlayer.attributes.tacticalIQ >= 80
                    ? 'text-emerald-300'
                    : inspectedPlayer.attributes.tacticalIQ >= 50
                      ? 'text-amber-300'
                      : 'text-rose-300'
                }
              >
                {inspectedPlayer.attributes.tacticalIQ}
              </strong>
            </span>
            <span className="hidden sm:inline font-mono-num text-[#8CA699] shrink-0">
              Vel {inspectedPlayer.attributes.speed}
            </span>

            {inspectedTopInstr ? (
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[#3C5247] shrink-0">·</span>
                <span
                  className={`truncate font-semibold ${
                    inspectedTopInstr.status === 'LEARNED'
                      ? 'text-emerald-300'
                      : inspectedTopInstr.status === 'PARTIAL'
                        ? 'text-amber-300'
                        : 'text-rose-300'
                  }`}
                >
                  {INTENT_LABELS[inspectedTopInstr.intent]} ({inspectedTopInstr.comprehension}% —{' '}
                  {STATUS_LABELS[inspectedTopInstr.status]})
                </span>
                <button
                  type="button"
                  onClick={() => handleForgetPlayer(inspectedPlayer.number)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#15221C] hover:bg-[#1E3128] border border-[#2A4136] text-[11px] text-[#C2D4CB] shrink-0 cursor-pointer"
                >
                  <Eraser className="w-3 h-3" />
                  Esquecer
                </button>
              </div>
            ) : (
              <span className="text-[#789285] truncate">
                {inspectedPlayer.number === 1
                  ? 'Goleiro automático'
                  : 'Sem instrução memorizada — arraste para ensinar'}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[#8BA598] truncate">
            <span>
              Clique e arraste um botão verde (ao vivo ou pausado) para mandar correr.
            </span>
            <span className="hidden md:inline text-[#617B6E]">
              · Dica: #11 (QI 32) precisa repetir · #7 (QI 90) pega de primeira.
            </span>
          </div>
        )}

        <div className="flex items-center gap-3 font-mono-num text-[11px] text-[#8CA699] shrink-0">
          <span>
            Comandos <strong className="text-[#EDF3EF]">{match.stats.commandsGiven}</strong>
          </span>
          <span>
            Aprendidos <strong className="text-emerald-300">{match.stats.patternsLearned}</strong>
          </span>
        </div>
      </footer>
    </div>
  );
};
