import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Eraser,
  LayoutGrid,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { soundFx } from '../engine/soundFx';
import {
  applyFormationPreset,
  FORMATION_LIST,
  movePlayerFormationPos,
} from './formations';
import { createSandboxMatch, stepSandboxMatch } from './matchSimulation';
import {
  canvasToPitch,
  computePitchTransform,
  DragPreview,
  findHomePlayerAtPoint,
  PitchTransform,
  renderPitch,
} from './pitchRenderer';
import { PlayerInstructionModal } from './PlayerInstructionModal';
import {
  applySituationalRule,
  applyTacticalCommand,
  clearPlayerInstructions,
  flushQueuedCommands,
  forgetInstructionOrRule,
  inferCommandFromDrag,
  INTENT_LABELS,
  STATUS_LABELS,
} from './tacticalCommands';
import {
  applyTeamOrder,
  clearAllTeamOrders,
  parseLiveVoiceCommand,
  removeTeamOrder,
} from './teamOrders';
import { TeamOrdersModal } from './TeamOrdersModal';
import {
  FormationId,
  InteractionMode,
  ParsedRulePreview,
  SandboxMatchState,
  TeamOrderId,
  Vec2,
} from './types';
import { useContinuousSpeech } from './useContinuousSpeech';

function formatClock(remainingSec: number): string {
  const clamped = Math.max(0, Math.ceil(remainingSec));
  const min = Math.floor(clamped / 60);
  const sec = clamped % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const SandboxArena: React.FC = () => {
  const [match, setMatch] = useState<SandboxMatchState>(() => createSandboxMatch());
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('FORMATION');
  const [showTacticalIQ, setShowTacticalIQ] = useState(true);
  const [muted, setMuted] = useState(false);
  const [hoveredNum, setHoveredNum] = useState<number | null>(null);
  const [selectedNum, setSelectedNum] = useState<number | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const [formationDragNum, setFormationDragNum] = useState<number | null>(null);
  const [modalPlayerNum, setModalPlayerNum] = useState<number | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [voiceToast, setVoiceToast] = useState<string | null>(null);
  const [modalFeedback, setModalFeedback] = useState<{
    outcome: 'CONFUSED' | 'PARTIAL' | 'LEARNED' | 'COOLDOWN' | 'IGNORED' | 'QUEUED';
    comprehension: number;
    text: string;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const transformRef = useRef<PitchTransform>(computePitchTransform(1050, 680));
  const stateRef = useRef<SandboxMatchState>(match);
  const dragRef = useRef<DragPreview | null>(null);
  const hoveredRef = useRef<number | null>(null);
  const selectedRef = useRef<number | null>(null);
  const showIQRef = useRef<boolean>(showTacticalIQ);
  const modeRef = useRef<InteractionMode>(interactionMode);
  const formDragRef = useRef<number | null>(formationDragNum);
  const pointerDownRef = useRef<{
    playerNumber: number;
    originCanvas: Vec2;
    originPitch: Vec2;
    moved: boolean;
  } | null>(null);
  const wasPlayingBeforeModalRef = useRef(false);
  const prevScoreRef = useRef({ home: 0, away: 0 });
  const lastEventSoundRef = useRef<string>('');
  const voiceToastTimerRef = useRef<number | null>(null);

  stateRef.current = match;
  dragRef.current = dragPreview;
  hoveredRef.current = hoveredNum;
  selectedRef.current = selectedNum;
  showIQRef.current = showTacticalIQ;
  modeRef.current = interactionMode;
  formDragRef.current = formationDragNum;

  const showToast = useCallback((text: string) => {
    setVoiceToast(text);
    if (voiceToastTimerRef.current !== null) {
      window.clearTimeout(voiceToastTimerRef.current);
    }
    voiceToastTimerRef.current = window.setTimeout(() => {
      setVoiceToast(null);
      voiceToastTimerRef.current = null;
    }, 3400);
  }, []);

  const playOutcomeSound = useCallback((outcome: string) => {
    if (outcome === 'LEARNED') soundFx.playAccept();
    else if (outcome === 'PARTIAL' || outcome === 'QUEUED') soundFx.playTacticalMove();
    else if (outcome === 'CONFUSED') soundFx.playReject();
  }, []);

  const anyModalOpen = modalPlayerNum !== null || teamModalOpen;

  // Microfone global contínuo (fica aberto até o técnico clicar de novo)
  const globalSpeech = useContinuousSpeech({
    suspended: anyModalOpen,
    onFinalTranscript: (transcript) => {
      const result = parseLiveVoiceCommand(transcript, stateRef.current);
      if (result.kind === 'TEAM_ORDER') {
        const next = applyTeamOrder(stateRef.current, result.orderId);
        stateRef.current = next;
        setMatch(next);
        soundFx.playAccept();
        showToast(`🎙️ "${transcript}" → Time: ${result.label}`);
      } else if (result.kind === 'CLEAR_TEAM_ORDERS') {
        const next = clearAllTeamOrders(stateRef.current);
        stateRef.current = next;
        setMatch(next);
        soundFx.playTacticalMove();
        showToast(`🎙️ "${transcript}" → Time: Normal`);
      } else if (result.kind === 'PLAYER_RULE') {
        const res = applySituationalRule(stateRef.current, result.playerNumber, result.preview);
        stateRef.current = res.state;
        setMatch(res.state);
        playOutcomeSound(res.outcome);
        const sym =
          res.outcome === 'LEARNED' ? '✓' : res.outcome === 'PARTIAL' ? '~' : res.outcome === 'CONFUSED' ? '?' : '⏳';
        showToast(
          `🎙️ "${transcript}" → #${result.playerNumber}: ${result.preview.summaryLabel} (${sym} ${res.comprehension}%)`
        );
      } else {
        showToast(`🎙️ Ouvi "${transcript}" — diga o nº do jogador ou ordem pro time.`);
      }
    },
  });

  useEffect(() => {
    if (match.finished) {
      document.body.dataset.state = 'gameover';
    } else if (match.paused) {
      document.body.dataset.state = match.hasStarted ? 'paused' : 'ready';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [match.finished, match.paused, match.hasStarted]);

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

  const handleTogglePlay = useCallback(() => {
    if (anyModalOpen) return;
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
        setInteractionMode('TACTICS');
        return { ...flushed.state, paused: false, hasStarted: true };
      }
      return { ...prev, paused: true };
    });
  }, [anyModalOpen]);

  const handleRestart = useCallback(() => {
    prevScoreRef.current = { home: 0, away: 0 };
    lastEventSoundRef.current = '';
    setDragPreview(null);
    setFormationDragNum(null);
    setSelectedNum(null);
    setModalPlayerNum(null);
    setTeamModalOpen(false);
    setModalFeedback(null);
    setInteractionMode('FORMATION');
    setMatch(createSandboxMatch());
  }, []);

  const handleSelectFormation = useCallback((formationId: FormationId) => {
    soundFx.playTacticalMove();
    setMatch((prev) => applyFormationPreset(prev, formationId));
  }, []);

  const handleToggleFormationEdit = useCallback(() => {
    setInteractionMode((prev) => (prev === 'FORMATION' ? 'TACTICS' : 'FORMATION'));
    setDragPreview(null);
    setFormationDragNum(null);
  }, []);

  const handleOpenTeamModal = useCallback(() => {
    wasPlayingBeforeModalRef.current = !stateRef.current.paused;
    setMatch((prev) => (prev.finished ? prev : { ...prev, paused: true }));
    setTeamModalOpen(true);
  }, []);

  const handleCloseTeamModal = useCallback(() => {
    setTeamModalOpen(false);
    if (wasPlayingBeforeModalRef.current && !stateRef.current.finished) {
      wasPlayingBeforeModalRef.current = false;
      setMatch((prev) => (prev.finished ? prev : { ...prev, paused: false }));
    }
  }, []);

  const handleToggleTeamOrder = useCallback((orderId: TeamOrderId) => {
    const exists = stateRef.current.activeTeamOrders.some((o) => o.id === orderId);
    const next = exists
      ? removeTeamOrder(stateRef.current, orderId)
      : applyTeamOrder(stateRef.current, orderId);
    stateRef.current = next;
    setMatch(next);
    soundFx.playAccept();
  }, []);

  const handleApplyTeamOrder = useCallback((orderId: TeamOrderId) => {
    const next = applyTeamOrder(stateRef.current, orderId);
    stateRef.current = next;
    setMatch(next);
    soundFx.playAccept();
  }, []);

  const handleClearTeamOrders = useCallback(() => {
    const next = clearAllTeamOrders(stateRef.current);
    stateRef.current = next;
    setMatch(next);
    soundFx.playTacticalMove();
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

  const handleClosePlayerModal = useCallback(() => {
    setModalPlayerNum(null);
    setModalFeedback(null);
    if (wasPlayingBeforeModalRef.current && !stateRef.current.finished) {
      wasPlayingBeforeModalRef.current = false;
      setMatch((prev) => (prev.finished ? prev : { ...prev, paused: false }));
    }
  }, []);

  const handleApplyRuleFromModal = useCallback(
    (preview: ParsedRulePreview) => {
      if (modalPlayerNum === null) return;
      const res = applySituationalRule(stateRef.current, modalPlayerNum, preview);
      stateRef.current = res.state;
      setMatch(res.state);
      playOutcomeSound(res.outcome);

      let text = '';
      if (res.outcome === 'LEARNED') {
        text = `✓ Entendeu e memorizou (${res.comprehension}% — Aprendido).`;
      } else if (res.outcome === 'PARTIAL') {
        text = `~ Entendeu parcialmente (${res.comprehension}%). Reforce durante a partida para fixar 100%.`;
      } else if (res.outcome === 'CONFUSED') {
        text = `? Não entendeu de primeira (${res.comprehension}%). Jogue alguns segundos e repita a ordem.`;
      } else if (res.outcome === 'COOLDOWN') {
        text = 'Deixe a bola rolar pelo menos 3s antes de reforçar a mesma instrução.';
      }
      setModalFeedback({ outcome: res.outcome, comprehension: res.comprehension, text });
    },
    [modalPlayerNum, playOutcomeSound]
  );

  const handleForgetSingleItem = useCallback(
    (id: string) => {
      if (modalPlayerNum === null) return;
      const updated = forgetInstructionOrRule(stateRef.current, modalPlayerNum, id);
      stateRef.current = updated;
      setMatch(updated);
      soundFx.playTacticalMove();
    },
    [modalPlayerNum]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        if (!anyModalOpen) handleRestart();
      } else if (e.key === 'Escape') {
        if (teamModalOpen) {
          handleCloseTeamModal();
        } else if (modalPlayerNum !== null) {
          handleClosePlayerModal();
        } else {
          setDragPreview(null);
          setFormationDragNum(null);
          setSelectedNum(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleTogglePlay,
    handleRestart,
    anyModalOpen,
    teamModalOpen,
    handleCloseTeamModal,
    modalPlayerNum,
    handleClosePlayerModal,
  ]);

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

        if (next.finished && !cur.finished) {
          soundFx.playWhistle();
          setMatch(next);
          uiSyncAccum = 0;
        } else if (uiSyncAccum >= 0.08) {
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
              interactionMode: modeRef.current,
              formationDragNum: formDragRef.current,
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
    if (hit.number === 1) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    pointerDownRef.current = {
      playerNumber: hit.number,
      originCanvas: cp,
      originPitch: { ...hit.pos },
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cp = getCanvasPoint(e);
    const down = pointerDownRef.current;

    if (down) {
      const moveDist = Math.hypot(cp.x - down.originCanvas.x, cp.y - down.originCanvas.y);
      if (!down.moved && moveDist < 6) {
        return;
      }
      down.moved = true;
      const pp = canvasToPitch(cp, transformRef.current);

      if (modeRef.current === 'FORMATION') {
        setFormationDragNum(down.playerNumber);
        const updated = movePlayerFormationPos(stateRef.current, down.playerNumber, pp);
        stateRef.current = updated;
        setMatch(updated);
      } else {
        const previewCmd = inferCommandFromDrag(stateRef.current, down.playerNumber, pp);
        setDragPreview({
          playerNumber: down.playerNumber,
          origin: down.originPitch,
          target: previewCmd ? previewCmd.targetPoint : pp,
          intent: previewCmd?.intent ?? null,
          situationLabel: previewCmd?.situation.summaryLabel,
        });
      }
      return;
    }

    const hit = findHomePlayerAtPoint(stateRef.current.players, cp, transformRef.current);
    setHoveredNum(hit?.number ?? null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const down = pointerDownRef.current;
    if (!down) return;
    pointerDownRef.current = null;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!down.moved) {
      setDragPreview(null);
      setFormationDragNum(null);
      wasPlayingBeforeModalRef.current = !stateRef.current.paused;
      setMatch((prev) => (prev.finished ? prev : { ...prev, paused: true }));
      setModalFeedback(null);
      setModalPlayerNum(down.playerNumber);
      return;
    }

    if (modeRef.current === 'FORMATION') {
      setFormationDragNum(null);
      soundFx.playTacticalMove();
      return;
    }

    const cp = getCanvasPoint(e);
    const pp = canvasToPitch(cp, transformRef.current);
    const cmd = inferCommandFromDrag(stateRef.current, down.playerNumber, pp);
    setDragPreview(null);

    if (cmd) {
      const result = applyTacticalCommand(stateRef.current, cmd);
      stateRef.current = result.state;
      setMatch(result.state);
      playOutcomeSound(result.outcome);
    }
  };

  const handlePointerCancel = () => {
    pointerDownRef.current = null;
    setDragPreview(null);
    setFormationDragNum(null);
  };

  const totalPoss = Math.max(
    0.01,
    match.stats.homePossessionSec + match.stats.awayPossessionSec
  );
  const homePossPct = Math.round((match.stats.homePossessionSec / totalPoss) * 100);

  const inspectedNumber =
    formationDragNum ?? dragPreview?.playerNumber ?? hoveredNum ?? selectedNum;
  const inspectedPlayer = inspectedNumber
    ? match.players.find((p) => p.side === 'HOME' && p.number === inspectedNumber) ?? null
    : null;
  const inspectedTopInstr = inspectedPlayer?.learnedInstructions[0] ?? null;
  const inspectedTopRule = inspectedPlayer?.situationalRules[0] ?? null;

  const modalPlayer = modalPlayerNum
    ? match.players.find((p) => p.side === 'HOME' && p.number === modalPlayerNum) ?? null
    : null;

  const queuedCount = match.players.filter(
    (p) => p.side === 'HOME' && p.queuedCommand !== null
  ).length;

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B1210] text-[#EDF3EF] flex flex-col select-none">
      {/* === BARRA SUPERIOR ENXUTA (48px) === */}
      <header className="h-[48px] shrink-0 border-b border-[#1D2E26] bg-[#0D1613] px-2.5 md:px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 md:gap-3">
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#08100C] border border-[#22352C]">
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            <span className="text-[10.5px] font-semibold tracking-wide text-emerald-200 hidden sm:inline">
              VOCÊ
            </span>
            <span
              data-testid="home-score"
              className="font-display text-xl font-extrabold font-mono-num text-emerald-400 leading-none"
            >
              {match.homeScore}
            </span>
            <span className="text-[#4B6357] text-[10px] font-bold">×</span>
            <span
              data-testid="away-score"
              className="font-display text-xl font-extrabold font-mono-num text-rose-400 leading-none"
            >
              {match.awayScore}
            </span>
            <span className="text-[10.5px] font-semibold tracking-wide text-rose-200 hidden sm:inline">
              RIVAL
            </span>
            <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
          </div>

          <div className="flex items-center gap-1.5">
            <span
              data-testid="match-clock"
              className="font-mono-num text-sm font-bold text-[#EDF3EF]"
            >
              {formatClock(match.remainingSec)}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider border ${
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

        <div className="flex items-center gap-1 md:gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={match.finished}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-[#06130E] text-xs font-bold transition-colors cursor-pointer"
          >
            {match.paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
            <span className="hidden sm:inline">{match.paused ? 'Play' : 'Pausar'}</span>
            <kbd className="hidden lg:inline text-[9.5px] px-1 rounded bg-black/20 font-mono-num">
              Espaço
            </kbd>
          </button>

          {/* Botão Time (Ordens coletivas) */}
          <button
            type="button"
            onClick={handleOpenTeamModal}
            disabled={match.finished}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
              match.activeTeamOrders.length > 0
                ? 'bg-emerald-950/75 border-emerald-400/60 text-emerald-200'
                : 'bg-[#09110D] border-[#22352C] text-[#C8DAD1] hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Time</span>
            {match.activeTeamOrders.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-emerald-400 text-[#06130E] text-[10px] font-extrabold font-mono-num">
                {match.activeTeamOrders.length}
              </span>
            )}
          </button>

          {/* Microfone contínuo global (só fecha ao clicar novamente) */}
          <button
            type="button"
            onClick={globalSpeech.toggle}
            title={
              globalSpeech.listening
                ? 'Microfone aberto — clique para fechar'
                : 'Abrir microfone contínuo (PT-BR)'
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
              globalSpeech.listening
                ? 'bg-rose-500 border-rose-300 text-white animate-pulse'
                : globalSpeech.supported
                  ? 'bg-sky-500/15 border-sky-400/45 text-sky-200 hover:bg-sky-500/25'
                  : 'bg-[#09110D] border-[#22352C] text-[#6B8478]'
            }`}
          >
            {globalSpeech.listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">
              {globalSpeech.listening ? 'Mic aberto' : 'Mic'}
            </span>
          </button>

          {match.hasStarted && match.paused && !match.finished && (
            <button
              type="button"
              onClick={handleToggleFormationEdit}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                interactionMode === 'FORMATION'
                  ? 'bg-emerald-950/70 border-emerald-400/55 text-emerald-200'
                  : 'bg-[#09110D] border-[#22352C] text-[#B7CABF] hover:text-[#EDF3EF]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Formação</span>
            </button>
          )}

          <div className="hidden sm:flex items-center rounded-lg bg-[#09110D] border border-[#22352C] p-0.5">
            {([0.5, 1, 2] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => handleCycleSpeed(spd)}
                className={`px-1.5 py-0.5 rounded text-[10.5px] font-mono-num font-semibold transition-colors cursor-pointer ${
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
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
              showTacticalIQ
                ? 'bg-emerald-950/60 border-emerald-500/45 text-emerald-200'
                : 'bg-[#09110D] border-[#22352C] text-[#87A195] hover:text-[#EDF3EF]'
            }`}
          >
            <Brain className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleRestart}
            title="Reiniciar partida (R)"
            className="p-1.5 rounded-lg bg-[#09110D] border border-[#22352C] text-[#B7CABF] hover:text-[#EDF3EF] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Ativar som' : 'Silenciar'}
            className="p-1.5 rounded-lg bg-[#09110D] border border-[#22352C] text-[#B7CABF] hover:text-[#EDF3EF] transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* === FAIXA DE FORMAÇÃO (PES) === */}
      {interactionMode === 'FORMATION' && !match.finished && (
        <div className="shrink-0 bg-[#0A1510] border-b border-[#1D3027] px-3 md:px-4 py-1 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 mr-1">
              Esquema:
            </span>
            {FORMATION_LIST.map((fid) => (
              <button
                key={fid}
                type="button"
                onClick={() => handleSelectFormation(fid)}
                className={`px-2 py-0.5 rounded text-[10.5px] font-mono-num font-bold border transition-colors cursor-pointer ${
                  match.homeFormation === fid
                    ? 'bg-emerald-500 text-[#06130E] border-emerald-300'
                    : 'bg-[#0F1E17] border-[#253D32] text-[#B8CCC1] hover:text-white'
                }`}
              >
                {fid}
              </button>
            ))}
          </div>

          <div className="text-[10.5px] text-[#9BB4A7]">
            Arraste os botões para montar a formação (ex.: <strong className="text-emerald-300">ME → SA</strong>) · Clique num botão ou use <strong className="text-sky-300">Time / Mic</strong>
          </div>
        </div>
      )}

      {/* === CAMPO 2D CENTRAL (ESCALA FIFA 105×68 MAXIMIZADA) === */}
      <main ref={containerRef} className="relative flex-1 min-h-0 w-full bg-[#0B1210]">
        <canvas
          ref={canvasRef}
          data-testid="sandbox-pitch"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={() => {
            if (!pointerDownRef.current) setHoveredNum(null);
          }}
          className={`block w-full h-full touch-none ${
            dragPreview || formationDragNum ? 'cursor-grabbing' : hoveredNum ? 'cursor-grab' : 'cursor-default'
          }`}
        />

        {/* Pills flutuantes das ordens coletivas ativas */}
        {match.activeTeamOrders.length > 0 && !match.finished && (
          <div className="absolute top-2.5 left-3 z-10 flex flex-wrap gap-1.5 max-w-[60vw]">
            {match.activeTeamOrders.map((order) => (
              <span
                key={order.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/90 border border-emerald-400/55 text-[10.5px] font-semibold text-emerald-200 shadow-md"
              >
                {order.label}
                <button
                  type="button"
                  onClick={() => handleToggleTeamOrder(order.id)}
                  aria-label={`Remover ${order.label}`}
                  className="hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {!match.hasStarted && match.paused && !match.finished && (
          <div className="pointer-events-none absolute inset-x-0 top-2.5 flex justify-center z-10">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="pointer-events-auto inline-flex items-center gap-2 px-5 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-display text-lg font-extrabold tracking-wide shadow-2xl shadow-emerald-950/70 transition-transform hover:scale-105 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Dar Play (Espaço)
            </button>
          </div>
        )}

        {match.hasStarted && match.paused && !match.finished && queuedCount > 0 && interactionMode === 'TACTICS' && (
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-10 px-3 py-1 rounded-full bg-cyan-950/90 border border-cyan-400/55 text-cyan-200 text-xs font-semibold shadow-lg">
            {queuedCount} {queuedCount === 1 ? 'instrução planejada' : 'instruções planejadas'} · Dê Play para executar
          </div>
        )}

        {/* Legenda discreta ao vivo do microfone contínuo / feedback */}
        {(globalSpeech.listening && globalSpeech.interimText) || voiceToast || globalSpeech.error ? (
          <div className="pointer-events-none absolute top-2.5 right-3 z-20 max-w-[44vw] px-3 py-1 rounded-full bg-[#091512]/92 border border-sky-400/55 text-[11px] font-medium text-sky-100 shadow-xl truncate">
            {globalSpeech.error
              ? globalSpeech.error
              : globalSpeech.interimText
                ? `🎙️ ${globalSpeech.interimText}`
                : voiceToast}
          </div>
        ) : null}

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

      {modalPlayer && (
        <PlayerInstructionModal
          player={modalPlayer}
          state={match}
          lastFeedback={modalFeedback}
          onApplyRule={handleApplyRuleFromModal}
          onForgetItem={handleForgetSingleItem}
          onClose={handleClosePlayerModal}
        />
      )}

      {teamModalOpen && (
        <TeamOrdersModal
          activeOrders={match.activeTeamOrders}
          onToggleOrder={handleToggleTeamOrder}
          onApplyOrder={handleApplyTeamOrder}
          onClearAll={handleClearTeamOrders}
          onClose={handleCloseTeamModal}
        />
      )}

      {/* === RODAPÉ CONTEXTUAL FINO (40px) === */}
      <footer className="h-[40px] shrink-0 border-t border-[#1D2E26] bg-[#0D1613] px-3 md:px-4 flex items-center justify-between gap-3 text-[11.5px]">
        {inspectedPlayer ? (
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500 text-[#06130E] font-display font-extrabold text-xs shrink-0">
              {inspectedPlayer.number}
            </span>
            <span className="font-mono-num text-[#B6CCC0] shrink-0">
              {inspectedPlayer.role}
            </span>
            <span className="text-[#3C5247] shrink-0">·</span>
            <span className="font-mono-num shrink-0">
              QI{' '}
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

            {inspectedTopRule ? (
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[#3C5247] shrink-0">·</span>
                <span className="truncate text-sky-200 font-medium">
                  {inspectedTopRule.summaryLabel} ({inspectedTopRule.comprehension}%)
                </span>
                <button
                  type="button"
                  onClick={() => handleForgetPlayer(inspectedPlayer.number)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#15221C] hover:bg-[#1E3128] border border-[#2A4136] text-[10.5px] text-[#C2D4CB] shrink-0 cursor-pointer"
                >
                  <Eraser className="w-3 h-3" />
                  Limpar
                </button>
              </div>
            ) : inspectedTopInstr ? (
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
                  {INTENT_LABELS[inspectedTopInstr.intent]} · {inspectedTopInstr.situation.summaryLabel} ({inspectedTopInstr.comprehension}% — {STATUS_LABELS[inspectedTopInstr.status]})
                </span>
                <button
                  type="button"
                  onClick={() => handleForgetPlayer(inspectedPlayer.number)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#15221C] hover:bg-[#1E3128] border border-[#2A4136] text-[10.5px] text-[#C2D4CB] shrink-0 cursor-pointer"
                >
                  <Eraser className="w-3 h-3" />
                  Limpar
                </button>
              </div>
            ) : (
              <span className="text-[#789285] truncate">
                {inspectedPlayer.number === 1
                  ? 'Goleiro automático'
                  : 'Arraste p/ instruir · Clique p/ voz/texto'}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[#8BA598] truncate">
            <span>
              Escala FIFA 105×68m · Clique num jogador, use <strong>Time</strong> ou abra o <strong>Mic</strong> contínuo.
            </span>
          </div>
        )}

        <div className="flex items-center gap-3 font-mono-num text-[10.5px] text-[#8CA699] shrink-0">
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
