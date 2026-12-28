import {
  ActiveOrder,
  BallZoneBucket,
  ComprehensionStatus,
  LearnedInstruction,
  PITCH_HEIGHT,
  PITCH_WIDTH,
  SandboxMatchState,
  SandboxPlayer,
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
};

export const STATUS_LABELS: Record<ComprehensionStatus, string> = {
  CONFUSED: 'Confuso',
  PARTIAL: 'Parcial',
  LEARNED: 'Aprendido',
};

export function getBallZoneBucket(ballPos: Vec2): BallZoneBucket {
  if (ballPos.x < 33) return 'OWN_THIRD';
  const lane = ballPos.y < 22 ? 'LEFT' : ballPos.y > 43 ? 'RIGHT' : 'CENTER';
  if (ballPos.x < 67) {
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
  if (playerNumber === 1) return null; // Goleiro não recebe instrução de arrasto na V0
  const player = state.players.find((p) => p.side === 'HOME' && p.number === playerNumber);
  if (!player) return null;

  const targetPoint: Vec2 = {
    x: clamp(rawTargetPoint.x, 2, PITCH_WIDTH - 2),
    y: clamp(rawTargetPoint.y, 2, PITCH_HEIGHT - 2),
  };

  const dx = targetPoint.x - player.pos.x;
  const dy = targetPoint.y - player.pos.y;
  if (Math.hypot(dx, dy) < 3) return null;

  const phase = state.possession === 'HOME' ? 'ATTACK' : 'DEFENSE';
  const movesInward =
    Math.abs(targetPoint.y - PITCH_HEIGHT / 2) < Math.abs(player.pos.y - PITCH_HEIGHT / 2) - 1.5;

  let intent: TacticalIntentKind = 'HOLD_POSITION';
  if (phase === 'DEFENSE') {
    intent = 'PRESS_TARGET';
  } else if (dx >= 5 && (targetPoint.x >= 62 || movesInward)) {
    intent = 'RUN_CHANNEL';
  } else if (dx <= -5) {
    intent = 'DROP_SHORT';
  }

  return {
    id: `cmd_${playerNumber}_${Math.round(state.elapsedSec * 100)}_${Math.round(targetPoint.x)}_${Math.round(targetPoint.y)}`,
    playerNumber,
    phase,
    ballContext: getBallZoneBucket(state.ball.pos),
    intent,
    originSnapshot: { ...player.pos },
    targetPoint,
    relativeOffset: { x: dx, y: dy },
    source: 'DRAG',
    createdAtSec: state.elapsedSec,
  };
}

function isSimilarInstruction(existing: LearnedInstruction, command: TacticalCommand): boolean {
  if (existing.phase !== command.phase) return false;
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
      origin: { ...player.pos },
      target: { ...command.targetPoint },
      delayRemaining: 0,
      durationRemaining: 4.5,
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
      origin: { ...player.pos },
      target: partialTarget,
      delayRemaining: 0.35,
      durationRemaining: 3.2,
      fromMemory: false,
      status: 'PARTIAL',
    };
  } else {
    symbol = '?';
    // Confuso: não executa a corrida agora; precisa repetir para compreender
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
  if (idx < 0 || command.playerNumber === 1) {
    return { state, outcome: 'IGNORED', comprehension: 0 };
  }

  const targetPlayer = state.players[idx];

  // Na pausa tática: anti-cheese — apenas 1 seta enfileirada por jogador (substitui anterior)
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

  // Guarda anti-duplo-drop no mesmo instante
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
  state: SandboxMatchState
): ActiveOrder | null {
  if (player.side !== 'HOME' || player.number === 1) return null;
  if (player.activeOrder || player.memoryCooldown > 0) return null;
  if (state.ball.carrierId === player.id) return null;
  if (player.learnedInstructions.length === 0) return null;

  const phase = state.possession === 'HOME' ? 'ATTACK' : 'DEFENSE';
  const currentBucket = getBallZoneBucket(state.ball.pos);

  const candidates = player.learnedInstructions
    .filter(
      (instr) =>
        (instr.status === 'LEARNED' || instr.status === 'PARTIAL') &&
        instr.phase === phase &&
        areBucketsCompatible(instr.ballContext, currentBucket)
    )
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'LEARNED' ? -1 : 1;
      return b.lastReinforcedSec - a.lastReinforcedSec;
    });

  const best = candidates[0];
  if (!best) return null;

  const blendedX = clamp(
    best.targetPoint.x * 0.65 + (player.pos.x + best.relativeOffset.x) * 0.35,
    2,
    PITCH_WIDTH - 2
  );
  const blendedY = clamp(
    best.targetPoint.y * 0.65 + (player.pos.y + best.relativeOffset.y) * 0.35,
    2,
    PITCH_HEIGHT - 2
  );

  // Evita disparar corrida redundante se o jogador já estiver colado no alvo
  if (dist(player.pos, { x: blendedX, y: blendedY }) < 5) return null;

  if (best.status === 'PARTIAL') {
    return {
      instructionId: best.id,
      intent: best.intent,
      origin: { ...player.pos },
      target: {
        x: clamp(player.pos.x + (blendedX - player.pos.x) * 0.7, 2, PITCH_WIDTH - 2),
        y: clamp(player.pos.y + (blendedY - player.pos.y) * 0.7, 2, PITCH_HEIGHT - 2),
      },
      delayRemaining: 0.4,
      durationRemaining: 3.1,
      fromMemory: true,
      status: 'PARTIAL',
    };
  }

  return {
    instructionId: best.id,
    intent: best.intent,
    origin: { ...player.pos },
    target: { x: blendedX, y: blendedY },
    delayRemaining: 0,
    durationRemaining: 4.2,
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
      activeOrder: null,
      queuedCommand: null,
      feedbackBadge: null,
      memoryCooldown: 0,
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
