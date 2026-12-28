import {
  BallZoneBucket,
  OrderTargetMode,
  PITCH_HEIGHT,
  PITCH_WIDTH,
  SandboxMatchState,
  SandboxPlayer,
  TacticalIntentKind,
  TacticalSituationSnapshot,
  TacticalSituationTag,
  Vec2,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export const SITUATION_LABELS: Record<TacticalSituationTag, string> = {
  GK_EXPOSED_1V1: 'Goleiro 1×1',
  BOX_EMERGENCY_DEFENSE: 'Rival na área',
  HIGH_PRESS_BUILDUP: 'Saída rival',
  TRANSITION_COUNTER_RUN: 'Contra-ataque',
  ATTACK_CHANNEL_BEHIND_LINE: 'Posse no meio',
  SUPPORT_CARRIER_SHORT: 'Apoio curto',
  STRUCTURAL_POSITION_SHIFT: 'Mesma estrutura',
};

export function countHomeDefendersBetweenBallAndGoal(state: SandboxMatchState): number {
  let count = 0;
  for (const p of state.players) {
    if (p.side !== 'HOME' || p.number === 1) continue;
    if (p.pos.x < state.ball.pos.x + 4 && Math.abs(p.pos.y - state.ball.pos.y) < 18) {
      count += 1;
    }
  }
  return count;
}

export function isGkExposed1v1(state: SandboxMatchState): boolean {
  const awayThreatening =
    state.possession === 'AWAY' ||
    (state.ball.mode === 'LOOSE' && state.ball.lastTouchSide === 'AWAY');
  if (!awayThreatening) return false;
  if (state.ball.pos.x >= 34) return false;
  return countHomeDefendersBetweenBallAndGoal(state) <= 1;
}

export function captureSituationSnapshot(
  state: SandboxMatchState,
  player: SandboxPlayer,
  targetPoint: Vec2,
  baseIntent: TacticalIntentKind,
  ballBucket: BallZoneBucket
): { snapshot: TacticalSituationSnapshot; resolvedIntent: TacticalIntentKind } {
  const phase = state.possession === 'HOME' ? 'ATTACK' : 'DEFENSE';
  const defendersBehindBall = countHomeDefendersBetweenBallAndGoal(state);
  const carrier = state.ball.carrierId
    ? state.players.find((p) => p.id === state.ball.carrierId) ?? null
    : null;

  let tag: TacticalSituationTag = 'STRUCTURAL_POSITION_SHIFT';
  let resolvedIntent: TacticalIntentKind = baseIntent;
  let targetMode: OrderTargetMode = 'BLENDED_TARGET';

  if (
    phase === 'DEFENSE' &&
    isGkExposed1v1(state) &&
    (targetPoint.x < 34 || targetPoint.x < player.pos.x - 4)
  ) {
    tag = 'GK_EXPOSED_1V1';
    resolvedIntent = 'COVER_GK';
    targetMode = 'DYNAMIC_COVER_CARRIER';
  } else if (phase === 'DEFENSE' && state.ball.pos.x < 28 && targetPoint.x < 34) {
    tag = 'BOX_EMERGENCY_DEFENSE';
    resolvedIntent = 'COVER_GK';
    targetMode = 'DYNAMIC_COVER_CARRIER';
  } else if (phase === 'DEFENSE' && state.ball.pos.x > 64) {
    tag = 'HIGH_PRESS_BUILDUP';
    resolvedIntent = 'PRESS_TARGET';
    targetMode = 'RELATIVE_TO_BALL';
  } else if (phase === 'ATTACK' && baseIntent === 'RUN_CHANNEL' && state.ball.pos.x < 50) {
    tag = 'TRANSITION_COUNTER_RUN';
    resolvedIntent = 'RUN_CHANNEL';
    targetMode = 'BLENDED_TARGET';
  } else if (phase === 'ATTACK' && baseIntent === 'RUN_CHANNEL') {
    tag = 'ATTACK_CHANNEL_BEHIND_LINE';
    resolvedIntent = 'RUN_CHANNEL';
    targetMode = 'BLENDED_TARGET';
  } else if (phase === 'ATTACK' && baseIntent === 'DROP_SHORT') {
    tag = 'SUPPORT_CARRIER_SHORT';
    resolvedIntent = 'DROP_SHORT';
    targetMode = 'RELATIVE_TO_BALL';
  }

  return {
    snapshot: {
      tag,
      phase,
      ballPos: { ...state.ball.pos },
      ballBucket,
      defendersBehindBall,
      carrierNumber: carrier?.number ?? null,
      targetMode,
      summaryLabel: SITUATION_LABELS[tag],
    },
    resolvedIntent,
  };
}

export function matchesSituationSnapshot(
  snapshot: TacticalSituationSnapshot,
  state: SandboxMatchState,
  currentBucket: BallZoneBucket,
  areBucketsCompatibleFn: (a: BallZoneBucket, b: BallZoneBucket) => boolean
): boolean {
  const currentPhase = state.possession === 'HOME' ? 'ATTACK' : 'DEFENSE';
  if (currentPhase !== snapshot.phase) return false;

  switch (snapshot.tag) {
    case 'GK_EXPOSED_1V1':
      // Estrito: só volta a cobrir se o goleiro estiver novamente no 1x1!
      return isGkExposed1v1(state);
    case 'BOX_EMERGENCY_DEFENSE':
      return (
        state.ball.pos.x < 28 &&
        Math.abs(state.ball.pos.y - snapshot.ballPos.y) <= 18
      );
    case 'HIGH_PRESS_BUILDUP':
      return state.ball.pos.x > 62;
    case 'TRANSITION_COUNTER_RUN':
      return state.ball.pos.x > 18 && state.ball.pos.x < 58;
    case 'ATTACK_CHANNEL_BEHIND_LINE':
      return (
        areBucketsCompatibleFn(snapshot.ballBucket, currentBucket) &&
        dist(state.ball.pos, snapshot.ballPos) <= 28
      );
    case 'SUPPORT_CARRIER_SHORT':
      return dist(state.ball.pos, snapshot.ballPos) <= 22;
    case 'STRUCTURAL_POSITION_SHIFT':
      return (
        dist(state.ball.pos, snapshot.ballPos) <= 18 &&
        Math.abs(countHomeDefendersBetweenBallAndGoal(state) - snapshot.defendersBehindBall) <= 2
      );
    default:
      return false;
  }
}

export function resolveDynamicOrderTarget(
  targetMode: OrderTargetMode,
  baseTarget: Vec2,
  relativeOffset: Vec2,
  player: SandboxPlayer,
  state: SandboxMatchState
): Vec2 {
  if (targetMode === 'DYNAMIC_COVER_CARRIER') {
    return {
      x: clamp(state.ball.pos.x - 4.5, 6.5, 29),
      y: clamp(state.ball.pos.y * 0.72 + 32.5 * 0.28, 12, 53),
    };
  }
  if (targetMode === 'RELATIVE_TO_BALL') {
    return {
      x: clamp(state.ball.pos.x * 0.55 + baseTarget.x * 0.45, 3, PITCH_WIDTH - 3),
      y: clamp(state.ball.pos.y * 0.55 + baseTarget.y * 0.45, 3, PITCH_HEIGHT - 3),
    };
  }
  return {
    x: clamp(baseTarget.x * 0.65 + (player.pos.x + relativeOffset.x) * 0.35, 2, PITCH_WIDTH - 2),
    y: clamp(baseTarget.y * 0.65 + (player.pos.y + relativeOffset.y) * 0.35, 2, PITCH_HEIGHT - 2),
  };
}
