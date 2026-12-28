import {
  captureSituationSnapshot,
  matchesSituationSnapshot,
  resolveDynamicOrderTarget,
} from './situationDetector';
import {
  ActiveOrder,
  BallZoneBucket,
  ComprehensionStatus,
  LearnedInstruction,
  ParsedRulePreview,
  PITCH_HEIGHT,
  PITCH_WIDTH,
  SandboxMatchState,
  SandboxPlayer,
  SituationalRule,
  TacticalCommand,
  TacticalIntentKind,
  Vec2,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export const INTENT_LABELS: Record<TacticalIntentKind, string> = {
  RUN_CHANNEL: 'Facão',
  HOLD_POSITION: 'Posicionar',
  DROP_SHORT: 'Aproximar',
  PRESS_TARGET: 'Pressionar',
  COVER_GK: 'Cobrir GK',
};

export const STATUS_LABELS: Record<ComprehensionStatus, string> = {
  CONFUSED: 'Confuso',
  PARTIAL: 'Parcial',
  LEARNED: 'Aprendido',
};

export function getBallZoneBucket(ballPos: Vec2): BallZoneBucket {
  if (ballPos.x < 35) return 'OWN_THIRD';
  const lane = ballPos.y < 22.6 ? 'LEFT' : ballPos.y > 45.3 ? 'RIGHT' : 'CENTER';
  if (ballPos.x < 70) {
    return `MID_${lane}` as BallZoneBucket;
  }
  return `FINAL_${lane}` as BallZoneBucket;
}

export function areBucketsCompatible(a: BallZoneBucket, b: BallZoneBucket): boolean {
  if (a === b) return true;
  if (a === 'OWN_THIRD' || b === 'OWN_THIRD') return false;

  const [tierA, laneA] = a.split('_') as ['MID' | 'FINAL', 'LEFT' | 'CENTER' | 'RIGHT'];
  const [tierB, laneB] = b.split('_') as ['MID' | 'FINAL', 'LEFT' | 'CENTER' | 'RIGHT'];

  // Mesmo corredor entre terço médio e terço final
  if (laneA === laneB) return true;
  // Centro compatível com os flancos no mesmo terço
  if (tierA === tierB && (laneA === 'CENTER' || laneB === 'CENTER')) return true;
  return false;
}

export function computeComprehensionGain(tacticalIQ: number): number {
  return Math.round(14 + tacticalIQ * 0.75);
}

export function statusFromComprehension(comprehension: number): ComprehensionStatus {
  if (comprehension >= 80) return 'LEARNED';
  if (comprehension >= 50) return 'PARTIAL';
  return 'CONFUSED';
}

export function inferCommandFromDrag(
  state: SandboxMatchState,
  playerNumber: number,
  rawTargetPoint: Vec2
): TacticalCommand | null {
  const player = state.players.find((p) => p.side === 'HOME' && p.number === playerNumber);
  if (!player || player.role === 'GK' || player.sentOff) return null;

  const targetPoint: Vec2 = {
    x: clamp(rawTargetPoint.x, 2, PITCH_WIDTH - 2),
    y: clamp(rawTargetPoint.y, 2, PITCH_HEIGHT - 2),
  };

  const dx = targetPoint.x - player.pos.x;
  const dy = targetPoint.y - player.pos.y;
  if (Math.hypot(dx, dy) < 3) return null;

  const phase = state.possession === 'HOME' ? 'ATTACK' : 'DEFENSE';
  const ballContext = getBallZoneBucket(state.ball.pos);
  const movesInward =
    Math.abs(targetPoint.y - PITCH_HEIGHT / 2) < Math.abs(player.pos.y - PITCH_HEIGHT / 2) - 1.5;

  let baseIntent: TacticalIntentKind = 'HOLD_POSITION';
  if (phase === 'DEFENSE') {
    baseIntent = 'PRESS_TARGET';
  } else if (dx >= 5 && (targetPoint.x >= 62 || movesInward)) {
    baseIntent = 'RUN_CHANNEL';
  } else if (dx <= -5) {
    baseIntent = 'DROP_SHORT';
  }

  // Captura automaticamente a estrutura do lance (ex: goleiro exposto 1x1)
  const { snapshot, resolvedIntent } = captureSituationSnapshot(
    state,
    player,
    targetPoint,
    baseIntent,
    ballContext
  );

  return {
    id: `cmd_${playerNumber}_${Math.round(state.elapsedSec * 100)}_${Math.round(targetPoint.x)}_${Math.round(targetPoint.y)}`,
    playerNumber,
    phase,
    ballContext,
    intent: resolvedIntent,
    originSnapshot: { ...player.pos },
    targetPoint,
    relativeOffset: { x: dx, y: dy },
    situation: snapshot,
    source: 'DRAG',
    createdAtSec: state.elapsedSec,
  };
}

function isSimilarInstruction(existing: LearnedInstruction, command: TacticalCommand): boolean {
  if (existing.phase !== command.phase) return false;
  if (existing.situation.tag === command.situation.tag && existing.intent === command.intent) {
    return true;
  }
  if (!areBucketsCompatible(existing.ballContext, command.ballContext)) return false;

  if (dist(existing.targetPoint, command.targetPoint) <= 24) return true;

  const dot =
    existing.relativeOffset.x * command.relativeOffset.x +
    existing.relativeOffset.y * command.relativeOffset.y;
  const magA = Math.hypot(existing.relativeOffset.x, existing.relativeOffset.y);
  const magB = Math.hypot(command.relativeOffset.x, command.relativeOffset.y);
  if (magA > 1 && magB > 1 && dot / (magA * magB) > 0.35 && existing.intent === command.intent) {
    return true;
  }

  return false;
}

export function countLearnedPatterns(players: SandboxPlayer[]): number {
  let count = 0;
  for (const p of players) {
    if (p.side !== 'HOME') continue;
    for (const instr of p.learnedInstructions) {
      if (instr.status === 'LEARNED') count += 1;
    }
    for (const rule of p.situationalRules) {
      if (rule.status === 'LEARNED') count += 1;
    }
  }
  return count;
}

export interface CommandApplicationResult {
  state: SandboxMatchState;
  outcome: 'QUEUED' | 'COOLDOWN' | 'CONFUSED' | 'PARTIAL' | 'LEARNED' | 'IGNORED';
  comprehension: number;
}

function deliverCommandToPlayer(
  player: SandboxPlayer,
  command: TacticalCommand,
  elapsedSec: number
): {
  player: SandboxPlayer;
  outcome: 'CONFUSED' | 'PARTIAL' | 'LEARNED';
  comprehension: number;
} {
  const gain = computeComprehensionGain(player.attributes.tacticalIQ);
  const existingIdx = player.learnedInstructions.findIndex((instr) =>
    isSimilarInstruction(instr, command)
  );

  let updatedInstructions: LearnedInstruction[];
  let activeInstr: LearnedInstruction;

  if (existingIdx >= 0) {
    const prev = player.learnedInstructions[existingIdx];
    const comprehension = Math.min(100, prev.comprehension + gain);
    const status = statusFromComprehension(comprehension);
    activeInstr = {
      ...prev,
      intent: command.intent,
      targetPoint: { ...command.targetPoint },
      relativeOffset: { ...command.relativeOffset },
      situation: { ...command.situation },
      comprehension,
      repetitions: prev.repetitions + 1,
      status,
      lastReinforcedSec: elapsedSec,
    };
    updatedInstructions = player.learnedInstructions.map((item, i) =>
      i === existingIdx ? activeInstr : item
    );
  } else {
    const comprehension = Math.min(100, gain);
    const status = statusFromComprehension(comprehension);
    activeInstr = {
      id: `instr_${player.number}_${Math.round(elapsedSec * 100)}_${player.learnedInstructions.length + 1}`,
      phase: command.phase,
      ballContext: command.ballContext,
      intent: command.intent,
      targetPoint: { ...command.targetPoint },
      relativeOffset: { ...command.relativeOffset },
      situation: { ...command.situation },
      comprehension,
      repetitions: 1,
      status,
      lastReinforcedSec: elapsedSec,
    };
    updatedInstructions = [activeInstr, ...player.learnedInstructions]
      .sort((a, b) => b.lastReinforcedSec - a.lastReinforcedSec)
      .slice(0, 3);
  }

  let activeOrder: ActiveOrder | null = player.activeOrder;
  let symbol: '✓' | '~' | '?' = '?';

  if (activeInstr.status === 'LEARNED') {
    symbol = '✓';
    activeOrder = {
      instructionId: activeInstr.id,
      intent: activeInstr.intent,
      phase: activeInstr.phase,
      targetMode: activeInstr.situation.targetMode,
      situationTag: activeInstr.situation.tag,
      origin: { ...player.pos },
      target: { ...command.targetPoint },
      relativeOffset: { ...command.relativeOffset },
      delayRemaining: 0,
      durationRemaining: 4.5,
      arrowTimer: 1.65,
      fromMemory: false,
      status: 'LEARNED',
    };
  } else if (activeInstr.status === 'PARTIAL') {
    symbol = '~';
    const partialTarget: Vec2 = {
      x: clamp(player.pos.x + (command.targetPoint.x - player.pos.x) * 0.68, 2, PITCH_WIDTH - 2),
      y: clamp(player.pos.y + (command.targetPoint.y - player.pos.y) * 0.68, 2, PITCH_HEIGHT - 2),
    };
    activeOrder = {
      instructionId: activeInstr.id,
      intent: activeInstr.intent,
      phase: activeInstr.phase,
      targetMode: 'BLENDED_TARGET',
      situationTag: activeInstr.situation.tag,
      origin: { ...player.pos },
      target: partialTarget,
      relativeOffset: { ...command.relativeOffset },
      delayRemaining: 0.35,
      durationRemaining: 3.2,
      arrowTimer: 1.4,
      fromMemory: false,
      status: 'PARTIAL',
    };
  } else {
    symbol = '?';
    activeOrder = null;
  }

  return {
    player: {
      ...player,
      learnedInstructions: updatedInstructions,
      activeOrder,
      queuedCommand: null,
      feedbackBadge: {
        symbol,
        status: activeInstr.status,
        comprehension: activeInstr.comprehension,
        timer: 1.9,
      },
      lastCommandDeliveredSec: elapsedSec,
      memoryCooldown: activeInstr.status === 'LEARNED' ? 3.5 : 4.5,
    },
    outcome: activeInstr.status,
    comprehension: activeInstr.comprehension,
  };
}

export function applyTacticalCommand(
  state: SandboxMatchState,
  command: TacticalCommand
): CommandApplicationResult {
  const idx = state.players.findIndex(
    (p) => p.side === 'HOME' && p.number === command.playerNumber
  );
  if (idx < 0 || state.players[idx].role === 'GK' || state.players[idx].sentOff) {
    return { state, outcome: 'IGNORED', comprehension: 0 };
  }

  const targetPlayer = state.players[idx];

  // Na pausa tática: anti-cheese — apenas 1 seta enfileirada por jogador
  if (state.paused) {
    const players = state.players.map((p, i) =>
      i === idx ? { ...p, queuedCommand: command } : p
    );
    const existing = targetPlayer.learnedInstructions.find((instr) =>
      isSimilarInstruction(instr, command)
    );
    return {
      state: { ...state, players },
      outcome: 'QUEUED',
      comprehension: existing?.comprehension ?? 0,
    };
  }

  if (state.elapsedSec - targetPlayer.lastCommandDeliveredSec < 0.5) {
    return {
      state,
      outcome: 'COOLDOWN',
      comprehension: targetPlayer.feedbackBadge?.comprehension ?? 0,
    };
  }

  const delivered = deliverCommandToPlayer(targetPlayer, command, state.elapsedSec);
  const players = state.players.map((p, i) => (i === idx ? delivered.player : p));

  return {
    state: {
      ...state,
      players,
      stats: {
        ...state.stats,
        commandsGiven: state.stats.commandsGiven + 1,
        patternsLearned: countLearnedPatterns(players),
      },
    },
    outcome: delivered.outcome,
    comprehension: delivered.comprehension,
  };
}

export function applySituationalRule(
  state: SandboxMatchState,
  playerNumber: number,
  preview: ParsedRulePreview
): CommandApplicationResult {
  const idx = state.players.findIndex(
    (p) => p.side === 'HOME' && p.number === playerNumber
  );
  if (idx < 0 || state.players[idx].role === 'GK' || state.players[idx].sentOff) {
    return { state, outcome: 'IGNORED', comprehension: 0 };
  }

  const player = state.players[idx];
  const existingIdx = player.situationalRules.findIndex(
    (r) =>
      r.trigger === preview.trigger &&
      r.action === preview.action &&
      r.targetPlayerNumber === preview.targetPlayerNumber
  );

  // Anti-cheese: impede spammar "Aplicar ordem" 3x com o relógio parado
  if (existingIdx >= 0) {
    const existing = player.situationalRules[existingIdx];
    const dtSinceLast = state.elapsedSec - existing.lastReinforcedSec;
    if (dtSinceLast < 3.0) {
      return {
        state,
        outcome: 'COOLDOWN',
        comprehension: existing.comprehension,
      };
    }
  }

  const gain = computeComprehensionGain(player.attributes.tacticalIQ);
  let nextRules: SituationalRule[];
  let updatedRule: SituationalRule;

  if (existingIdx >= 0) {
    const prev = player.situationalRules[existingIdx];
    const comprehension = Math.min(100, prev.comprehension + gain);
    const status = statusFromComprehension(comprehension);
    updatedRule = {
      ...prev,
      polarity: preview.polarity ?? prev.polarity ?? 'POSITIVE',
      rawText: preview.rawText,
      summaryLabel: preview.summaryLabel,
      comprehension,
      repetitions: prev.repetitions + 1,
      status,
      lastReinforcedSec: state.elapsedSec,
    };
    nextRules = player.situationalRules.map((r, i) => (i === existingIdx ? updatedRule : r));
  } else {
    const comprehension = Math.min(100, gain);
    const status = statusFromComprehension(comprehension);
    updatedRule = {
      id: `rule_${playerNumber}_${Math.round(state.elapsedSec * 100)}_${player.situationalRules.length + 1}`,
      playerNumber,
      trigger: preview.trigger,
      action: preview.action,
      polarity: preview.polarity ?? 'POSITIVE',
      targetPlayerNumber: preview.targetPlayerNumber,
      rawText: preview.rawText,
      summaryLabel: preview.summaryLabel,
      comprehension,
      repetitions: 1,
      status,
      lastReinforcedSec: state.elapsedSec,
    };
    nextRules = [updatedRule, ...player.situationalRules]
      .sort((a, b) => b.lastReinforcedSec - a.lastReinforcedSec)
      .slice(0, 3);
  }

  const symbol: '✓' | '~' | '?' =
    updatedRule.status === 'LEARNED' ? '✓' : updatedRule.status === 'PARTIAL' ? '~' : '?';

  const players = state.players.map((p, i) =>
    i === idx
      ? {
          ...p,
          situationalRules: nextRules,
          feedbackBadge: {
            symbol,
            status: updatedRule.status,
            comprehension: updatedRule.comprehension,
            timer: 2.1,
          },
          lastCommandDeliveredSec: state.elapsedSec,
        }
      : p
  );

  return {
    state: {
      ...state,
      players,
      stats: {
        ...state.stats,
        commandsGiven: state.stats.commandsGiven + 1,
        patternsLearned: countLearnedPatterns(players),
      },
    },
    outcome: updatedRule.status,
    comprehension: updatedRule.comprehension,
  };
}

export function flushQueuedCommands(state: SandboxMatchState): {
  state: SandboxMatchState;
  delivered: Array<{ playerNumber: number; outcome: 'CONFUSED' | 'PARTIAL' | 'LEARNED' }>;
} {
  const delivered: Array<{ playerNumber: number; outcome: 'CONFUSED' | 'PARTIAL' | 'LEARNED' }> = [];
  let commandsAdded = 0;

  const players = state.players.map((player) => {
    if (player.side !== 'HOME' || !player.queuedCommand) return player;
    const result = deliverCommandToPlayer(player, player.queuedCommand, state.elapsedSec);
    commandsAdded += 1;
    delivered.push({ playerNumber: player.number, outcome: result.outcome });
    return result.player;
  });

  if (commandsAdded === 0) {
    return { state, delivered };
  }

  return {
    state: {
      ...state,
      players,
      stats: {
        ...state.stats,
        commandsGiven: state.stats.commandsGiven + commandsAdded,
        patternsLearned: countLearnedPatterns(players),
      },
    },
    delivered,
  };
}

export function findTriggeredInstruction(
  player: SandboxPlayer,
  state: SandboxMatchState,
  rng?: () => number
): ActiveOrder | null {
  if (player.side !== 'HOME' || player.role === 'GK' || player.sentOff) return null;
  if (player.activeOrder || player.memoryCooldown > 0) return null;
  if (state.ball.carrierId === player.id) return null;
  if (player.learnedInstructions.length === 0) return null;

  const currentBucket = getBallZoneBucket(state.ball.pos);

  const candidates = player.learnedInstructions
    .filter(
      (instr) =>
        (instr.status === 'LEARNED' || instr.status === 'PARTIAL') &&
        matchesSituationSnapshot(instr.situation, state, currentBucket, areBucketsCompatible)
    )
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'LEARNED' ? -1 : 1;
      return b.lastReinforcedSec - a.lastReinforcedSec;
    });

  const best = candidates[0];
  if (!best) return null;

  const baseResolvedTarget = resolveDynamicOrderTarget(
    best.situation.targetMode,
    best.targetPoint,
    best.relativeOffset,
    player,
    state
  );

  // Evita disparar corrida redundante se o jogador já estiver colado no alvo
  if (dist(player.pos, baseResolvedTarget) < 5) return null;

  // Quando rodando em partida (rng fornecido), aplica decisão probabilística e contextual
  // para evitar movimentos robotizados idênticos em 100% dos ataques (exceção: cobertura de goleiro 1x1).
  let resolvedTarget = baseResolvedTarget;
  if (rng && best.intent !== 'COVER_GK') {
    const opponentsNearTarget = state.players.filter(
      (o) => o.side !== player.side && !o.sentOff && o.role !== 'GK' && dist(o.pos, baseResolvedTarget) < 5.5
    ).length;
    const baseProb = best.status === 'LEARNED' ? 0.7 : 0.44;
    const spaceAdj = opponentsNearTarget === 0 ? 0.14 : opponentsNearTarget >= 2 ? -0.32 : -0.12;
    const triggerProb = clamp(baseProb + spaceAdj, 0.22, 0.85);

    if (rng() > triggerProb) {
      return null;
    }

    // Variação orgânica no ângulo/profundidade do movimento
    const jitterX = (rng() - 0.5) * 6.5;
    const jitterY = (rng() - 0.5) * 5.5;
    resolvedTarget = {
      x: clamp(baseResolvedTarget.x + jitterX, 4, PITCH_WIDTH - 4),
      y: clamp(baseResolvedTarget.y + jitterY, 4, PITCH_HEIGHT - 4),
    };
  }

  if (best.status === 'PARTIAL') {
    return {
      instructionId: best.id,
      intent: best.intent,
      phase: best.phase,
      targetMode: best.situation.targetMode,
      situationTag: best.situation.tag,
      origin: { ...player.pos },
      target: {
        x: clamp(player.pos.x + (resolvedTarget.x - player.pos.x) * 0.7, 2, PITCH_WIDTH - 2),
        y: clamp(player.pos.y + (resolvedTarget.y - player.pos.y) * 0.7, 2, PITCH_HEIGHT - 2),
      },
      relativeOffset: { ...best.relativeOffset },
      delayRemaining: 0.4,
      durationRemaining: 3.1,
      arrowTimer: 0.85,
      fromMemory: true,
      status: 'PARTIAL',
    };
  }

  return {
    instructionId: best.id,
    intent: best.intent,
    phase: best.phase,
    targetMode: best.situation.targetMode,
    situationTag: best.situation.tag,
    origin: { ...player.pos },
    target: resolvedTarget,
    relativeOffset: { ...best.relativeOffset },
    delayRemaining: 0,
    durationRemaining: 4.2,
    arrowTimer: 0.9,
    fromMemory: true,
    status: 'LEARNED',
  };
}

