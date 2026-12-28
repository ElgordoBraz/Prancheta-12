import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Brain,
  Eraser,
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
import { AssistantCoachPrompt } from './AssistantCoachPrompt';
import {
  applyFormationPreset,
} from './formations';
import {
  createSandboxMatch,
  makeSandboxSubstitution,
  stepSandboxMatch,
} from './matchSimulation';
import { getOpponentProfile } from './opponents';
import {
  advanceToNextMatch,
  BaseLineupSnapshot,
  clearClubMemory,
  createMatchFromMemory,
  extractBaseLineup,
  extractClubMemory,
  loadClubMemory,
  saveClubMemory,
} from './persistence';
import {
  canvasToPitch,
  computePitchTransform,
  DragPreview,
  findHomePlayerAtPoint,
  PitchTransform,
  renderPitch,
} from './pitchRenderer';
import { PlayerInstructionModal } from './PlayerInstructionModal';
import { PreMatchSetup } from './PreMatchSetup';
import { SubstitutionsModal } from './SubstitutionsModal';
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
  applyRoleDirective,
  clearAllRoleDirectives,
  removeRoleDirective,
} from './tacticalVoiceParser';
import {
  applyTeamOrder,
  clearAllTeamOrders,
  LiveVoiceDispatchResult,
  parseLiveVoiceCommand,
  parseVoiceConfirmation,
  removeTeamOrder,
} from './teamOrders';
import { TeamOrdersModal } from './TeamOrdersModal';
import { swapStarterAndBench } from './teams';
import {
  FormationId,
  ParsedRulePreview,
  RoleDirectiveDraft,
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

interface PendingVoicePrompt {
  heardText: string;
  summary: string;
  items?: string[];
  dispatch: Exclude<LiveVoiceDispatchResult, { kind: 'UNRECOGNIZED' }>;
}

function loadInitialMatch(): SandboxMatchState {
  const saved = loadClubMemory();
  if (saved) return createMatchFromMemory(saved);
  return createSandboxMatch(0);
}

export const SandboxArena: React.FC = () => {
  const [screen, setScreen] = useState<'PRE_MATCH' | 'MATCH'>('PRE_MATCH');
  const [match, setMatch] = useState<SandboxMatchState>(() => loadInitialMatch());
  const [showTacticalIQ, setShowTacticalIQ] = useState(true);
  const [muted, setMuted] = useState(false);
  const [hoveredNum, setHoveredNum] = useState<number | null>(null);
  const [selectedNum, setSelectedNum] = useState<number | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const [modalPlayerNum, setModalPlayerNum] = useState<number | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [subsModalOpen, setSubsModalOpen] = useState(false);
  const [voiceToast, setVoiceToast] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingVoicePrompt | null>(null);
  const [modalFeedback, setModalFeedback] = useState<{
    outcome: 'CONFUSED' | 'PARTIAL' | 'LEARNED' | 'COOLDOWN' | 'IGNORED' | 'QUEUED';
    comprehension: number;
    text: string;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const transformRef = useRef<PitchTransform>(computePitchTransform(1050, 680));
  const stateRef = useRef<SandboxMatchState>(match);
  const baseLineupRef = useRef<BaseLineupSnapshot>(extractBaseLineup(match));
  const dragRef = useRef<DragPreview | null>(null);
  const hoveredRef = useRef<number | null>(null);
  const selectedRef = useRef<number | null>(null);
  const showIQRef = useRef<boolean>(showTacticalIQ);
  const screenRef = useRef(screen);
  const pendingPromptRef = useRef<PendingVoicePrompt | null>(pendingPrompt);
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
  screenRef.current = screen;
  pendingPromptRef.current = pendingPrompt;

  // Auto-salva a memória tática do clube no localStorage (evita gravar a cada frame de física)
  const persistSignature = `${match.matchNumber}|${match.opponentIndex}|${match.homeFormation}|${match.freeKickTakerNumber}|${match.finished}|${match.stats.commandsGiven}|${match.stats.patternsLearned}|${match.activeTeamOrders.map((o) => `${o.id}:${o.repetitions}`).join(',')}|${match.roleDirectives.map((d) => `${d.id}:${d.behavior}:${d.repetitions}`).join(',')}|${match.matchHistory.length}|${baseLineupRef.current.starterNumbers.join(',')}|${match.players
    .filter((p) => p.side === 'HOME')
    .map((p) => `${p.number}:${p.role}:${Math.round(p.tacticalHomePos.x)}:${Math.round(p.tacticalHomePos.y)}:${p.learnedInstructions.length}:${p.situationalRules.length}`)
    .join(';')}`;

  useEffect(() => {
    saveClubMemory(extractClubMemory(stateRef.current, baseLineupRef.current));
  }, [persistSignature]);

  const showToast = useCallback((text: string) => {
    setVoiceToast(text);
    if (voiceToastTimerRef.current !== null) {
      window.clearTimeout(voiceToastTimerRef.current);
    }
    voiceToastTimerRef.current = window.setTimeout(() => {
      setVoiceToast(null);
      voiceToastTimerRef.current = null;
    }, 3600);
  }, []);

  const playOutcomeSound = useCallback((outcome: string) => {
    if (outcome === 'LEARNED') soundFx.playAccept();
    else if (outcome === 'PARTIAL' || outcome === 'QUEUED') soundFx.playTacticalMove();
    else if (outcome === 'CONFUSED') soundFx.playReject();
  }, []);

  const executeVoiceDispatch = useCallback(
    (dispatch: Exclude<LiveVoiceDispatchResult, { kind: 'UNRECOGNIZED' }>, heardText: string) => {
      if (dispatch.kind === 'COMPOSITE_TACTIC') {
        let next = stateRef.current;
        for (const draft of dispatch.roleDirectives) {
          next = applyRoleDirective(next, draft);
        }
        for (const oid of dispatch.teamOrders) {
          next = applyTeamOrder(next, oid);
        }
        stateRef.current = next;
        setMatch(next);
        soundFx.playAccept();
        showToast(`✓ Confirmado (${dispatch.labels.length} instruç${dispatch.labels.length === 1 ? 'ão' : 'ões'})`);
      } else if (dispatch.kind === 'TEAM_ORDERS') {
        let next = stateRef.current;
        for (const oid of dispatch.orderIds) {
          next = applyTeamOrder(next, oid);
        }
        stateRef.current = next;
        setMatch(next);
        soundFx.playAccept();
        showToast(`✓ Confirmado: ${dispatch.labels.join(' + ')}`);
      } else if (dispatch.kind === 'CLEAR_TEAM_ORDERS') {
        const next = clearAllRoleDirectives(clearAllTeamOrders(stateRef.current));
        stateRef.current = next;
        setMatch(next);
        soundFx.playTacticalMove();
        showToast('✓ Time e setores voltaram ao normal.');
      } else if (dispatch.kind === 'PLAYER_RULE') {
        const res = applySituationalRule(stateRef.current, dispatch.playerNumber, dispatch.preview);
        stateRef.current = res.state;
        setMatch(res.state);
        playOutcomeSound(res.outcome);
        const sym =
          res.outcome === 'LEARNED' ? '✓' : res.outcome === 'PARTIAL' ? '~' : res.outcome === 'CONFUSED' ? '?' : '⏳';
        showToast(`#${dispatch.playerNumber}: ${sym} ${res.comprehension}% · "${heardText}"`);
      } else if (dispatch.kind === 'PLAYER_RULES') {
        let next = stateRef.current;
        const summaries: string[] = [];
        let lastOutcome = 'LEARNED';
        for (const num of dispatch.playerNumbers) {
          const res = applySituationalRule(next, num, dispatch.preview);
          next = res.state;
          lastOutcome = res.outcome;
          const sym =
            res.outcome === 'LEARNED' ? '✓' : res.outcome === 'PARTIAL' ? '~' : res.outcome === 'CONFUSED' ? '?' : '⏳';
          summaries.push(`#${num} ${sym}${res.comprehension}%`);
        }
        stateRef.current = next;
        setMatch(next);
        playOutcomeSound(lastOutcome);
        showToast(`Aplicado (${summaries.join(', ')})`);
      }
    },
    [playOutcomeSound, showToast]
  );

  const handleConfirmPrompt = useCallback(() => {
    const prompt = pendingPromptRef.current;
    if (!prompt) return;
    setPendingPrompt(null);
    executeVoiceDispatch(prompt.dispatch, prompt.heardText);
  }, [executeVoiceDispatch]);

  const handleCancelPrompt = useCallback(() => {
    setPendingPrompt(null);
    showToast('Auxiliar: beleza, comando descartado.');
  }, [showToast]);

  const anyModalOpen = modalPlayerNum !== null || teamModalOpen || subsModalOpen;

  // Microfone global contínuo (com buffer de frases longas e confirmação rápida "Sim"/"Não")
  const globalSpeech = useContinuousSpeech({
    suspended: screen !== 'MATCH' || anyModalOpen,
    utteranceDebounceMs: 1100,
    shouldFlushImmediately: (txt) =>
      pendingPromptRef.current !== null && parseVoiceConfirmation(txt) !== null,
    onFinalTranscript: (transcript) => {
      if (pendingPromptRef.current) {
        const confirmIntent = parseVoiceConfirmation(transcript);
        if (confirmIntent === 'CONFIRM') {
          handleConfirmPrompt();
          return;
        }
        if (confirmIntent === 'CANCEL') {
          handleCancelPrompt();
          return;
        }
      }

      const result = parseLiveVoiceCommand(transcript, stateRef.current);
      if (result.kind === 'COMPOSITE_TACTIC') {
        setPendingPrompt({
          heardText: transcript,
          summary: `${result.labels.length} instruções`,
          items: result.labels,
          dispatch: result,
        });
      } else if (result.kind === 'TEAM_ORDERS') {
        setPendingPrompt({
          heardText: transcript,
          summary: `Time todo: ${result.labels.join(' + ')}`,
          dispatch: result,
        });
      } else if (result.kind === 'CLEAR_TEAM_ORDERS') {
        setPendingPrompt({
          heardText: transcript,
          summary: 'Voltar o time e setores ao normal',
          dispatch: result,
        });
      } else if (result.kind === 'PLAYER_RULE') {
        setPendingPrompt({
          heardText: transcript,
          summary: `#${result.playerNumber}: ${result.preview.summaryLabel}`,
          dispatch: result,
        });
      } else if (result.kind === 'PLAYER_RULES') {
        setPendingPrompt({
          heardText: transcript,
          summary: `${result.playerNumbers.length} jogadores`,
          items: result.labels,
          dispatch: result,
        });
      } else {
        showToast(`🎙️ Não entendi "${transcript}" — nada foi alterado.`);
      }
    },
  });

  useEffect(() => {
    if (screen === 'PRE_MATCH') {
      document.body.dataset.state = 'prematch';
    } else if (match.finished) {
      document.body.dataset.state = 'gameover';
    } else if (match.paused) {
      document.body.dataset.state = 'paused';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [screen, match.finished, match.paused]);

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
        } else if (
          match.lastEvent.type === 'WHISTLE' ||
          match.lastEvent.type === 'FOUL' ||
          match.lastEvent.type === 'CARD'
        ) {
          soundFx.playWhistle();
        }
      }
    }
  }, [match.homeScore, match.awayScore, match.lastEvent, match.elapsedSec]);

  const handleStartMatchFromSetup = useCallback(() => {
    soundFx.playWhistle();
    setMatch((prev) => ({
      ...prev,
      paused: false,
      hasStarted: true,
    }));
    setScreen('MATCH');
  }, []);

  const handleBackToBoard = useCallback(() => {
    setPendingPrompt(null);
    setModalPlayerNum(null);
    setTeamModalOpen(false);
    setSubsModalOpen(false);
    setMatch((prev) => ({ ...prev, paused: true }));
    setScreen('PRE_MATCH');
  }, []);

  const handleSwapPreMatch = useCallback((starterId: string, benchId: string) => {
    soundFx.playTacticalMove();
    setMatch((prev) => {
      const next = swapStarterAndBench(prev, starterId, benchId, true);
      baseLineupRef.current = extractBaseLineup(next);
      return next;
    });
  }, []);

  const handleCycleOpponent = useCallback(() => {
    soundFx.playTacticalMove();
    setMatch((prev) => {
      const memory = extractClubMemory(prev, baseLineupRef.current);
      const nextIdx = (prev.opponentIndex + 1) % 5;
      const updated = { ...memory, opponentIndex: nextIdx };
      saveClubMemory(updated);
      const nextState = createMatchFromMemory(updated, {
        opponentIndex: nextIdx,
        matchNumber: prev.matchNumber,
      });
      stateRef.current = nextState;
      return nextState;
    });
  }, []);

  const handleResetCycle = useCallback(() => {
    soundFx.playTacticalMove();
    clearClubMemory();
    prevScoreRef.current = { home: 0, away: 0 };
    lastEventSoundRef.current = '';
    setDragPreview(null);
    setSelectedNum(null);
    setPendingPrompt(null);
    const fresh = createSandboxMatch(0);
    baseLineupRef.current = extractBaseLineup(fresh);
    stateRef.current = fresh;
    setMatch(fresh);
  }, []);

  const handleNextMatch = useCallback((sameOpponent = false) => {
    soundFx.playWhistle();
    prevScoreRef.current = { home: 0, away: 0 };
    lastEventSoundRef.current = '';
    setDragPreview(null);
    setSelectedNum(null);
    setModalPlayerNum(null);
    setTeamModalOpen(false);
    setSubsModalOpen(false);
    setPendingPrompt(null);
    setModalFeedback(null);
    const nextState = advanceToNextMatch(stateRef.current, baseLineupRef.current, sameOpponent);
    baseLineupRef.current = extractBaseLineup(nextState);
    stateRef.current = nextState;
    setMatch(nextState);
    setScreen('PRE_MATCH');
  }, []);

  const handleSelectFreeKickTaker = useCallback((playerNumber: number) => {
    setMatch((prev) => ({ ...prev, freeKickTakerNumber: playerNumber }));
  }, []);

  const handleSubstituteInMatch = useCallback((outId: string, inBenchId: string) => {
    soundFx.playTacticalMove();
    setMatch((prev) => {
      const next = makeSandboxSubstitution(prev, outId, inBenchId);
      stateRef.current = next;
      return next;
    });
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (screenRef.current !== 'MATCH' || anyModalOpen) return;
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
        return { ...flushed.state, paused: false, hasStarted: true };
      }
      return { ...prev, paused: true };
    });
  }, [anyModalOpen]);

  const handleRestart = useCallback(() => {
    prevScoreRef.current = { home: 0, away: 0 };
    lastEventSoundRef.current = '';
    setDragPreview(null);
    setSelectedNum(null);
    setModalPlayerNum(null);
    setTeamModalOpen(false);
    setSubsModalOpen(false);
    setPendingPrompt(null);
    setModalFeedback(null);
    const memory = extractClubMemory(stateRef.current, baseLineupRef.current);
    const rebuilt = createMatchFromMemory(memory, {
      opponentIndex: stateRef.current.opponentIndex,
      matchNumber: stateRef.current.matchNumber,
    });
    stateRef.current = rebuilt;
    setMatch(rebuilt);
    setScreen('PRE_MATCH');
  }, []);

  const handleSelectFormation = useCallback((formationId: FormationId) => {
    soundFx.playTacticalMove();
    setMatch((prev) => applyFormationPreset(prev, formationId));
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

  const handleOpenSubsModal = useCallback(() => {
    wasPlayingBeforeModalRef.current = !stateRef.current.paused;
    setMatch((prev) => (prev.finished ? prev : { ...prev, paused: true }));
    setSubsModalOpen(true);
  }, []);

  const handleCloseSubsModal = useCallback(() => {
    setSubsModalOpen(false);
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

  const handleApplyComposite = useCallback(
    (teamOrders: TeamOrderId[], directives: RoleDirectiveDraft[]) => {
      let next = stateRef.current;
      for (const draft of directives) {
        next = applyRoleDirective(next, draft);
      }
      for (const oid of teamOrders) {
        next = applyTeamOrder(next, oid);
      }
      stateRef.current = next;
      setMatch(next);
      soundFx.playAccept();
    },
    []
  );

  const handleApplyPlayerRules = useCallback(
    (playerNumbers: number[], preview: ParsedRulePreview) => {
      let next = stateRef.current;
      let lastOutcome = 'LEARNED';
      for (const num of playerNumbers) {
        const res = applySituationalRule(next, num, preview);
        next = res.state;
        lastOutcome = res.outcome;
      }
      stateRef.current = next;
      setMatch(next);
      playOutcomeSound(lastOutcome);
    },
    [playOutcomeSound]
  );

  const handleRemoveDirective = useCallback((directiveId: string) => {
    const next = removeRoleDirective(stateRef.current, directiveId);
    stateRef.current = next;
    setMatch(next);
    soundFx.playTacticalMove();
  }, []);

  const handleClearTeamOrders = useCallback(() => {
    const next = clearAllTeamOrders(stateRef.current);
    stateRef.current = next;
    setMatch(next);
    soundFx.playTacticalMove();
  }, []);

  const handleClearAllDirectives = useCallback(() => {
    const next = clearAllRoleDirectives(stateRef.current);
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
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (screenRef.current !== 'MATCH') return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        if (!anyModalOpen) handleRestart();
      } else if (e.key === 'Escape') {
        if (subsModalOpen) handleCloseSubsModal();
        else if (teamModalOpen) handleCloseTeamModal();
        else if (modalPlayerNum !== null) handleClosePlayerModal();
        else if (pendingPromptRef.current) handleCancelPrompt();
        else {
          setDragPreview(null);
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
    subsModalOpen,
    handleCloseSubsModal,
    teamModalOpen,
    handleCloseTeamModal,
    modalPlayerNum,
    handleClosePlayerModal,
    handleCancelPrompt,
  ]);

  // Loop de simulação + renderização Canvas (ativo na Tela 2)
  useEffect(() => {
    if (screen !== 'MATCH') return;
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
              interactionMode: 'TACTICS',
              formationDragNum: null,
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
  }, [screen]);

  // === TELA 1: PRANCHETA PRÉ-JOGO ===
  if (screen === 'PRE_MATCH') {
    return (
      <PreMatchSetup
        match={match}
        onSelectFormation={handleSelectFormation}
        onUpdateMatch={setMatch}
        onSwapPlayers={handleSwapPreMatch}
        onSelectFreeKickTaker={handleSelectFreeKickTaker}
        onCycleOpponent={handleCycleOpponent}
        onResetCycle={handleResetCycle}
        onStartMatch={handleStartMatchFromSetup}
      />
    );
  }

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
    if (hit.role === 'GK') return;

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
      if (!down.moved && moveDist < 6) return;
      down.moved = true;
      const pp = canvasToPitch(cp, transformRef.current);
      const previewCmd = inferCommandFromDrag(stateRef.current, down.playerNumber, pp);
      setDragPreview({
        playerNumber: down.playerNumber,
        origin: down.originPitch,
        target: previewCmd ? previewCmd.targetPoint : pp,
        intent: previewCmd?.intent ?? null,
        situationLabel: previewCmd?.situation.summaryLabel,
      });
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
      wasPlayingBeforeModalRef.current = !stateRef.current.paused;
      setMatch((prev) => (prev.finished ? prev : { ...prev, paused: true }));
      setModalFeedback(null);
      setModalPlayerNum(down.playerNumber);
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

  const totalPoss = Math.max(0.01, match.stats.homePossessionSec + match.stats.awayPossessionSec);
  const homePossPct = Math.round((match.stats.homePossessionSec / totalPoss) * 100);

  const inspectedNumber = dragPreview?.playerNumber ?? hoveredNum ?? selectedNum;
  const inspectedPlayer = inspectedNumber
    ? match.players.find((p) => p.side === 'HOME' && p.number === inspectedNumber) ?? null
    : null;
  const inspectedTopInstr = inspectedPlayer?.learnedInstructions[0] ?? null;
  const inspectedTopRule = inspectedPlayer?.situationalRules[0] ?? null;

  const modalPlayer = modalPlayerNum
    ? match.players.find((p) => p.side === 'HOME' && p.number === modalPlayerNum) ?? null
    : null;

  const queuedCount = match.players.filter((p) => p.side === 'HOME' && p.queuedCommand !== null).length;

  const bannerStyle =
    match.eventBanner?.kind === 'GOAL'
      ? match.eventBanner.side === 'HOME'
        ? { bg: 'rgba(6, 78, 59, 0.94)', border: '#34D399' }
        : { bg: 'rgba(136, 19, 55, 0.94)', border: '#FB7185' }
      : match.eventBanner?.kind === 'OFFSIDE'
        ? { bg: 'rgba(113, 63, 18, 0.94)', border: '#FACC15' }
        : match.eventBanner?.kind === 'PENALTY'
          ? { bg: 'rgba(124, 45, 18, 0.94)', border: '#FB923C' }
          : match.eventBanner?.kind === 'CARD'
            ? { bg: 'rgba(153, 27, 27, 0.94)', border: '#F87171' }
            : match.eventBanner?.kind === 'CORNER'
              ? { bg: 'rgba(6, 78, 59, 0.92)', border: '#34D399' }
              : match.eventBanner?.kind === 'THROW_IN'
                ? { bg: 'rgba(15, 23, 42, 0.92)', border: '#38BDF8' }
                : { bg: 'rgba(12, 74, 110, 0.94)', border: '#38BDF8' };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B1210] text-[#EDF3EF] flex flex-col select-none">
      {/* === BARRA SUPERIOR TELA 2 (48px) === */}
      <header className="h-[48px] shrink-0 border-b border-[#1D2E26] bg-[#0D1613] px-2.5 md:px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 md:gap-2.5">
          <button
            type="button"
            onClick={handleBackToBoard}
            title="Voltar para a Prancheta Pré-Jogo"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#09110D] border border-[#22352C] text-[11px] font-semibold text-[#B7CABF] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Prancheta</span>
          </button>

          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#08100C] border border-[#22352C]">
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            <span className="text-[10.5px] font-semibold text-emerald-200 hidden sm:inline">VOCÊ</span>
            <span
              data-testid="home-score"
              className="font-display text-xl font-extrabold font-mono-num text-emerald-400 leading-none"
            >
              {match.homeScore}
            </span>
            <span className="text-[#4B6357] text-[10px] font-bold">×</span>
            <span
              data-testid="away-score"
              className="font-display text-xl font-extrabold font-mono-num leading-none"
              style={{ color: match.opponent.jerseyHighlight }}
            >
              {match.awayScore}
            </span>
            <span className="text-[10.5px] font-semibold text-[#DCE7E1] hidden sm:inline">
              {match.opponent.shortName}
            </span>
            <span className="text-[9px] font-mono-num text-[#9CB5A8] hidden md:inline">
              ({match.opponent.formation})
            </span>
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: match.opponent.jerseyPrimary }}
              aria-hidden="true"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <span data-testid="match-clock" className="font-mono-num text-sm font-bold text-[#EDF3EF]">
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
          </button>

          <button
            type="button"
            onClick={handleOpenTeamModal}
            disabled={match.finished}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
              match.activeTeamOrders.length + match.roleDirectives.length > 0
                ? 'bg-emerald-950/75 border-emerald-400/60 text-emerald-200'
                : 'bg-[#09110D] border-[#22352C] text-[#C8DAD1] hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Time</span>
            {match.activeTeamOrders.length + match.roleDirectives.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-emerald-400 text-[#06130E] text-[10px] font-extrabold font-mono-num">
                {match.activeTeamOrders.length + match.roleDirectives.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleOpenSubsModal}
            disabled={match.finished}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#09110D] border border-[#22352C] text-xs font-bold text-[#C8DAD1] hover:text-white cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden sm:inline">Banco</span>
          </button>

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
            title="Reiniciar do pré-jogo (R)"
            className="p-1.5 rounded-lg bg-[#09110D] border border-[#22352C] text-[#B7CABF] hover:text-[#EDF3EF] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Ativar som' : 'Silenciar'}
            className="p-1.5 rounded-lg bg-[#09110D] border border-[#22352C] text-[#B7CABF] hover:text-[#EDF3EF] cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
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
          onPointerCancel={() => {
            pointerDownRef.current = null;
            setDragPreview(null);
          }}
          onPointerLeave={() => {
            if (!pointerDownRef.current) setHoveredNum(null);
          }}
          className={`block w-full h-full touch-none ${
            dragPreview ? 'cursor-grabbing' : hoveredNum ? 'cursor-grab' : 'cursor-default'
          }`}
        />

        {/* Pills flutuantes das ordens coletivas e instruções por setor ativas */}
        {(match.activeTeamOrders.length > 0 || match.roleDirectives.length > 0) && !match.finished && (
          <div className="absolute top-2.5 left-3 z-10 flex flex-wrap gap-1.5 max-w-[58vw]">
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
            {match.roleDirectives.map((dir) => (
              <span
                key={dir.id}
                title={dir.summary}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-950/92 border border-sky-400/55 text-[10.5px] font-semibold text-sky-100 shadow-md"
              >
                {dir.shortLabel}
                <button
                  type="button"
                  onClick={() => handleRemoveDirective(dir.id)}
                  aria-label={`Remover ${dir.shortLabel}`}
                  className="hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Balão de confirmação do Auxiliar Técnico (não pausa o jogo) */}
        {pendingPrompt && !match.finished && (
          <AssistantCoachPrompt
            heardText={pendingPrompt.heardText}
            summary={pendingPrompt.summary}
            items={pendingPrompt.items}
            onConfirm={handleConfirmPrompt}
            onCancel={handleCancelPrompt}
          />
        )}

        {match.paused && !match.finished && queuedCount > 0 && (
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-10 px-3 py-1 rounded-full bg-cyan-950/90 border border-cyan-400/55 text-cyan-200 text-xs font-semibold shadow-lg">
            {queuedCount} {queuedCount === 1 ? 'instrução planejada' : 'instruções planejadas'} · Dê Play para executar
          </div>
        )}

        {/* Legenda discreta ao vivo do microfone contínuo / erro */}
        {!pendingPrompt && ((globalSpeech.listening && globalSpeech.interimText) || voiceToast || globalSpeech.error) && (
          <div className="pointer-events-none absolute top-2.5 right-3 z-20 max-w-[44vw] px-3 py-1 rounded-full bg-[#091512]/92 border border-sky-400/55 text-[11px] font-medium text-sky-100 shadow-xl truncate">
            {globalSpeech.error
              ? globalSpeech.error
              : globalSpeech.interimText
                ? `🎙️ ${globalSpeech.interimText}`
                : voiceToast}
          </div>
        )}

        {/* Banner unificado de eventos (GOL / IMPEDIMENTO / FALTA / PÊNALTI / CARTÃO) */}
        {match.eventBanner && (
          <div
            role="status"
            className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 z-20 px-7 py-2.5 rounded-2xl border shadow-2xl text-center"
            style={{
              backgroundColor: bannerStyle.bg,
              borderColor: bannerStyle.border,
            }}
          >
            <div className="font-display text-3xl font-extrabold tracking-widest text-white leading-none">
              {match.eventBanner.title}
            </div>
            <div className="text-xs font-semibold text-white/95 mt-0.5">
              {match.eventBanner.subtitle}
            </div>
          </div>
        )}

        {/* Fim de jogo */}
        {match.finished && (() => {
          const nextOpp = getOpponentProfile(match.opponentIndex + 1);
          return (
            <div className="absolute inset-0 z-30 bg-black/70 flex items-center justify-center p-4">
              <div className="w-full max-w-md rounded-2xl bg-[#101B16] border border-[#283F34] p-6 text-center space-y-4 shadow-2xl">
                <div className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                  Fim de Jogo #{match.matchNumber} · vs {match.opponent.name} ({match.opponent.formation})
                </div>
                <div className="font-display text-5xl font-extrabold font-mono-num">
                  <span className="text-emerald-400">{match.homeScore}</span>
                  <span className="text-[#4E665A] mx-3">×</span>
                  <span style={{ color: match.opponent.jerseyHighlight }}>{match.awayScore}</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5 text-xs font-mono-num">
                  <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                    <div className="text-[9.5px] text-[#7F9A8D] uppercase">Posse</div>
                    <div className="text-sm font-bold text-[#EDF3EF]">{homePossPct}%</div>
                  </div>
                  <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                    <div className="text-[9.5px] text-[#7F9A8D] uppercase">Chutes</div>
                    <div className="text-sm font-bold text-[#EDF3EF]">
                      {match.stats.homeShots}×{match.stats.awayShots}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                    <div className="text-[9.5px] text-[#7F9A8D] uppercase">Escant.</div>
                    <div className="text-sm font-bold text-emerald-300">
                      {match.stats.homeCorners}×{match.stats.awayCorners}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                    <div className="text-[9.5px] text-[#7F9A8D] uppercase">Faltas</div>
                    <div className="text-sm font-bold text-amber-300">
                      {match.stats.homeFouls}×{match.stats.awayFouls}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0A130F] border border-[#1E3128] py-2">
                    <div className="text-[9.5px] text-[#7F9A8D] uppercase">Imped.</div>
                    <div className="text-sm font-bold text-sky-300">
                      {match.stats.homeOffsides}×{match.stats.awayOffsides}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-sky-200 bg-sky-950/45 border border-sky-400/30 rounded-lg px-3 py-1.5">
                  Toda sua formação, ordens e aprendizados serão levados para o próximo jogo.
                </div>
                <div className="space-y-2">
                  <button
                    type="button"
                    data-testid="next-match-btn"
                    onClick={() => handleNextMatch(false)}
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-bold text-sm cursor-pointer"
                  >
                    Próximo Jogo (#{match.matchNumber + 1} vs {nextOpp.shortName} · {nextOpp.formation}) →
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNextMatch(true)}
                    className="w-full py-2 rounded-xl bg-[#15241D] hover:bg-[#1E3329] border border-[#2A4437] text-xs font-semibold text-[#CBE0D5] cursor-pointer"
                  >
                    Revanche contra {match.opponent.name}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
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
          state={match}
          activeOrders={match.activeTeamOrders}
          roleDirectives={match.roleDirectives}
          onToggleOrder={handleToggleTeamOrder}
          onApplyComposite={handleApplyComposite}
          onApplyPlayerRules={handleApplyPlayerRules}
          onRemoveDirective={handleRemoveDirective}
          onClearAll={handleClearTeamOrders}
          onClearAllDirectives={handleClearAllDirectives}
          onClose={handleCloseTeamModal}
        />
      )}

      {subsModalOpen && (
        <SubstitutionsModal
          state={match}
          onSubstitute={handleSubstituteInMatch}
          onSelectFreeKickTaker={handleSelectFreeKickTaker}
          onClose={handleCloseSubsModal}
        />
      )}

      {/* === RODAPÉ CONTEXTUAL FINO (40px) === */}
      <footer className="h-[40px] shrink-0 border-t border-[#1D2E26] bg-[#0D1613] px-3 md:px-4 flex items-center justify-between gap-3 text-[11.5px]">
        {inspectedPlayer ? (
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500 text-[#06130E] font-display font-extrabold text-xs shrink-0">
              {inspectedPlayer.number}
            </span>
            <span className="font-semibold text-[#E8F2EC] shrink-0">
              {inspectedPlayer.shortName}
            </span>
            <span className="font-mono-num text-[#8CA699] shrink-0">{inspectedPlayer.role}</span>
            <span className="font-mono-num shrink-0">
              OVR <strong className="text-emerald-300">{inspectedPlayer.overall}</strong>
            </span>
            <span className="hidden md:inline font-mono-num text-[#8CA699] shrink-0">
              FLT {inspectedPlayer.attributes.freeKick} · AGR {inspectedPlayer.attributes.aggression} · QI{' '}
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
                <span className="truncate text-sky-200 font-medium">
                  · {inspectedTopRule.summaryLabel} ({inspectedTopRule.comprehension}%)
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
                <span
                  className={`truncate font-semibold ${
                    inspectedTopInstr.status === 'LEARNED'
                      ? 'text-emerald-300'
                      : inspectedTopInstr.status === 'PARTIAL'
                        ? 'text-amber-300'
                        : 'text-rose-300'
                  }`}
                >
                  · {INTENT_LABELS[inspectedTopInstr.intent]} · {inspectedTopInstr.situation.summaryLabel} ({inspectedTopInstr.comprehension}% — {STATUS_LABELS[inspectedTopInstr.status]})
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
            ) : null}
          </div>
        ) : (
          <div className="flex items-center gap-3 text-[#8BA598] font-mono-num text-[10.5px] truncate">
            <span>
              Faltas <strong className="text-amber-300">{match.stats.homeFouls}×{match.stats.awayFouls}</strong>
            </span>
            <span>
              Escant. <strong className="text-emerald-300">{match.stats.homeCorners}×{match.stats.awayCorners}</strong>
            </span>
            <span>
              Lat. <strong className="text-cyan-300">{match.stats.homeThrowIns}×{match.stats.awayThrowIns}</strong>
            </span>
            <span>
              Imped. <strong className="text-sky-300">{match.stats.homeOffsides}×{match.stats.awayOffsides}</strong>
            </span>
            <span className="hidden xl:inline text-[#6A8678]">
              · Arraste p/ seta contextual · Clique p/ voz/texto · Use <strong>Mic</strong> p/ Auxiliar Técnico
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