export function clearPlayerInstructions(
  state: SandboxMatchState,
  playerNumber: number
): SandboxMatchState {
  const players = state.players.map((p) => {
    if (p.side !== 'HOME' || p.number !== playerNumber) return p;
    return {
      ...p,
      learnedInstructions: [],
      situationalRules: [],
      activeOrder: null,
      queuedCommand: null,
      feedbackBadge: null,
      memoryCooldown: 0,
      holdForTargetTimer: 0,
      activeRuleHint: null,
    };
  });

  return {
    ...state,
    players,
    stats: {
      ...state.stats,
      patternsLearned: countLearnedPatterns(players),
    },
  };
}

export function forgetInstructionOrRule(
  state: SandboxMatchState,
  playerNumber: number,
  id: string
): SandboxMatchState {
  const players = state.players.map((p) => {
    if (p.side !== 'HOME' || p.number !== playerNumber) return p;
    return {
      ...p,
      learnedInstructions: p.learnedInstructions.filter((i) => i.id !== id),
      situationalRules: p.situationalRules.filter((r) => r.id !== id),
      activeOrder: p.activeOrder?.instructionId === id ? null : p.activeOrder,
    };
  });

  return {
    ...state,
    players,
    stats: {
      ...state.stats,
      patternsLearned: countLearnedPatterns(players),
    },
  };
}
