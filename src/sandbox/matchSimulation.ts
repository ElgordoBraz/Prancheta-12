import {
  BALL_PHYSICS_CALIBRATION,
  DECISION_CALIBRATION,
  OFFBALL_RUN_TRIGGERS,
  OFFENSIVE_AI_CALIBRATION,
  SET_PIECE_CALIBRATION,
} from './calibration';
import {
  buildOpponentActiveOrders,
  buildOpponentRoleDirectives,
  getOpponentProfile,
  getOpponentSummary,
} from './opponents';
import {
  computeBaseAnchor,
  createInitialBench,
  createInitialPlayers,
  getKickoffPositionForPlayer,
  swapStarterAndBench,
} from './teams';
import { isGkExposed1v1, resolveDynamicOrderTarget } from './situationDetector';
import { findTriggeredInstruction } from './tacticalCommands';
import { matchesRoleGroup } from './tacticalVoiceParser';
import {
  BALL_RADIUS,
  BallTrajectoryKind,
  DirectivePhase,
  FreeKickDecision,
  GOAL_BOTTOM_Y,
  GOAL_TOP_Y,
  MatchEventBanner,
  MatchEventPulse,
  PendingRestart,
  PITCH_HEIGHT,
  PITCH_MID_X,
  PITCH_MID_Y,
  PITCH_WIDTH,
  PLAYER_RADIUS,
  RoleDirectiveBehavior,
  SANDBOX_MATCH_DURATION_SEC,
  SandboxMatchState,
  SandboxPlayer,
  TeamOrderId,
  TeamSide,
  Vec2,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const RESET_PASS_RHYTHM = {
  lastPasserId: null as string | null,
  lastPasserPos: null as Vec2 | null,
  lastPassTimeSec: -10,
  stagnantPassCount: 0,
  lastPassBallX: null as number | null,
};

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function normalize(v: Vec2): Vec2 {
  const m = Math.hypot(v.x, v.y);
  if (m < 0.0001) return { x: 0, y: 0 };
  return { x: v.x / m, y: v.y / m };
}

function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 0.0001) return dist(p, a);
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

function playerMaxSpeed(player: SandboxPlayer): number {
  return 4.6 + (player.attributes.speed / 100) * 4.4;
}

function hasTeamOrder(
  state: SandboxMatchState,
  id: TeamOrderId,
  side: TeamSide = 'HOME'
): boolean {
  const list = side === 'HOME' ? state.activeTeamOrders : state.opponentTeamOrders;
  return list.some((o) => o.id === id);
}

function hasRoleBehavior(
  state: SandboxMatchState,
  player: SandboxPlayer,
  behavior: RoleDirectiveBehavior,
  phase: DirectivePhase
): boolean {
  const list = player.side === 'HOME' ? state.roleDirectives : state.opponentRoleDirectives;
  return list.some(
    (d) =>
      d.behavior === behavior &&
      (d.phase === 'BOTH' || d.phase === phase) &&
      matchesRoleGroup(player, d.targetGroup)
  );
}

export function createSandboxMatch(opponentIndex = 0): SandboxMatchState {
  const profile = getOpponentProfile(opponentIndex);
  const safeIndex =
    ((Math.floor(opponentIndex) % 5) + 5) % 5;
  const players = createInitialPlayers(opponentIndex);
  const bench = createInitialBench();
  const home10 = players.find((p) => p.side === 'HOME' && p.number === 10)!;

  return {
    elapsedSec: 0,
    remainingSec: SANDBOX_MATCH_DURATION_SEC,
    paused: true,
    hasStarted: false,
    finished: false,
    speedMultiplier: 1,
    homeFormation: '4-2-3-1',
    activeTeamOrders: [],
    roleDirectives: [],
    matchNumber: 1,
    opponentIndex: safeIndex,
    opponent: getOpponentSummary(profile),
    opponentTeamOrders: buildOpponentActiveOrders(profile),
    opponentRoleDirectives: buildOpponentRoleDirectives(profile),
    matchHistory: [],
    possession: 'HOME',
    homeScore: 0,
    awayScore: 0,
    players,
    bench,
    subsUsed: 0,
    maxSubs: 5,
    freeKickTakerNumber: 10,
    ball: {
      pos: { x: home10.pos.x + 1.25, y: home10.pos.y },
      vel: { x: 0, y: 0 },
      z: 0,
      vz: 0,
      trajectoryKind: 'GROUND',
      mode: 'CARRIED',
      carrierId: home10.id,
      passTargetId: null,
      lastTouchSide: 'HOME',
      isShot: false,
      trail: [],
      offsideFlagged: false,
      offsideTargetId: null,
      offsideLineX: null,
      offsideSpot: null,
    },
    decisionTimer: 0.24,
    tackleCooldown: 0.4,
    ...RESET_PASS_RHYTHM,
    restartTimer: 0,
    pendingRestart: null,
    goalBanner: null,
    eventBanner: null,
    offsideLineVisual: null,
    wallSpots: [],
    lastEvent: null,
    stats: {
      homeShots: 0,
      awayShots: 0,
      homePossessionSec: 0,
      awayPossessionSec: 0,
      commandsGiven: 0,
      patternsLearned: 0,
      homeFouls: 0,
      awayFouls: 0,
      homeOffsides: 0,
      awayOffsides: 0,
      homeCards: 0,
      awayCards: 0,
      homeCorners: 0,
      awayCorners: 0,
      homeThrowIns: 0,
      awayThrowIns: 0,
    },
  };
}

export function makeSandboxSubstitution(
  state: SandboxMatchState,
  outPlayerId: string,
  inBenchPlayerId: string
): SandboxMatchState {
  if (state.subsUsed >= state.maxSubs) return state;
  const outgoing = state.players.find((p) => p.side === 'HOME' && p.id === outPlayerId);
  if (!outgoing || outgoing.sentOff) return state;
  const updated = swapStarterAndBench(state, outPlayerId, inBenchPlayerId, false);
  if (updated === state) return state;
  return {
    ...updated,
    subsUsed: state.subsUsed + 1,
  };
}

function resetPositionsForKickoff(
  players: SandboxPlayer[],
  kickoffSide: TeamSide
): { players: SandboxPlayer[]; carrierId: string; ballPos: Vec2 } {
  const updated = players.map((p) => {
    if (p.sentOff) return p;
    const start = getKickoffPositionForPlayer(p);
    return {
      ...p,
      pos: start,
      vel: { x: 0, y: 0 },
      facing: p.side === 'HOME' ? 0 : Math.PI,
      activeOrder: null,
      memoryCooldown: p.side === 'HOME' ? 1.5 : 0,
      holdForTargetTimer: 0,
      activeRuleHint: null,
    };
  });

  const carrier =
    updated.find((p) => p.side === kickoffSide && !p.sentOff && ['MEI', 'SA', 'MC'].includes(p.role)) ??
    updated.find((p) => p.side === kickoffSide && !p.sentOff && p.role !== 'GK') ??
    updated.find((p) => p.side === kickoffSide && !p.sentOff)!;
  carrier.pos = { x: kickoffSide === 'HOME' ? 49.5 : 55.5, y: PITCH_MID_Y };

  const ballPos = {
    x: carrier.pos.x + (kickoffSide === 'HOME' ? 1.25 : -1.25),
    y: carrier.pos.y,
  };

  return { players: updated, carrierId: carrier.id, ballPos };
}

/**
 * Calcula a linha do penúltimo adversário ativo (regra FIFA de impedimento).
 * Para HOME (atacando -> 105): maior X é GK, segundo maior X é o último defensor.
 * Para AWAY (atacando -> 0): menor X é GK, segundo menor X é o último defensor.
 */
export function computeOffsideLineX(
  players: SandboxPlayer[],
  attackingSide: TeamSide
): number {
  const defenders = players.filter((p) => p.side !== attackingSide && !p.sentOff);
  if (defenders.length < 2) return attackingSide === 'HOME' ? PITCH_WIDTH : 0;

  if (attackingSide === 'HOME') {
    const sorted = defenders.map((d) => d.pos.x).sort((a, b) => b - a);
    return Math.max(PITCH_MID_X, sorted[1]);
  }
  const sorted = defenders.map((d) => d.pos.x).sort((a, b) => a - b);
  return Math.min(PITCH_MID_X, sorted[1]);
}

function isPlayerOffsideAtPass(
  mate: SandboxPlayer,
  ballPos: Vec2,
  attackingSide: TeamSide,
  offsideLineX: number
): boolean {
  if (attackingSide === 'HOME') {
    return (
      mate.pos.x > PITCH_MID_X &&
      mate.pos.x > ballPos.x + 0.5 &&
      mate.pos.x > offsideLineX + 0.35
    );
  }
  return (
    mate.pos.x < PITCH_MID_X &&
    mate.pos.x < ballPos.x - 0.5 &&
    mate.pos.x < offsideLineX - 0.35
  );
}

function pickSetPieceTaker(
  players: SandboxPlayer[],
  side: TeamSide,
  preferredNumber: number
): SandboxPlayer {
  const active = players.filter((p) => p.side === side && !p.sentOff && p.role !== 'GK');
  if (side === 'HOME') {
    const preferred = active.find((p) => p.number === preferredNumber);
    if (preferred) return preferred;
  }
  return (
    active.sort((a, b) => b.attributes.freeKick - a.attributes.freeKick)[0] ??
    players.find((p) => p.side === side && !p.sentOff)!
  );
}

function isInsidePenaltyBox(pos: Vec2, defendingSide: TeamSide): boolean {
  const inY = pos.y >= 13.84 && pos.y <= 54.16;
  if (!inY) return false;
  return defendingSide === 'HOME' ? pos.x <= 16.5 : pos.x >= PITCH_WIDTH - 16.5;
}

function getActiveSituationalRule(
  player: SandboxPlayer,
  action: SandboxPlayer['situationalRules'][number]['action']
) {
  return (
    player.situationalRules
      .filter((r) => r.action === action && (r.status === 'LEARNED' || r.status === 'PARTIAL'))
      .sort((a, b) => (a.status === 'LEARNED' ? -1 : b.status === 'LEARNED' ? 1 : 0))[0] ?? null
  );
}

function computeZoneThreat(pos: Vec2, side: TeamSide): number {
  const attackX = side === 'HOME' ? pos.x : PITCH_WIDTH - pos.x;
  const absY = Math.abs(pos.y - PITCH_MID_Y);
  const xNorm = clamp(attackX / PITCH_WIDTH, 0, 1);
  let xt = 0.02 + Math.pow(xNorm, 2.2) * 0.42;

  if (attackX >= 74 && attackX < 89 && absY < 14) {
    // Zona 14 (central na entrada da área)
    xt += 0.14 * (1 - absY / 14);
  }
  if (attackX >= 88.5 && absY <= 20.16) {
    // Grande área adversária
    xt += 0.32 * Math.max(0.15, 1 - absY / 24) + ((attackX - 88.5) / 16.5) * 0.16;
  } else if (attackX >= 80 && absY >= 16 && absY <= 31) {
    // Bolsões de cruzamento no terço final
    xt += 0.08;
  }
  if (attackX < 20) {
    xt -= 0.02;
  }
  return clamp(xt, 0.01, 1.0);
}

function hasOpenFrontSpace(
  carrier: SandboxPlayer,
  opponents: SandboxPlayer[],
  attackDir: number,
  distToGoal: number,
  nearestOppDist: number
): boolean {
  if (carrier.role === 'GK' || distToGoal <= 18 || nearestOppDist <= 5.2) {
    return false;
  }
  for (const opp of opponents) {
    if (opp.role === 'GK') continue;
    const dxAhead = (opp.pos.x - carrier.pos.x) * attackDir;
    if (
      dxAhead >= -0.8 &&
      dxAhead <= OFFENSIVE_AI_CALIBRATION.frontConeLengthM &&
      Math.abs(opp.pos.y - carrier.pos.y) <= OFFENSIVE_AI_CALIBRATION.frontConeHalfWidthM
    ) {
      return false;
    }
  }
  return true;
}

function chooseCarrierAction(
  carrier: SandboxPlayer,
  state: SandboxMatchState,
  rng: () => number
): {
  type: 'SHOOT' | 'PASS' | 'CARRY';
  target?: Vec2;
  targetPlayer?: SandboxPlayer;
  speed?: number;
  trajectoryKind?: BallTrajectoryKind;
  initialVz?: number;
  holdForTarget?: boolean;
  ruleHint?: string | null;
} {
  const isHome = carrier.side === 'HOME';
  const attackDir = isHome ? 1 : -1;
  const oppGoalX = isHome ? PITCH_WIDTH : 0;
  const distToGoal = Math.abs(oppGoalX - carrier.pos.x);

  const opponents = state.players.filter((p) => p.side !== carrier.side && !p.sentOff);
  const teammates = state.players.filter(
    (p) => p.side === carrier.side && p.id !== carrier.id && !p.sentOff
  );

  const teamPossessionShort = hasTeamOrder(state, 'POSSESSION_SHORT', carrier.side);
  const teamFastCounter = hasTeamOrder(state, 'FAST_COUNTER', carrier.side);
  const teamAllOutAttack = hasTeamOrder(state, 'ALL_OUT_ATTACK', carrier.side);
  const teamWidePlay = hasTeamOrder(state, 'WIDE_PLAY', carrier.side);
  const teamCompactCenter = hasTeamOrder(state, 'COMPACT_CENTER', carrier.side);
  const teamNoLongShots = hasTeamOrder(state, 'NO_LONG_SHOTS', carrier.side);
  const teamShootDistance = hasTeamOrder(state, 'SHOOT_FROM_DISTANCE', carrier.side);
  const carrierOverlap = hasRoleBehavior(state, carrier, 'OVERLAP_AS_WINGER', 'ATTACK');
  const carrierInverted = hasRoleBehavior(state, carrier, 'INVERT_INSIDE', 'ATTACK');
  const roleNoLongShots = hasRoleBehavior(state, carrier, 'NO_LONG_SHOTS', 'ATTACK');

  const offsideLineX = computeOffsideLineX(state.players, carrier.side);
  const carrierOnWing = Math.abs(carrier.pos.y - PITCH_MID_Y) > 16;

  let nearestOppDist = Infinity;
  let nearestOpp: SandboxPlayer | null = null;
  let centralCongestion = 0;
  for (const opp of opponents) {
    if (opp.role === 'GK') continue;
    const d = dist(carrier.pos, opp.pos);
    if (d < nearestOppDist) {
      nearestOppDist = d;
      nearestOpp = opp;
    }
    if (
      (opp.pos.x - carrier.pos.x) * attackDir > 0 &&
      (opp.pos.x - carrier.pos.x) * attackDir < 18 &&
      Math.abs(opp.pos.y - PITCH_MID_Y) < 15
    ) {
      centralCongestion += 1;
    }
  }

  const holdPassRule = isHome ? getActiveSituationalRule(carrier, 'HOLD_AND_PASS_ON_OPENING') : null;
  const firstTimeRule = isHome ? getActiveSituationalRule(carrier, 'PASS_FIRST_TIME') : null;
  const shootRule = isHome ? getActiveSituationalRule(carrier, 'SHOOT_AGGRESSIVE') : null;
  const noLongShotsRule = isHome ? getActiveSituationalRule(carrier, 'NO_LONG_SHOTS') : null;
  const dribbleRule = isHome ? getActiveSituationalRule(carrier, 'DRIBBLE_TAKE_ON') : null;
  const forbidLongShots = Boolean(noLongShotsRule || roleNoLongShots || (teamNoLongShots && !shootRule));

  // Regra prioritária: segurar bola e tocar quando o companheiro passando tiver linha limpa
  if (holdPassRule && carrier.role !== 'GK') {
    const targetMate = holdPassRule.targetPlayerNumber
      ? teammates.find((t) => t.number === holdPassRule.targetPlayerNumber)
      : teammates
          .filter((t) => t.role !== 'GK' && t.pos.x >= carrier.pos.x - 10)
          .sort((a, b) => b.vel.x - a.vel.x)[0];

    if (targetMate) {
      const matePassing =
        targetMate.vel.x > 1.2 ||
        targetMate.pos.x > carrier.pos.x - 6 ||
        targetMate.activeOrder !== null;
      const dMate = dist(carrier.pos, targetMate.pos);

      if (matePassing && dMate >= 4.0 && dMate <= 48) {
        const passSpeed = 18 + (carrier.attributes.passing / 100) * 7.5;
        const flightTime = clamp(dMate / passSpeed, 0.22, 1.35);
        const leadTarget: Vec2 = {
          x: clamp(targetMate.pos.x + targetMate.vel.x * flightTime * 0.72 + attackDir * 1.5, 4, PITCH_WIDTH - 4),
          y: clamp(targetMate.pos.y + targetMate.vel.y * flightTime * 0.55, 4, PITCH_HEIGHT - 4),
        };

        let laneBlocked = false;
        for (const opp of opponents) {
          if (opp.role === 'GK') continue;
          if (pointToSegmentDist(opp.pos, carrier.pos, leadTarget) < 3.0) {
            laneBlocked = true;
            break;
          }
        }

        if (!laneBlocked) {
          return {
            type: 'PASS',
            target: leadTarget,
            targetPlayer: targetMate,
            speed: passSpeed + 1.2,
            trajectoryKind: 'GROUND',
            initialVz: 0,
            ruleHint: `Passe p/ #${targetMate.number}`,
          };
        }

        const maxHold = holdPassRule.status === 'LEARNED' ? 1.85 : 0.95;
        if (carrier.holdForTargetTimer < maxHold && nearestOppDist > 2.4) {
          let awayX = 0;
          let awayY = 0;
          if (nearestOpp) {
            const away = normalize({
              x: carrier.pos.x - nearestOpp.pos.x,
              y: carrier.pos.y - nearestOpp.pos.y,
            });
            awayX = away.x * 3.5;
            awayY = away.y * 4.5;
          }
          return {
            type: 'CARRY',
            holdForTarget: true,
            ruleHint: `Segurando p/ #${targetMate.number}`,
            target: {
              x: clamp(carrier.pos.x + attackDir * 2.5 + awayX, 6, PITCH_WIDTH - 6),
              y: clamp(carrier.pos.y + awayY, 6, PITCH_HEIGHT - 6),
            },
          };
        }
      }
    }
  }

  // Cruzamento da linha de fundo quando um jogador aberto (ou lateral em ultrapassagem) chega perto da área rival
  const crossDist = carrierOverlap
    ? DECISION_CALIBRATION.finalThirdCrossOverlapDistM
    : DECISION_CALIBRATION.finalThirdCrossDistM;
  const inCrossZone =
    carrierOnWing &&
    distToGoal < crossDist &&
    (teamWidePlay ||
      carrierOverlap ||
      nearestOppDist < 7.5 ||
      rng() < DECISION_CALIBRATION.finalThirdCrossProb);
  if (inCrossZone && carrier.role !== 'GK') {
    const boxTargets = teammates
      .filter(
        (m) =>
          m.role !== 'GK' &&
          Math.abs(oppGoalX - m.pos.x) < 23 &&
          Math.abs(m.pos.y - PITCH_MID_Y) < 16
      )
      .sort((a, b) => Math.abs(a.pos.y - PITCH_MID_Y) - Math.abs(b.pos.y - PITCH_MID_Y));

    const targetMate = boxTargets[0];
    if (targetMate) {
      const passSpeed = 20 + (carrier.attributes.passing / 100) * 6.5;
      const aim: Vec2 = {
        x: clamp(targetMate.pos.x + attackDir * 2.5, 4, PITCH_WIDTH - 4),
        y: clamp(targetMate.pos.y + (rng() - 0.5) * 2.5, 8, PITCH_HEIGHT - 8),
      };
      const crossDistM = dist(carrier.pos, aim);
      const crossFlight = clamp(crossDistM / Math.max(12, passSpeed), 0.9, 2.0);
      const crossVz = clamp(0.5 * BALL_PHYSICS_CALIBRATION.gravityMps2 * crossFlight, 9.2, 12.6);
      return {
        type: 'PASS',
        target: aim,
        targetPlayer: targetMate,
        speed: passSpeed,
        trajectoryKind: 'CROSS',
        initialVz: crossVz,
        ruleHint: 'Cruzamento',
      };
    }
  }

  // 1. Finalização na área ou zona perigosa (calibrado pela distribuição real P75–P85 StatsBomb)
  const yDistFromCenter = Math.abs(carrier.pos.y - PITCH_MID_Y);
  const baseShootRange =
    forbidLongShots
      ? 16.5
      : shootRule || teamAllOutAttack || teamShootDistance
        ? DECISION_CALIBRATION.shootRangeAggressiveM
        : DECISION_CALIBRATION.shootRangeM;
  const shootWidth =
    forbidLongShots
      ? Math.min(DECISION_CALIBRATION.shootWidthM, 13.5)
      : shootRule || teamAllOutAttack || teamShootDistance
        ? DECISION_CALIBRATION.shootWidthM + 4.5
        : DECISION_CALIBRATION.shootWidthM;
  const allowOpenLongShot =
    !forbidLongShots &&
    distToGoal < (shootRule || teamShootDistance ? 35 : DECISION_CALIBRATION.longShotOpenRangeM) &&
    yDistFromCenter < 11.5 &&
    nearestOppDist > 3.8;
  const inShootZone =
    ((distToGoal < baseShootRange && yDistFromCenter < shootWidth) || allowOpenLongShot) &&
    !((teamWidePlay || carrierOverlap) && carrierOnWing && distToGoal > 14);

  if (inShootZone && carrier.role !== 'GK') {
    const gk = opponents.find((p) => p.role === 'GK');
    const preferTop = gk ? gk.pos.y > PITCH_MID_Y : rng() < 0.5;
    const skillFactor = carrier.attributes.shooting / 100;
    const spread = (rng() - 0.5) * (2.6 + (1 - skillFactor) * 3.4);
    const aimY = clamp(
      (preferTop ? GOAL_TOP_Y + 1.25 : GOAL_BOTTOM_Y - 1.25) + spread,
      GOAL_TOP_Y - 1.25,
      GOAL_BOTTOM_Y + 1.25
    );
    const shotSpeed = 26 + skillFactor * 11;
    const isHighShot = distToGoal > 17 || rng() < 0.42;
    return {
      type: 'SHOOT',
      target: { x: oppGoalX, y: aimY },
      speed: shotSpeed,
      trajectoryKind: isHighShot ? 'SHOT_HIGH' : 'SHOT_LOW',
      initialVz: isHighShot ? 4.4 + rng() * 2.0 : 1.3 + rng() * 1.0,
      ruleHint: shootRule ? 'Finalizando' : null,
    };
  }

  // 2. Avaliar passes (anti-ping-pong, impaciência, xT, quebra de linha, entrada na área e viradas)
  const oppSide: TeamSide = carrier.side === 'HOME' ? 'AWAY' : 'HOME';
  const carrierXT = computeZoneThreat(carrier.pos, carrier.side);
  const carrierInOppBox = isInsidePenaltyBox(carrier.pos, oppSide);
  const frontSpaceClear = hasOpenFrontSpace(carrier, opponents, attackDir, distToGoal, nearestOppDist);
  const carrierLaneCongestion = opponents.filter(
    (opp) =>
      opp.role !== 'GK' &&
      dist(opp.pos, carrier.pos) < 15 &&
      Math.abs(opp.pos.y - carrier.pos.y) < 14
  ).length;
  const sinceLastPass = state.elapsedSec - (state.lastPassTimeSec ?? -10);
  const stagnantCount = state.stagnantPassCount ?? 0;
  const impatient = stagnantCount >= OFFENSIVE_AI_CALIBRATION.impatiencePassThreshold;
  const impatienceScale = impatient ? Math.min(2.0, 1 + (stagnantCount - 2) * 0.35) : 0;

  let bestTeammate: SandboxPlayer | null = null;
  let bestScore = -Infinity;
  let bestPassTarget: Vec2 = carrier.pos;
  let bestLaneRisk = 0;
  let bestIsSwitch = false;
  let bestPassProgress = 0;
  let bestLineBreakBonus = 0;
  let bestXtGain = 0;
  let bestTargetInOppBox = false;
  let bestMateWide = false;
  let bestIsRealOneTwo = false;
  let bestIsDepthThreat = false;

  for (const mate of teammates) {
    if (mate.role === 'GK' && distToGoal < 74) continue;
    const d = dist(carrier.pos, mate.pos);
    const maxPassDist = teamWidePlay ? 58 : 48;
    if (d < 4.5 || d > maxPassDist) continue;

    const progress = (mate.pos.x - carrier.pos.x) * attackDir;
    if (progress < -18 && nearestOppDist > 5.5) continue;

    const isMakingChannelRun =
      mate.activeOrder?.intent === 'RUN_CHANNEL' &&
      mate.activeOrder.delayRemaining <= 0.15;

    const mateWide = Math.abs(mate.pos.y - PITCH_MID_Y) > 17;
    const mateCentral = Math.abs(mate.pos.y - PITCH_MID_Y) < 14;
    const isSwitch =
      Math.sign(mate.pos.y - PITCH_MID_Y) !== Math.sign(carrier.pos.y - PITCH_MID_Y) &&
      Math.abs(mate.pos.y - carrier.pos.y) > 26;

    const offsideNow = isPlayerOffsideAtPass(mate, state.ball.pos, carrier.side, offsideLineX);
    // Jogadores de QI alto evitam passar em impedimento óbvio
    const offsidePenalty = offsideNow ? (carrier.attributes.tacticalIQ >= 65 ? 36 : 12) : 0;

    const isDynamicDepthRun =
      !isMakingChannelRun &&
      ['CA', 'SA', 'PE', 'PD'].includes(mate.role) &&
      mate.vel.x * attackDir > 3.2 &&
      progress >= 9 &&
      !offsideNow;

    const passSpeed = 17 + (carrier.attributes.passing / 100) * 7.5;
    const flightTime = clamp(d / passSpeed, 0.25, 1.5);
    const leadTarget: Vec2 = isMakingChannelRun
      ? {
          x: clamp(mate.pos.x + mate.vel.x * flightTime * 0.8 + attackDir * 2.2, 4, PITCH_WIDTH - 4),
          y: clamp(mate.pos.y + mate.vel.y * flightTime * 0.6, 4, PITCH_HEIGHT - 4),
        }
      : isDynamicDepthRun
        ? {
            x: clamp(mate.pos.x + mate.vel.x * flightTime * 0.62 + attackDir * 1.6, 4, PITCH_WIDTH - 4),
            y: clamp(mate.pos.y + mate.vel.y * flightTime * 0.45, 4, PITCH_HEIGHT - 4),
          }
        : {
            x: clamp(mate.pos.x + mate.vel.x * flightTime * 0.3, 4, PITCH_WIDTH - 4),
            y: clamp(mate.pos.y + mate.vel.y * flightTime * 0.3, 4, PITCH_HEIGHT - 4),
          };

    let laneRisk = 0;
    for (const opp of opponents) {
      if (opp.role === 'GK') continue;
      const segDist = pointToSegmentDist(opp.pos, carrier.pos, leadTarget);
      if (segDist < 2.6) laneRisk += teamPossessionShort ? 38 : 28;
      else if (segDist < 4.4) laneRisk += teamPossessionShort ? 16 : 9;
    }

    let minMateOppDist = Infinity;
    for (const opp of opponents) {
      const od = dist(leadTarget, opp.pos);
      if (od < minMateOppDist) minMateOppDist = od;
    }

    // 1. Anti-ping-pong e exceção para tabela (1-2) real
    const isRecentPasser =
      state.lastPasserId === mate.id &&
      sinceLastPass >= 0 &&
      sinceLastPass <= OFFENSIVE_AI_CALIBRATION.pingPongCooldownSec;
    const passerAdvance =
      isRecentPasser && state.lastPasserPos
        ? (mate.pos.x - state.lastPasserPos.x) * attackDir
        : 0;
    const isRealOneTwo =
      isRecentPasser &&
      passerAdvance >= OFFENSIVE_AI_CALIBRATION.pingPongOneTwoAdvanceM &&
      progress > 3.5;
    const pingPongAdjust = isRecentPasser
      ? isRealOneTwo
        ? OFFENSIVE_AI_CALIBRATION.oneTwoBonus
        : -(nearestOppDist < 3.2
            ? OFFENSIVE_AI_CALIBRATION.pingPongUnderPressurePenalty
            : OFFENSIVE_AI_CALIBRATION.pingPongPenalty)
      : 0;

    // 1b. Impaciência após 3+ passes sem ganhar terreno
    let impatienceAdjust = 0;
    if (impatient) {
      if (progress >= 8) {
        impatienceAdjust += OFFENSIVE_AI_CALIBRATION.impatienceVerticalBonus * impatienceScale;
      }
      if (isSwitch && minMateOppDist > 5) {
        impatienceAdjust += OFFENSIVE_AI_CALIBRATION.impatienceSwitchBonus * impatienceScale;
      }
      if (progress < 3.5 && !isSwitch && !isRealOneTwo) {
        impatienceAdjust -= OFFENSIVE_AI_CALIBRATION.impatienceSidewaysPenalty * impatienceScale;
      }
    }

    // 2. Valor de zona (xT), quebra de linha, entrada na área e virada de lado
    const openness = clamp(minMateOppDist, 0, 14) * OFFENSIVE_AI_CALIBRATION.opennessWeight;
    const targetXT = computeZoneThreat(leadTarget, carrier.side);
    const xtGain = targetXT - carrierXT;
    const xtBonus = xtGain * OFFENSIVE_AI_CALIBRATION.xtGainWeight;

    let lineBreakBonus = 0;
    if (progress >= 5.0 && (laneRisk < 30 || d >= 20)) {
      const passLenX = (leadTarget.x - carrier.pos.x) * attackDir;
      let brokenDefenders = 0;
      for (const opp of opponents) {
        if (opp.role === 'GK') continue;
        const oppAlong = (opp.pos.x - carrier.pos.x) * attackDir;
        if (
          oppAlong > 1.5 &&
          oppAlong < passLenX - 1.5 &&
          pointToSegmentDist(opp.pos, carrier.pos, leadTarget) <=
            OFFENSIVE_AI_CALIBRATION.lineBreakLateralBandM
        ) {
          brokenDefenders += 1;
        }
      }
      lineBreakBonus = Math.min(
        OFFENSIVE_AI_CALIBRATION.lineBreakMaxBonus,
        brokenDefenders * OFFENSIVE_AI_CALIBRATION.lineBreakPerDefenderBonus
      );
    }

    const targetInOppBox = isInsidePenaltyBox(leadTarget, oppSide);
    const boxBonus =
      targetInOppBox && !carrierInOppBox && laneRisk < 32
        ? OFFENSIVE_AI_CALIBRATION.boxEntryBonus
        : targetInOppBox &&
            carrierInOppBox &&
            Math.abs(oppGoalX - leadTarget.x) < distToGoal - 1.5 &&
            minMateOppDist > 3.5
          ? OFFENSIVE_AI_CALIBRATION.boxCutbackBonus
          : 0;

    const congestedSwitchBonus =
      isSwitch && minMateOppDist > 6.5
        ? carrierLaneCongestion >= 2
          ? OFFENSIVE_AI_CALIBRATION.congestedSwitchBonus
          : carrierLaneCongestion >= 1 && progress > -4
            ? 8
            : 0
        : 0;

    const channelBonus = isMakingChannelRun ? 40 : 0;
    const dynamicRunBonus = isDynamicDepthRun ? 16 : 0;
    const visionBonus =
      isMakingChannelRun || isDynamicDepthRun
        ? (carrier.attributes.passing / 100) * DECISION_CALIBRATION.throughBallVisionWeight
        : 0;
    const firstTimeBonus =
      firstTimeRule && (!firstTimeRule.targetPlayerNumber || firstTimeRule.targetPlayerNumber === mate.number)
        ? firstTimeRule.status === 'LEARNED'
          ? 52
          : 26
        : 0;
    const shortBonus = teamPossessionShort
      ? d <= DECISION_CALIBRATION.shortPassMaxM
        ? DECISION_CALIBRATION.shortPassBonus
        : d > 31
          ? DECISION_CALIBRATION.longPassPenalty
          : 0
      : 0;
    const counterBonus =
      teamFastCounter && progress > 10 ? DECISION_CALIBRATION.fastCounterVerticalBonus : 0;

    // Sinergia tática: ponta invertido abre corredor e prioriza lateral em ultrapassagem no mesmo lado
    const mateOverlapping = hasRoleBehavior(state, mate, 'OVERLAP_AS_WINGER', 'ATTACK');
    const sameFlank =
      Math.sign(mate.tacticalHomePos.y - PITCH_MID_Y) ===
      Math.sign(carrier.tacticalHomePos.y - PITCH_MID_Y);
    const overlapBonus = carrierInverted && mateOverlapping && sameFlank ? 24 : 0;

    // Variação tática real: Jogar por Fora vs Jogar por Dentro vs congestionamento natural
    let widthBonus = 0;
    if (teamWidePlay) {
      if (mateWide) widthBonus += 36;
      if (isSwitch && minMateOppDist > 6) widthBonus += 14;
      if (mateCentral && !isMakingChannelRun) widthBonus -= 12;
    } else if (teamCompactCenter || carrierInverted) {
      if (mateCentral) widthBonus += teamCompactCenter ? 24 : 16;
      if (mateWide && !mateOverlapping) widthBonus -= 8;
    } else if (centralCongestion >= 2 && mateWide) {
      widthBonus += DECISION_CALIBRATION.centralCongestionWideBonus;
    }

    const forwardBonus =
      progress >= 0
        ? progress * (teamFastCounter ? 1.65 : 1.35)
        : progress * (nearestOppDist < 4.8 ? 0.45 : 1.25);
    const sidewaysPenalty =
      !firstTimeRule && nearestOppDist >= 5.5 && progress < 2.0 && !isSwitch && !isRealOneTwo
        ? -6.5
        : 0;
    const safetyBonus =
      nearestOppDist < 4.8 && progress > -10
        ? DECISION_CALIBRATION.underPressureSafetyBonus
        : 0;
    const randomJitter = (rng() - 0.5) * 5;

    const score =
      openness +
      xtBonus +
      lineBreakBonus +
      boxBonus +
      congestedSwitchBonus +
      pingPongAdjust +
      impatienceAdjust +
      channelBonus +
      dynamicRunBonus +
      visionBonus +
      firstTimeBonus +
      shortBonus +
      counterBonus +
      overlapBonus +
      widthBonus +
      forwardBonus +
      sidewaysPenalty +
      safetyBonus -
      laneRisk -
      offsidePenalty -
      (d > 42 && !teamWidePlay ? 12 : 0) +
      randomJitter;

    if (score > bestScore) {
      bestScore = score;
      bestTeammate = mate;
      bestPassTarget = leadTarget;
      bestLaneRisk = laneRisk;
      bestIsSwitch = isSwitch;
      bestPassProgress = progress;
      bestLineBreakBonus = lineBreakBonus;
      bestXtGain = xtGain;
      bestTargetInOppBox = targetInOppBox;
      bestMateWide = mateWide;
      bestIsRealOneTwo = isRealOneTwo;
      bestIsDepthThreat = isMakingChannelRun || isDynamicDepthRun;
    }
  }

  const wantsThroughBall =
    (bestTeammate?.activeOrder?.intent === 'RUN_CHANNEL' && bestScore > 12) ||
    (bestIsDepthThreat && bestScore > 26);
  const isClearlyAdvantageousPass =
    wantsThroughBall ||
    Boolean(firstTimeRule) ||
    bestIsRealOneTwo ||
    (bestPassProgress >= 6.0 &&
      (bestLineBreakBonus >= 9 ||
        bestTargetInOppBox ||
        bestXtGain >= 0.14 ||
        (teamWidePlay && bestMateWide) ||
        bestIsSwitch)) ||
    (bestIsSwitch && carrierLaneCongestion >= 2 && bestScore > 30);

  const basePassThreshold =
    dribbleRule && nearestOppDist > 3.6
      ? 38
      : firstTimeRule
        ? 10
        : teamPossessionShort
          ? DECISION_CALIBRATION.possessionShortThreshold
          : DECISION_CALIBRATION.passBaseThreshold;

  let passThreshold = basePassThreshold;
  if (frontSpaceClear && !wantsThroughBall && !firstTimeRule) {
    passThreshold = Math.max(
      basePassThreshold,
      isClearlyAdvantageousPass
        ? OFFENSIVE_AI_CALIBRATION.openSpaceAdvantageousPassThreshold
        : OFFENSIVE_AI_CALIBRATION.openSpacePassThreshold
    );
  } else if (impatient && bestPassProgress < 4 && !bestIsSwitch && !bestIsRealOneTwo) {
    passThreshold = basePassThreshold + 10;
  }

  if (
    bestTeammate &&
    (wantsThroughBall ||
      (nearestOppDist < 5.0 && bestScore > 2) ||
      (bestScore > passThreshold && rng() < (firstTimeRule ? 0.92 : 0.76)) ||
      (carrier.role === 'GK' && bestScore > -10))
  ) {
    const d = dist(carrier.pos, bestPassTarget);
    const passSpeed = 17 + (carrier.attributes.passing / 100) * 7.5 + (wantsThroughBall || teamFastCounter ? 2.0 : 0);
    const pressureMult = nearestOppDist < 5.0 ? SET_PIECE_CALIBRATION.underPressurePassErrorMult : 1.0;
    const inaccuracy = (1 - carrier.attributes.passing / 100) * (d * 0.075 + 0.55) * pressureMult;
    const mateNearSideline = bestPassTarget.y < 18 || bestPassTarget.y > PITCH_HEIGHT - 18;
    const overhitWide =
      mateNearSideline &&
      (nearestOppDist < 7.5 || d > 22) &&
      rng() < (nearestOppDist < 5.5 ? 0.28 : 0.16);
    const edgeMin = overhitWide || nearestOppDist < 5.5 ? -3.0 : 1.8;
    const wideDriftY = overhitWide
      ? (bestPassTarget.y < PITCH_MID_Y ? -1 : 1) * (9.0 + rng() * 6.5)
      : (rng() - 0.5) * inaccuracy * 2;
    const targetWithError: Vec2 = {
      x: clamp(bestPassTarget.x + (rng() - 0.5) * inaccuracy * 2, edgeMin, PITCH_WIDTH - edgeMin),
      y: clamp(bestPassTarget.y + wideDriftY, edgeMin, PITCH_HEIGHT - edgeMin),
    };
    const isLoftedPass =
      bestIsSwitch ||
      d >= BALL_PHYSICS_CALIBRATION.loftedSwitchMinDistM ||
      (bestLaneRisk >= 28 && d >= 18 && carrier.attributes.passing >= 72 && rng() < 0.55) ||
      (carrier.role === 'GK' && d >= 22);
    const flightTime = clamp(d / Math.max(10, passSpeed), 0.85, 2.05);
    const initialVz = isLoftedPass
      ? clamp(0.5 * BALL_PHYSICS_CALIBRATION.gravityMps2 * flightTime, 8.6, 12.2)
      : 0;
    const isWidePass = teamWidePlay && Math.abs(bestTeammate.pos.y - PITCH_MID_Y) > 17;
    return {
      type: 'PASS',
      target: targetWithError,
      targetPlayer: overhitWide ? undefined : bestTeammate,
      speed: overhitWide ? passSpeed * 1.12 : isLoftedPass ? passSpeed * 0.94 : passSpeed,
      trajectoryKind: isLoftedPass ? 'LOFTED' : 'GROUND',
      initialVz,
      ruleHint:
        firstTimeRule && firstTimeRule.targetPlayerNumber === bestTeammate.number
          ? `1ª p/ #${bestTeammate.number}`
          : bestIsRealOneTwo
            ? 'Tabela 1-2'
            : bestIsSwitch
              ? 'Virada'
              : isWidePass
                ? 'Por fora'
                : null,
    };
  }

  // 3. Condução (em espaço livre, avança para atrair marcação antes de tocar)
  let steerY = (PITCH_MID_Y - carrier.pos.y) * (frontSpaceClear ? 0.2 : 0.16);
  let steerX = attackDir * (frontSpaceClear ? (impatient ? 16 : 14) : 12);
  if ((teamWidePlay || carrierOverlap) && carrierOnWing && distToGoal > 14) {
    const flankY = carrier.pos.y < PITCH_MID_Y ? 8 : PITCH_HEIGHT - 8;
    steerY = (flankY - carrier.pos.y) * 0.55;
    steerX = attackDir * (frontSpaceClear ? 16 : 14);
  } else if (carrierInverted) {
    const halfSpaceY =
      carrier.tacticalHomePos.y < PITCH_MID_Y ? PITCH_MID_Y - 9.5 : PITCH_MID_Y + 9.5;
    steerY = (halfSpaceY - carrier.pos.y) * 0.55;
    steerX = attackDir * (frontSpaceClear ? 14 : 11);
  } else if (centralCongestion >= 2 && !carrierOnWing) {
    steerY = carrier.pos.y < PITCH_MID_Y ? -8 : 8;
  }

  if (nearestOpp && nearestOppDist < 8) {
    const away = normalize({
      x: carrier.pos.x - nearestOpp.pos.x,
      y: carrier.pos.y - nearestOpp.pos.y,
    });
    steerX += away.x * 4;
    steerY += away.y * 7;
  }
  return {
    type: 'CARRY',
    ruleHint: dribbleRule
      ? 'Partindo 1×1'
      : carrierOverlap && carrierOnWing
        ? 'Ultrapassagem'
        : carrierInverted
          ? 'Por dentro'
          : teamWidePlay && carrierOnWing
            ? 'Linha de fundo'
            : frontSpaceClear
              ? 'Avançando'
              : null,
    target: {
      x: clamp(carrier.pos.x + steerX, 6, PITCH_WIDTH - 6),
      y: clamp(carrier.pos.y + steerY, 6, PITCH_HEIGHT - 6),
    },
  };
}

function setupFreeKickScene(
  players: SandboxPlayer[],
  spot: Vec2,
  attackSide: TeamSide,
  defendingSide: TeamSide,
  taker: SandboxPlayer,
  decision: FreeKickDecision
): Vec2[] {
  const oppGoalX = attackSide === 'HOME' ? PITCH_WIDTH : 0;
  const dirToGoal = normalize({ x: oppGoalX - spot.x, y: PITCH_MID_Y - spot.y });
  const perp = { x: -dirToGoal.y, y: dirToGoal.x };
  const attackDir = attackSide === 'HOME' ? 1 : -1;
  const newWallSpots: Vec2[] = [];

  // Zera velocidades para a pausa da bola parada
  for (const p of players) {
    p.vel = { x: 0, y: 0 };
  }

  const wallIds = new Set<string>();
  if (decision === 'DIRECT_SHOT' || decision === 'CROSS') {
    const offsets = decision === 'DIRECT_SHOT' ? [-1.45, 0, 1.45] : [-0.85, 0.85];
    const wallCenter = {
      x: clamp(spot.x + dirToGoal.x * 9.15, 4, PITCH_WIDTH - 4),
      y: clamp(spot.y + dirToGoal.y * 9.15, 4, PITCH_HEIGHT - 4),
    };
    for (const offsetM of offsets) {
      newWallSpots.push({
        x: clamp(wallCenter.x + perp.x * offsetM, 3, PITCH_WIDTH - 3),
        y: clamp(wallCenter.y + perp.y * offsetM, 3, PITCH_HEIGHT - 3),
      });
    }
    const wallDefenders = players
      .filter((p) => p.side === defendingSide && !p.sentOff && p.role !== 'GK')
      .sort((a, b) => dist(a.pos, wallCenter) - dist(b.pos, wallCenter))
      .slice(0, offsets.length);
    wallDefenders.forEach((wd, i) => {
      if (newWallSpots[i]) {
        wd.pos = { ...newWallSpots[i] };
        wd.facing = Math.atan2(spot.y - wd.pos.y, spot.x - wd.pos.x);
        wallIds.add(wd.id);
      }
    });

    // Posiciona goleiro defendendo o canto oposto à barreira
    const defGk = players.find((p) => p.side === defendingSide && !p.sentOff && p.role === 'GK');
    if (defGk) {
      const farSign = spot.y < PITCH_MID_Y ? 1 : -1;
      defGk.pos = {
        x: defendingSide === 'HOME' ? 2.6 : PITCH_WIDTH - 2.6,
        y: clamp(PITCH_MID_Y + farSign * 1.5, GOAL_TOP_Y + 0.8, GOAL_BOTTOM_Y - 0.8),
      };
      defGk.facing = Math.atan2(spot.y - defGk.pos.y, spot.x - defGk.pos.x);
    }

    // Posiciona atacantes na área e defensores marcando
    const boxX = attackSide === 'HOME' ? PITCH_WIDTH - 11.5 : 11.5;
    const attackTargets = players
      .filter(
        (p) =>
          p.side === attackSide &&
          !p.sentOff &&
          p.id !== taker.id &&
          p.role !== 'GK'
      )
      .sort((a, b) => {
        const scoreA = (['CA', 'SA', 'ZAG', 'PD', 'PE'].includes(a.role) ? 10 : 0) + (a.pos.x - spot.x) * attackDir;
        const scoreB = (['CA', 'SA', 'ZAG', 'PD', 'PE'].includes(b.role) ? 10 : 0) + (b.pos.x - spot.x) * attackDir;
        return scoreB - scoreA;
      })
      .slice(0, decision === 'CROSS' ? 4 : 3);

    const boxYs = decision === 'CROSS' ? [24, 31, 37, 44] : [26, 34, 42];
    attackTargets.forEach((att, idx) => {
      att.pos = {
        x: clamp(boxX - attackDir * (idx % 2 === 0 ? 1.5 : 4.2), 6, PITCH_WIDTH - 6),
        y: boxYs[idx] ?? PITCH_MID_Y,
      };
      att.facing = Math.atan2(PITCH_MID_Y - att.pos.y, oppGoalX - att.pos.x);
    });

    const markers = players
      .filter((p) => p.side === defendingSide && !p.sentOff && p.role !== 'GK' && !wallIds.has(p.id))
      .sort((a, b) => Math.abs(a.pos.x - boxX) - Math.abs(b.pos.x - boxX))
      .slice(0, attackTargets.length);
    markers.forEach((def, idx) => {
      const target = attackTargets[idx];
      if (!target) return;
      def.pos = {
        x: clamp(target.pos.x + attackDir * 1.6, 4, PITCH_WIDTH - 4),
        y: clamp(target.pos.y + (target.pos.y < PITCH_MID_Y ? 0.9 : -0.9), 6, PITCH_HEIGHT - 6),
      };
      def.facing = Math.atan2(spot.y - def.pos.y, spot.x - def.pos.x);
    });
  } else {
    // Falta longa / passe curto: aproxima uma opção limpa de passe
    const shortMate = players
      .filter((p) => p.side === attackSide && !p.sentOff && p.id !== taker.id && p.role !== 'GK')
      .sort((a, b) => dist(a.pos, spot) - dist(b.pos, spot))[0];
    if (shortMate) {
      const sideOffset = spot.y > PITCH_MID_Y ? -8.5 : 8.5;
      shortMate.pos = {
        x: clamp(spot.x + attackDir * 7.5, 8, PITCH_WIDTH - 8),
        y: clamp(spot.y + sideOffset, 6, PITCH_HEIGHT - 6),
      };
    }
  }

  // Garante distância regulamentar (9.15m) para todos os defensores fora da barreira
  for (const def of players) {
    if (def.side !== defendingSide || def.sentOff || def.role === 'GK' || wallIds.has(def.id)) continue;
    const d = dist(def.pos, spot);
    if (d < 9.5) {
      const away = d > 0.2 ? normalize({ x: def.pos.x - spot.x, y: def.pos.y - spot.y }) : dirToGoal;
      def.pos = {
        x: clamp(spot.x + away.x * 9.8, 3, PITCH_WIDTH - 3),
        y: clamp(spot.y + away.y * 9.8, 3, PITCH_HEIGHT - 3),
      };
    }
  }

  taker.pos = {
    x: clamp(spot.x - dirToGoal.x * 1.6, 3, PITCH_WIDTH - 3),
    y: clamp(spot.y - dirToGoal.y * 1.6, 3, PITCH_HEIGHT - 3),
  };
  taker.facing = Math.atan2(spot.y - taker.pos.y, spot.x - taker.pos.x);
  return newWallSpots;
}

function setupCornerScene(
  players: SandboxPlayer[],
  attackSide: TeamSide,
  defendingSide: TeamSide,
  cornerTop: boolean,
  taker: SandboxPlayer
): Vec2 {
  const isHome = attackSide === 'HOME';
  const oppGoalX = isHome ? PITCH_WIDTH : 0;
  const attackDir = isHome ? 1 : -1;
  const spot: Vec2 = {
    x: isHome ? PITCH_WIDTH - 0.7 : 0.7,
    y: cornerTop ? 0.7 : PITCH_HEIGHT - 0.7,
  };

  for (const p of players) {
    p.vel = { x: 0, y: 0 };
  }

  taker.pos = {
    x: isHome ? PITCH_WIDTH - 1.4 : 1.4,
    y: cornerTop ? 1.5 : PITCH_HEIGHT - 1.5,
  };
  taker.facing = Math.atan2(PITCH_MID_Y - taker.pos.y, (isHome ? PITCH_WIDTH - 10 : 10) - taker.pos.x);

  const defGk = players.find((p) => p.side === defendingSide && !p.sentOff && p.role === 'GK');
  if (defGk) {
    defGk.pos = {
      x: isHome ? PITCH_WIDTH - 2.4 : 2.4,
      y: PITCH_MID_Y + (cornerTop ? 1.2 : -1.2),
    };
  }

  const attackers = players
    .filter((p) => p.side === attackSide && !p.sentOff && p.id !== taker.id && p.role !== 'GK')
    .sort((a, b) => {
      const aPri = ['CA', 'ZAG', 'SA', 'VOL', 'MC'].includes(a.role) ? 10 : 0;
      const bPri = ['CA', 'ZAG', 'SA', 'VOL', 'MC'].includes(b.role) ? 10 : 0;
      return bPri - aPri;
    });

  const boxSlots: Vec2[] = [
    { x: oppGoalX - attackDir * 8.5, y: PITCH_MID_Y + (cornerTop ? -5.5 : 5.5) }, // 1ª trave
    { x: oppGoalX - attackDir * 11.0, y: PITCH_MID_Y },                           // marca do pênalti
    { x: oppGoalX - attackDir * 9.5, y: PITCH_MID_Y + (cornerTop ? 6.5 : -6.5) }, // 2ª trave
    { x: oppGoalX - attackDir * 17.5, y: PITCH_MID_Y + (cornerTop ? -3.0 : 3.0) },// entrada da área (rebote)
    { x: oppGoalX - attackDir * 9.5, y: cornerTop ? 10.5 : PITCH_HEIGHT - 10.5 }, // opção curta
  ];

  attackers.slice(0, 5).forEach((att, idx) => {
    att.pos = { ...boxSlots[idx] };
    att.facing = Math.atan2(PITCH_MID_Y - att.pos.y, oppGoalX - att.pos.x);
  });

  const defenders = players
    .filter((p) => p.side === defendingSide && !p.sentOff && p.role !== 'GK')
    .sort((a, b) => b.attributes.defending - a.attributes.defending);

  const defSlots: Vec2[] = [
    { x: oppGoalX - attackDir * 6.2, y: PITCH_MID_Y + (cornerTop ? -6.5 : 6.5) },
    { x: oppGoalX - attackDir * 8.8, y: PITCH_MID_Y - 1.5 },
    { x: oppGoalX - attackDir * 8.0, y: PITCH_MID_Y + (cornerTop ? 5.5 : -5.5) },
    { x: oppGoalX - attackDir * 12.8, y: PITCH_MID_Y + 2.5 },
    { x: oppGoalX - attackDir * 15.8, y: PITCH_MID_Y - 4.0 },
    { x: oppGoalX - attackDir * 11.2, y: cornerTop ? 13.5 : PITCH_HEIGHT - 13.5 },
  ];

  defenders.slice(0, 6).forEach((def, idx) => {
    def.pos = { ...defSlots[idx] };
    def.facing = Math.atan2(spot.y - def.pos.y, spot.x - def.pos.x);
  });

  return spot;
}

function setupThrowInScene(
  players: SandboxPlayer[],
  spot: Vec2,
  attackSide: TeamSide,
  defendingSide: TeamSide,
  taker: SandboxPlayer
): void {
  const isTop = spot.y < PITCH_MID_Y;
  const inwardDir = isTop ? 1 : -1;
  const attackDir = attackSide === 'HOME' ? 1 : -1;

  for (const p of players) {
    p.vel = { x: 0, y: 0 };
  }

  taker.pos = {
    x: clamp(spot.x, 3, PITCH_WIDTH - 3),
    y: isTop ? 1.5 : PITCH_HEIGHT - 1.5,
  };
  taker.facing = isTop ? Math.PI / 2 : -Math.PI / 2;

  // Posiciona 2 companheiros próximos como opções de recebimento
  const nearMates = players
    .filter((p) => p.side === attackSide && !p.sentOff && p.id !== taker.id && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, spot) - dist(b.pos, spot))
    .slice(0, 2);
  if (nearMates[0]) {
    nearMates[0].pos = {
      x: clamp(spot.x + attackDir * 8.5, 6, PITCH_WIDTH - 6),
      y: clamp(spot.y + inwardDir * 7.5, 5, PITCH_HEIGHT - 5),
    };
  }
  if (nearMates[1]) {
    nearMates[1].pos = {
      x: clamp(spot.x - attackDir * 5.5, 6, PITCH_WIDTH - 6),
      y: clamp(spot.y + inwardDir * 11.5, 6, PITCH_HEIGHT - 6),
    };
  }

  // Afasta marcadores muito colados da linha lateral
  for (const def of players) {
    if (def.side !== defendingSide || def.sentOff || def.role === 'GK') continue;
    const d = dist(def.pos, spot);
    if (d < 3.6) {
      def.pos = {
        x: clamp(def.pos.x, 4, PITCH_WIDTH - 4),
        y: clamp(spot.y + inwardDir * 4.5, 4, PITCH_HEIGHT - 4),
      };
    }
  }
}

function resolvePendingRestart(
  state: SandboxMatchState,
  pending: PendingRestart,
  rng: () => number
): SandboxMatchState {
  const players = state.players.map((p) => ({
    ...p,
    pos: { ...p.pos },
    vel: { ...p.vel },
    activeRuleHint: null,
  }));

  if (pending.kind === 'KICKOFF') {
    const reset = resetPositionsForKickoff(players, pending.side);
    return {
      ...state,
      players: reset.players,
      possession: pending.side,
      ball: {
        pos: reset.ballPos,
        vel: { x: 0, y: 0 },
        z: 0,
        vz: 0,
        trajectoryKind: 'GROUND',
        mode: 'CARRIED',
        carrierId: reset.carrierId,
        passTargetId: null,
        lastTouchSide: pending.side,
        isShot: false,
        trail: [],
        offsideFlagged: false,
        offsideTargetId: null,
        offsideLineX: null,
        offsideSpot: null,
      },
      ...RESET_PASS_RHYTHM,
      pendingRestart: null,
      restartTimer: 0,
      wallSpots: [],
      offsideLineVisual: null,
      decisionTimer: 0.28,
      tackleCooldown: 0.55,
    };
  }

  if (pending.kind === 'OFFSIDE_FK') {
    const taker =
      players
        .filter((p) => p.side === pending.side && !p.sentOff)
        .sort((a, b) => dist(a.pos, pending.spot) - dist(b.pos, pending.spot))[0] ??
      players.find((p) => p.side === pending.side && !p.sentOff)!;
    taker.pos = {
      x: clamp(pending.spot.x, 4, PITCH_WIDTH - 4),
      y: clamp(pending.spot.y, 4, PITCH_HEIGHT - 4),
    };
    return {
      ...state,
      players,
      possession: pending.side,
      ball: {
        pos: { ...taker.pos },
        vel: { x: 0, y: 0 },
        z: 0,
        vz: 0,
        trajectoryKind: 'GROUND',
        mode: 'CARRIED',
        carrierId: taker.id,
        passTargetId: null,
        lastTouchSide: pending.side,
        isShot: false,
        trail: [],
        offsideFlagged: false,
        offsideTargetId: null,
        offsideLineX: null,
        offsideSpot: null,
      },
      ...RESET_PASS_RHYTHM,
      pendingRestart: null,
      restartTimer: 0,
      wallSpots: [],
      offsideLineVisual: null,
      decisionTimer: 0.25,
      tackleCooldown: 0.5,
    };
  }

  if (pending.kind === 'PENALTY') {
    const taker =
      players.find((p) => p.id === pending.takerId && !p.sentOff) ??
      pickSetPieceTaker(players, pending.side, state.freeKickTakerNumber);
    const oppGoalX = pending.side === 'HOME' ? PITCH_WIDTH : 0;
    const skill = (taker.attributes.freeKick * 0.55 + taker.attributes.shooting * 0.45) / 100;
    const cornerY = rng() < 0.5 ? GOAL_TOP_Y + 0.9 : GOAL_BOTTOM_Y - 0.9;
    const spread = (rng() - 0.5) * (1 - skill) * 5.2;
    const aimY = clamp(cornerY + spread, GOAL_TOP_Y - 1.2, GOAL_BOTTOM_Y + 1.2);
    const dir = normalize({ x: oppGoalX - pending.spot.x, y: aimY - pending.spot.y });
    const speed = 30 + skill * 10;

    return {
      ...state,
      players,
      possession: pending.side,
      ball: {
        pos: { ...pending.spot },
        vel: { x: dir.x * speed, y: dir.y * speed },
        z: 0.1,
        vz: 2.1 + rng() * 1.6,
        trajectoryKind: 'SHOT_LOW',
        mode: 'IN_FLIGHT',
        carrierId: null,
        passTargetId: null,
        lastTouchSide: pending.side,
        isShot: true,
        trail: [],
        offsideFlagged: false,
        offsideTargetId: null,
        offsideLineX: null,
        offsideSpot: null,
      },
      stats: {
        ...state.stats,
        homeShots: state.stats.homeShots + (pending.side === 'HOME' ? 1 : 0),
        awayShots: state.stats.awayShots + (pending.side === 'AWAY' ? 1 : 0),
      },
      ...RESET_PASS_RHYTHM,
      pendingRestart: null,
      restartTimer: 0,
      wallSpots: [],
      tackleCooldown: 0.4,
      lastEvent: { type: 'SHOT', side: pending.side, timer: 0.6 },
    };
  }

  if (pending.kind === 'CORNER') {
    const taker =
      players.find((p) => p.id === pending.takerId && !p.sentOff) ??
      pickSetPieceTaker(players, pending.side, state.freeKickTakerNumber);
    const oppGoalX = pending.side === 'HOME' ? PITCH_WIDTH : 0;
    const attackDir = pending.side === 'HOME' ? 1 : -1;
    const mates = players.filter(
      (p) => p.side === pending.side && !p.sentOff && p.id !== taker.id && p.role !== 'GK'
    );
    const boxMates = mates.filter(
      (m) => Math.abs(oppGoalX - m.pos.x) < 22 && Math.abs(m.pos.y - PITCH_MID_Y) < 20
    );
    const shortMate = mates
      .filter((m) => dist(m.pos, pending.spot) < 16)
      .sort((a, b) => dist(a.pos, pending.spot) - dist(b.pos, pending.spot))[0];

    const playShort = Boolean(shortMate && rng() < 0.18);
    const targetMate = playShort
      ? shortMate
      : boxMates[Math.floor(rng() * Math.max(1, boxMates.length))] ?? mates[0];

    if (targetMate) {
      const aim: Vec2 = playShort
        ? { ...targetMate.pos }
        : {
            x: clamp(targetMate.pos.x + attackDir * 1.2 + (rng() - 0.5) * 2.5, 4, PITCH_WIDTH - 4),
            y: clamp(targetMate.pos.y + (rng() - 0.5) * 3.2, 8, PITCH_HEIGHT - 8),
          };
      const d = dist(pending.spot, aim);
      const speed = playShort ? 17 : 18 + (taker.attributes.freeKick / 100) * 6.5;
      const flight = clamp(d / Math.max(10, speed), 0.85, 1.95);
      const dir = normalize({ x: aim.x - pending.spot.x, y: aim.y - pending.spot.y });
      return {
        ...state,
        players,
        possession: pending.side,
        ball: {
          pos: { ...pending.spot },
          vel: { x: dir.x * speed, y: dir.y * speed },
          z: playShort ? 0 : 0.25,
          vz: playShort
            ? 0
            : clamp(0.5 * BALL_PHYSICS_CALIBRATION.gravityMps2 * flight, 9.4, 12.4),
          trajectoryKind: playShort ? 'GROUND' : 'CROSS',
          mode: 'IN_FLIGHT',
          carrierId: null,
          passTargetId: targetMate.id,
          lastTouchSide: pending.side,
          isShot: false,
          trail: [],
          offsideFlagged: false,
          offsideTargetId: null,
          offsideLineX: null,
          offsideSpot: null,
        },
        ...RESET_PASS_RHYTHM,
        pendingRestart: null,
        restartTimer: 0,
        wallSpots: [],
        tackleCooldown: 0.35,
        lastEvent: { type: 'PASS', side: pending.side, timer: 0.45 },
      };
    }
  }

  if (pending.kind === 'THROW_IN') {
    const taker =
      players.find((p) => p.id === pending.takerId && !p.sentOff) ??
      players.find((p) => p.side === pending.side && !p.sentOff && p.role !== 'GK')!;
    const mates = players
      .filter((p) => p.side === pending.side && !p.sentOff && p.id !== taker.id && p.role !== 'GK')
      .map((m) => {
        const d = dist(m.pos, pending.spot);
        const minOpp = players
          .filter((o) => o.side !== pending.side && !o.sentOff)
          .reduce((acc, o) => Math.min(acc, dist(o.pos, m.pos)), Infinity);
        return { m, d, score: clamp(minOpp, 0, 12) * 2 - Math.abs(d - 12) };
      })
      .filter((x) => x.d >= 4 && x.d <= 28)
      .sort((a, b) => b.score - a.score);

    const targetMate = mates[0]?.m ?? players.find((p) => p.side === pending.side && !p.sentOff && p.id !== taker.id);
    if (targetMate) {
      const d = dist(pending.spot, targetMate.pos);
      const speed = clamp(12.5 + d * 0.25, 13, 18.5);
      const dir = normalize({ x: targetMate.pos.x - pending.spot.x, y: targetMate.pos.y - pending.spot.y });
      return {
        ...state,
        players,
        possession: pending.side,
        ball: {
          pos: { ...taker.pos },
          vel: { x: dir.x * speed, y: dir.y * speed },
          z: 1.55,
          vz: 2.8 + rng() * 1.2,
          trajectoryKind: 'LOFTED',
          mode: 'IN_FLIGHT',
          carrierId: null,
          passTargetId: targetMate.id,
          lastTouchSide: pending.side,
          isShot: false,
          trail: [],
          // Regra FIFA: não existe impedimento direto de arremesso lateral
          offsideFlagged: false,
          offsideTargetId: null,
          offsideLineX: null,
          offsideSpot: null,
        },
        ...RESET_PASS_RHYTHM,
        pendingRestart: null,
        restartTimer: 0,
        wallSpots: [],
        tackleCooldown: 0.35,
        lastEvent: { type: 'PASS', side: pending.side, timer: 0.35 },
      };
    }
  }

  // FREE_KICK
  const taker =
    players.find((p) => p.id === pending.takerId && !p.sentOff) ??
    pickSetPieceTaker(players, pending.side, state.freeKickTakerNumber);
  const oppGoalX = pending.side === 'HOME' ? PITCH_WIDTH : 0;
  const defendingSide: TeamSide = pending.side === 'HOME' ? 'AWAY' : 'HOME';
  const decision: FreeKickDecision =
    pending.kind === 'FREE_KICK'
      ? pending.decision ?? (pending.isDirectShot ? 'DIRECT_SHOT' : 'SHORT_PASS')
      : 'SHORT_PASS';

  if (decision === 'DIRECT_SHOT') {
    const fkSkill = taker.attributes.freeKick / 100;
    const cornerY = rng() < 0.5 ? GOAL_TOP_Y + 0.95 : GOAL_BOTTOM_Y - 0.95;
    const errorSpan = (1 - fkSkill) * 5.8;
    const aimY = clamp(cornerY + (rng() - 0.5) * errorSpan, GOAL_TOP_Y - 2.2, GOAL_BOTTOM_Y + 2.2);
    const hitWall = fkSkill < 0.72 && rng() < 0.46 - fkSkill * 0.36;
    const dir = normalize({ x: oppGoalX - pending.spot.x, y: aimY - pending.spot.y });
    const speed = hitWall ? 13 : 25 + fkSkill * 13;

    return {
      ...state,
      players,
      possession: pending.side,
      ball: {
        pos: { ...pending.spot },
        vel: hitWall
          ? { x: -dir.x * 7.5 + (rng() - 0.5) * 4, y: (rng() < 0.5 ? -1 : 1) * (6 + rng() * 5) }
          : { x: dir.x * speed, y: dir.y * speed },
        z: hitWall ? 1.4 : 0.15,
        vz: hitWall ? 2.6 : 5.6 + fkSkill * 1.9,
        trajectoryKind: 'SHOT_HIGH',
        mode: hitWall ? 'LOOSE' : 'IN_FLIGHT',
        carrierId: null,
        passTargetId: null,
        lastTouchSide: hitWall ? defendingSide : pending.side,
        isShot: !hitWall,
        trail: [],
        offsideFlagged: false,
        offsideTargetId: null,
        offsideLineX: null,
        offsideSpot: null,
      },
      stats: {
        ...state.stats,
        homeShots: state.stats.homeShots + (pending.side === 'HOME' ? 1 : 0),
        awayShots: state.stats.awayShots + (pending.side === 'AWAY' ? 1 : 0),
      },
      ...RESET_PASS_RHYTHM,
      pendingRestart: null,
      restartTimer: 0,
      wallSpots: [],
      tackleCooldown: 0.35,
      lastEvent: { type: hitWall ? 'SAVE' : 'SHOT', side: pending.side, timer: 0.7 },
    };
  }

  if (decision === 'CROSS') {
    const attackDir = pending.side === 'HOME' ? 1 : -1;
    const boxMates = players
      .filter(
        (p) =>
          p.side === pending.side &&
          !p.sentOff &&
          p.id !== taker.id &&
          p.role !== 'GK' &&
          Math.abs(oppGoalX - p.pos.x) < 26
      )
      .sort((a, b) => Math.abs(a.pos.y - PITCH_MID_Y) - Math.abs(b.pos.y - PITCH_MID_Y));
    const targetMate =
      boxMates[Math.floor(rng() * Math.max(1, Math.min(3, boxMates.length)))] ??
      players.find((p) => p.side === pending.side && !p.sentOff && p.id !== taker.id && p.role !== 'GK');

    if (targetMate) {
      const aim: Vec2 = {
        x: clamp(targetMate.pos.x + attackDir * 1.5, 4, PITCH_WIDTH - 4),
        y: clamp(targetMate.pos.y + (rng() - 0.5) * 3.0, 7, PITCH_HEIGHT - 7),
      };
      const d = dist(pending.spot, aim);
      const speed = 18.5 + (taker.attributes.freeKick / 100) * 6;
      const flight = clamp(d / Math.max(10, speed), 0.85, 2.0);
      const dir = normalize({ x: aim.x - pending.spot.x, y: aim.y - pending.spot.y });
      return {
        ...state,
        players,
        possession: pending.side,
        ball: {
          pos: { ...pending.spot },
          vel: { x: dir.x * speed, y: dir.y * speed },
          z: 0.2,
          vz: clamp(0.5 * BALL_PHYSICS_CALIBRATION.gravityMps2 * flight, 9.2, 12.2),
          trajectoryKind: 'CROSS',
          mode: 'IN_FLIGHT',
          carrierId: null,
          passTargetId: targetMate.id,
          lastTouchSide: pending.side,
          isShot: false,
          trail: [],
          offsideFlagged: false,
          offsideTargetId: null,
          offsideLineX: null,
          offsideSpot: null,
        },
        ...RESET_PASS_RHYTHM,
        pendingRestart: null,
        restartTimer: 0,
        wallSpots: [],
        tackleCooldown: 0.35,
        lastEvent: { type: 'PASS', side: pending.side, timer: 0.45 },
      };
    }
  }

  // Falta longe: saída/passe curto para colega livre
  const mate = players
    .filter((p) => p.side === pending.side && !p.sentOff && p.id !== taker.id && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, pending.spot) - dist(b.pos, pending.spot))[0];
  if (mate) {
    const dir = normalize({ x: mate.pos.x - pending.spot.x, y: mate.pos.y - pending.spot.y });
    const speed = 18 + (taker.attributes.freeKick / 100) * 6;
    return {
      ...state,
      players,
      possession: pending.side,
      ball: {
        pos: { ...pending.spot },
        vel: { x: dir.x * speed, y: dir.y * speed },
        z: 0,
        vz: 0,
        trajectoryKind: 'GROUND',
        mode: 'IN_FLIGHT',
        carrierId: null,
        passTargetId: mate.id,
        lastTouchSide: pending.side,
        isShot: false,
        trail: [],
        offsideFlagged: false,
        offsideTargetId: null,
        offsideLineX: null,
        offsideSpot: null,
      },
      ...RESET_PASS_RHYTHM,
      pendingRestart: null,
      restartTimer: 0,
      wallSpots: [],
      tackleCooldown: 0.3,
      lastEvent: { type: 'PASS', side: pending.side, timer: 0.4 },
    };
  }

  return {
    ...state,
    players,
    possession: pending.side,
    ball: {
      pos: { ...pending.spot },
      vel: { x: 0, y: 0 },
      z: 0,
      vz: 0,
      trajectoryKind: 'GROUND',
      mode: 'CARRIED',
      carrierId: taker.id,
      passTargetId: null,
      lastTouchSide: pending.side,
      isShot: false,
      trail: [],
      offsideFlagged: false,
      offsideTargetId: null,
      offsideLineX: null,
      offsideSpot: null,
    },
    ...RESET_PASS_RHYTHM,
    pendingRestart: null,
    restartTimer: 0,
    wallSpots: [],
    decisionTimer: 0.25,
  };
}

export function stepSandboxMatch(
  prev: SandboxMatchState,
  rawDt: number,
  rng: () => number = Math.random
): SandboxMatchState {
  if (prev.paused || prev.finished) return prev;

  const dt = Math.min(0.05, Math.max(0, rawDt)) * prev.speedMultiplier;
  if (dt <= 0) return prev;

  const elapsedSec = prev.elapsedSec + dt;
  const remainingSec = Math.max(0, prev.remainingSec - dt);
  const finished = remainingSec <= 0;

  let homeScore = prev.homeScore;
  let awayScore = prev.awayScore;
  let possession = prev.possession;
  let decisionTimer = prev.decisionTimer - dt;
  let tackleCooldown = Math.max(0, prev.tackleCooldown - dt);
  let lastPasserId: string | null = prev.lastPasserId ?? null;
  let lastPasserPos: Vec2 | null = prev.lastPasserPos ? { ...prev.lastPasserPos } : null;
  let lastPassTimeSec: number = prev.lastPassTimeSec ?? -10;
  let stagnantPassCount: number = prev.stagnantPassCount ?? 0;
  let lastPassBallX: number | null = prev.lastPassBallX ?? null;
  const resetPassRhythm = () => {
    lastPasserId = null;
    lastPasserPos = null;
    lastPassTimeSec = -10;
    stagnantPassCount = 0;
    lastPassBallX = null;
  };
  const prevRestartTimer = prev.restartTimer;
  let restartTimer = Math.max(0, prev.restartTimer - dt);
  let pendingRestart = prev.pendingRestart;
  let wallSpots = prev.wallSpots;

  let goalBanner = prev.goalBanner
    ? prev.goalBanner.timer - dt > 0
      ? { ...prev.goalBanner, timer: prev.goalBanner.timer - dt }
      : null
    : null;
  let eventBanner: MatchEventBanner | null = prev.eventBanner
    ? prev.eventBanner.timer - dt > 0
      ? { ...prev.eventBanner, timer: prev.eventBanner.timer - dt }
      : null
    : null;
  let offsideLineVisual = prev.offsideLineVisual
    ? prev.offsideLineVisual.timer - dt > 0
      ? { ...prev.offsideLineVisual, timer: prev.offsideLineVisual.timer - dt }
      : null
    : null;
  let lastEvent: MatchEventPulse | null = prev.lastEvent
    ? prev.lastEvent.timer - dt > 0
      ? { ...prev.lastEvent, timer: prev.lastEvent.timer - dt }
      : null
    : null;

  const stats = {
    ...prev.stats,
    homePossessionSec: prev.stats.homePossessionSec + (possession === 'HOME' ? dt : 0),
    awayPossessionSec: prev.stats.awayPossessionSec + (possession === 'AWAY' ? dt : 0),
  };

  if (finished) {
    return {
      ...prev,
      elapsedSec,
      remainingSec: 0,
      finished: true,
      paused: true,
      goalBanner,
      eventBanner,
      offsideLineVisual,
      lastEvent,
      stats,
    };
  }

  // FIX DEFINITIVO DO BUG DO 12-0:
  // Enquanto há reinício pendente, NUNCA roda detecção de gol; ao zerar restartTimer, executa o reset!
  if (prevRestartTimer > 0) {
    if (restartTimer > 0) {
      return {
        ...prev,
        elapsedSec,
        remainingSec,
        restartTimer,
        goalBanner,
        eventBanner,
        offsideLineVisual,
        lastEvent,
        stats,
      };
    }
    if (pendingRestart) {
      return resolvePendingRestart(
        {
          ...prev,
          elapsedSec,
          remainingSec,
          goalBanner,
          eventBanner,
          offsideLineVisual,
          lastEvent,
          stats,
        },
        pendingRestart,
        rng
      );
    }
  }

  let players: SandboxPlayer[] = prev.players.map((p) => ({
    ...p,
    pos: { ...p.pos },
    tacticalHomePos: { ...p.tacticalHomePos },
    vel: { ...p.vel },
    memoryCooldown: Math.max(0, p.memoryCooldown - dt),
    holdForTargetTimer: prev.ball.carrierId === p.id ? p.holdForTargetTimer : 0,
    activeRuleHint: prev.ball.carrierId === p.id ? p.activeRuleHint : null,
    feedbackBadge:
      p.feedbackBadge && p.feedbackBadge.timer - dt > 0
        ? { ...p.feedbackBadge, timer: p.feedbackBadge.timer - dt }
        : null,
    activeOrder: p.activeOrder
      ? {
          ...p.activeOrder,
          delayRemaining: Math.max(0, p.activeOrder.delayRemaining - dt),
          durationRemaining: p.activeOrder.durationRemaining - dt,
          arrowTimer:
            p.activeOrder.arrowTimer !== undefined
              ? Math.max(0, p.activeOrder.arrowTimer - dt)
              : undefined,
        }
      : null,
  }));

  let ball = {
    ...prev.ball,
    pos: { ...prev.ball.pos },
    vel: { ...prev.ball.vel },
    trail: prev.ball.trail.slice(-8),
  };

  const intermediateState: SandboxMatchState = {
    ...prev,
    elapsedSec,
    remainingSec,
    possession,
    players,
    ball,
  };

  const currentPhase = possession === 'HOME' ? 'ATTACK' : 'DEFENSE';
  const gkExposedNow = isGkExposed1v1(intermediateState);
  const carrier = ball.carrierId ? players.find((p) => p.id === ball.carrierId && !p.sentOff) ?? null : null;
  const defendingSideEarly: TeamSide = possession === 'HOME' ? 'AWAY' : 'HOME';
  const highPressActive = hasTeamOrder(intermediateState, 'HIGH_PRESS', defendingSideEarly);
  const protectBoxActive = hasTeamOrder(intermediateState, 'PROTECT_BOX', 'HOME');
  const fastCounterActive = hasTeamOrder(intermediateState, 'FAST_COUNTER', possession);
  const offsideLineHome = computeOffsideLineX(players, 'HOME');
  const offsideLineAway = computeOffsideLineX(players, 'AWAY');

  // Memória estrutural e regras situacionais (HOME)
  for (const player of players) {
    if (player.side !== 'HOME' || player.sentOff) continue;

    if (player.activeOrder) {
      if (player.activeOrder.durationRemaining <= 0) {
        player.activeOrder = null;
      } else if (player.activeOrder.fromMemory && player.activeOrder.phase !== currentPhase) {
        player.activeOrder = null;
      } else if (
        player.activeOrder.fromMemory &&
        player.activeOrder.situationTag === 'GK_EXPOSED_1V1' &&
        !gkExposedNow
      ) {
        player.activeOrder = null;
      } else if (player.activeOrder.targetMode === 'DYNAMIC_COVER_CARRIER') {
        player.activeOrder.target = resolveDynamicOrderTarget(
          'DYNAMIC_COVER_CARRIER',
          player.activeOrder.target,
          player.activeOrder.relativeOffset ?? { x: 0, y: 0 },
          player,
          intermediateState
        );
        player.activeRuleHint = 'Cobrindo GK';
      }
    }

    if (!player.activeOrder && ball.carrierId !== player.id) {
      const coverRule = getActiveSituationalRule(player, 'COVER_GK');
      if (coverRule && gkExposedNow) {
        const dynTarget = resolveDynamicOrderTarget(
          'DYNAMIC_COVER_CARRIER',
          player.pos,
          { x: 0, y: 0 },
          player,
          intermediateState
        );
        player.activeOrder = {
          instructionId: coverRule.id,
          intent: 'COVER_GK',
          phase: 'DEFENSE',
          targetMode: 'DYNAMIC_COVER_CARRIER',
          situationTag: 'GK_EXPOSED_1V1',
          origin: { ...player.pos },
          target: dynTarget,
          delayRemaining: coverRule.status === 'PARTIAL' ? 0.35 : 0,
          durationRemaining: 3.5,
          arrowTimer: 1.0,
          fromMemory: true,
          status: coverRule.status,
        };
        player.activeRuleHint = 'Cobrindo GK';
      } else if (player.memoryCooldown <= 0) {
        const runRule = getActiveSituationalRule(player, 'RUN_IN_BEHIND');
        const dropRule = getActiveSituationalRule(player, 'DROP_TO_RECEIVE');

        if (
          runRule &&
          possession === 'HOME' &&
          (!runRule.targetPlayerNumber || carrier?.number === runRule.targetPlayerNumber) &&
          player.pos.x < 82
        ) {
          const runTargetBase: Vec2 = {
            x: clamp(player.pos.x + 20 + (rng() - 0.5) * 5, 58, 90),
            y: clamp(
              player.pos.y + (PITCH_MID_Y - player.pos.y) * 0.42 + (rng() - 0.5) * 5.5,
              12,
              PITCH_HEIGHT - 12
            ),
          };
          const laneCrowded = players.filter(
            (o) => o.side === 'AWAY' && !o.sentOff && o.role !== 'GK' && dist(o.pos, runTargetBase) < 6.5
          ).length >= 2;
          const runTriggerProb = runRule.status === 'LEARNED' ? 0.68 : 0.44;
          if (!laneCrowded && rng() < runTriggerProb) {
            player.activeOrder = {
              instructionId: runRule.id,
              intent: 'RUN_CHANNEL',
              phase: 'ATTACK',
              targetMode: 'BLENDED_TARGET',
              situationTag: 'ATTACK_CHANNEL_BEHIND_LINE',
              origin: { ...player.pos },
              target: runTargetBase,
              delayRemaining: runRule.status === 'PARTIAL' ? 0.35 : 0,
              durationRemaining: 3.6,
              arrowTimer: 0.9,
              fromMemory: true,
              status: runRule.status,
            };
            player.memoryCooldown = 5.5 + rng() * 3.0;
            player.activeRuleHint = 'Facão';
          } else {
            player.memoryCooldown = 1.2 + rng() * 0.9;
          }
        } else if (
          dropRule &&
          possession === 'HOME' &&
          carrier &&
          dist(player.pos, carrier.pos) > 8 &&
          dist(player.pos, carrier.pos) < 30
        ) {
          const dir = normalize({
            x: carrier.pos.x - player.pos.x,
            y: carrier.pos.y - player.pos.y,
          });
          player.activeOrder = {
            instructionId: dropRule.id,
            intent: 'DROP_SHORT',
            phase: 'ATTACK',
            targetMode: 'RELATIVE_TO_BALL',
            situationTag: 'SUPPORT_CARRIER_SHORT',
            origin: { ...player.pos },
            target: {
              x: clamp(carrier.pos.x - dir.x * 7 + (rng() - 0.5) * 2.5, 10, PITCH_WIDTH - 10),
              y: clamp(carrier.pos.y - dir.y * 7 + (rng() - 0.5) * 3.0, 8, PITCH_HEIGHT - 8),
            },
            delayRemaining: dropRule.status === 'PARTIAL' ? 0.35 : 0,
            durationRemaining: 2.8,
            arrowTimer: 0.85,
            fromMemory: true,
            status: dropRule.status,
          };
          player.memoryCooldown = 5.0 + rng() * 2.2;
          player.activeRuleHint = 'Aproximando';
        } else {
          const triggered = findTriggeredInstruction(player, intermediateState, rng);
          if (triggered) {
            player.activeOrder = triggered;
            player.memoryCooldown = 5.8 + rng() * 2.6;
            if (triggered.intent === 'COVER_GK') {
              player.activeRuleHint = 'Cobrindo GK';
            }
          } else if (player.learnedInstructions.length > 0) {
            player.memoryCooldown = 0.35 + rng() * 0.35;
          }
        }
      }
    }
  }

  // Gatilhos automáticos de corrida sem bola (calibrados com SkillCorner Open Data).
  // Só disparam quando o jogador NÃO tem ordem manual/regra ativa — o técnico sempre tem prioridade!
  if (carrier && carrier.side === 'HOME') {
    const distBallToGoal = PITCH_WIDTH - ball.pos.x;
    const ballYOffset = ball.pos.y - PITCH_MID_Y;
    const ballWideInFinalThird =
      distBallToGoal <= OFFBALL_RUN_TRIGGERS.farPostTriggerBallDistToGoalM &&
      Math.abs(ballYOffset) >= OFFBALL_RUN_TRIGGERS.farPostTriggerBallYOffsetM;

    if (ballWideInFinalThird) {
      const oppFlankSign = ballYOffset < 0 ? 1 : -1;
      const farPostRunner = players
        .filter(
          (p) =>
            p.side === 'HOME' &&
            !p.sentOff &&
            p.id !== carrier.id &&
            p.role !== 'GK' &&
            !p.activeOrder &&
            p.memoryCooldown <= 0 &&
            p.attributes.tacticalIQ >= OFFBALL_RUN_TRIGGERS.farPostMinPlayerIQ &&
            ['PE', 'PD', 'ME', 'MD', 'SA', 'CA', 'MEI'].includes(p.role) &&
            Math.sign(p.pos.y - PITCH_MID_Y) === oppFlankSign &&
            p.pos.x >= 48
        )
        .sort((a, b) => b.pos.x - a.pos.x)[0];

      if (farPostRunner && rng() < 0.72) {
        farPostRunner.activeOrder = {
          instructionId: 'auto_far_post',
          intent: 'RUN_CHANNEL',
          phase: 'ATTACK',
          targetMode: 'BLENDED_TARGET',
          situationTag: 'ATTACK_CHANNEL_BEHIND_LINE',
          origin: { ...farPostRunner.pos },
          target: {
            x: clamp(91.0 + (rng() - 0.5) * 3.5, 86, 96),
            y: clamp(PITCH_MID_Y + oppFlankSign * (6.2 + (rng() - 0.5) * 2.5), 16, PITCH_HEIGHT - 16),
          },
          delayRemaining: 0,
          durationRemaining: OFFBALL_RUN_TRIGGERS.farPostDurationSec,
          arrowTimer: 0.75,
          fromMemory: true,
          status: 'LEARNED',
        };
        farPostRunner.memoryCooldown = OFFBALL_RUN_TRIGGERS.farPostCooldownSec + rng() * 2.0;
        farPostRunner.activeRuleHint = '2ª trave';
      }
    }

    const nearestOppToCarrier = players
      .filter((p) => p.side === 'AWAY' && !p.sentOff && p.role !== 'GK')
      .reduce((minD, opp) => Math.min(minD, dist(opp.pos, carrier.pos)), Infinity);

    if (nearestOppToCarrier <= OFFBALL_RUN_TRIGGERS.supportTriggerOppDistM) {
      const supportRunner = players
        .filter((p) => {
          if (
            p.side !== 'HOME' ||
            p.sentOff ||
            p.id === carrier.id ||
            p.role === 'GK' ||
            p.activeOrder ||
            p.memoryCooldown > 0 ||
            p.attributes.tacticalIQ < OFFBALL_RUN_TRIGGERS.supportMinPlayerIQ ||
            !['VOL', 'MC', 'MEI', 'ME', 'MD'].includes(p.role)
          ) {
            return false;
          }
          const d = dist(p.pos, carrier.pos);
          return d >= OFFBALL_RUN_TRIGGERS.supportMinPlayerDistM && d <= OFFBALL_RUN_TRIGGERS.supportMaxPlayerDistM;
        })
        .sort((a, b) => dist(a.pos, carrier.pos) - dist(b.pos, carrier.pos))[0];

      if (supportRunner && rng() < 0.72) {
        const dir = normalize({
          x: carrier.pos.x - supportRunner.pos.x,
          y: carrier.pos.y - supportRunner.pos.y,
        });
        supportRunner.activeOrder = {
          instructionId: 'auto_support_drop',
          intent: 'DROP_SHORT',
          phase: 'ATTACK',
          targetMode: 'RELATIVE_TO_BALL',
          situationTag: 'SUPPORT_CARRIER_SHORT',
          origin: { ...supportRunner.pos },
          target: {
            x: clamp(carrier.pos.x - dir.x * 8.5 + (rng() - 0.5) * 2.5, 10, PITCH_WIDTH - 10),
            y: clamp(carrier.pos.y - dir.y * 8.5 + (rng() - 0.5) * 2.5, 8, PITCH_HEIGHT - 8),
          },
          delayRemaining: 0,
          durationRemaining: OFFBALL_RUN_TRIGGERS.supportDurationSec,
          arrowTimer: 0.7,
          fromMemory: true,
          status: 'LEARNED',
        };
        supportRunner.memoryCooldown = OFFBALL_RUN_TRIGGERS.supportCooldownSec + rng() * 1.8;
        supportRunner.activeRuleHint = 'Apoio curto';
      }
    }
  }

  const defendingSide: TeamSide = possession === 'HOME' ? 'AWAY' : 'HOME';
  const isLaneCoverDefender = (p: SandboxPlayer): boolean => {
    const roleCover = hasRoleBehavior(intermediateState, p, 'COVER_PASSING_LANES', 'DEFENSE');
    const ruleCover = p.side === 'HOME' && Boolean(getActiveSituationalRule(p, 'COVER_PASSING_LANES'));
    return roleCover || ruleCover;
  };
  const sortedDefenders = players
    .filter((p) => p.side === defendingSide && !p.sentOff && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos));
  const presserEligible = sortedDefenders.filter((p) => !isLaneCoverDefender(p));
  const primaryPresserId =
    (presserEligible[0] && dist(presserEligible[0].pos, ball.pos) <= (sortedDefenders[0] ? dist(sortedDefenders[0].pos, ball.pos) + 14 : Infinity)
      ? presserEligible[0]?.id
      : sortedDefenders[0]?.id) ?? null;
  const secondaryPresserId =
    highPressActive
      ? presserEligible.find((p) => p.id !== primaryPresserId)?.id ?? null
      : null;
  const protectCoverId =
    defendingSide === 'HOME' && protectBoxActive && gkExposedNow
      ? sortedDefenders[1]?.id ?? null
      : null;

  const homeChaser = players
    .filter((p) => p.side === 'HOME' && !p.sentOff && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos))[0];
  const awayChaser = players
    .filter((p) => p.side === 'AWAY' && !p.sentOff && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos))[0];

  // Contexto ofensivo dinâmico coordenado (profundidade, pass-and-move, amplitude e desmarque)
  let depthRunnerId: string | null = null;
  let depthRunnerTarget: Vec2 | null = null;
  if (carrier) {
    const attSide = carrier.side;
    const attDir = attSide === 'HOME' ? 1 : -1;
    const oppGoalX = attSide === 'HOME' ? PITCH_WIDTH : 0;
    const defLineX = attSide === 'HOME' ? offsideLineHome : offsideLineAway;
    const attOpps = players.filter((p) => p.side !== attSide && !p.sentOff && p.role !== 'GK');
    const nearestOppToCarrier = attOpps.reduce(
      (minD, opp) => Math.min(minD, dist(opp.pos, carrier.pos)),
      Infinity
    );
    const ballAttackX = attSide === 'HOME' ? ball.pos.x : PITCH_WIDTH - ball.pos.x;

    if (
      nearestOppToCarrier >= OFFENSIVE_AI_CALIBRATION.depthRunnerCarrierSpaceM &&
      ballAttackX >= 34
    ) {
      const candidates = players
        .filter((p) => {
          if (
            p.side !== attSide ||
            p.sentOff ||
            p.id === carrier.id ||
            p.activeOrder ||
            !['CA', 'SA', 'PE', 'PD'].includes(p.role)
          ) {
            return false;
          }
          if (hasRoleBehavior(intermediateState, p, 'STAY_BACK', 'ATTACK')) return false;
          if (p.side === 'HOME' && getActiveSituationalRule(p, 'HOLD_DEFENSIVE_LINE')) return false;
          return true;
        })
        .sort((a, b) => {
          const priA = ['CA', 'SA'].includes(a.role) ? 14 : 6;
          const priB = ['CA', 'SA'].includes(b.role) ? 14 : 6;
          const distLineA = Math.abs(defLineX - a.pos.x);
          const distLineB = Math.abs(defLineX - b.pos.x);
          return priB - distLineB * 0.25 - (priA - distLineA * 0.25);
        });

      const runner = candidates[0] ?? null;
      if (runner) {
        depthRunnerId = runner.id;
        const yCandidates = [16, 25, 34, 43, 52].filter(
          (cy) => Math.abs(cy - runner.tacticalHomePos.y) <= 20
        );
        const usableYs = yCandidates.length > 0 ? yCandidates : [clamp(runner.tacticalHomePos.y, 12, PITCH_HEIGHT - 12)];
        const rawTargetX =
          attSide === 'HOME'
            ? clamp(Math.max(ball.pos.x + 8, defLineX - 0.5), 10, oppGoalX - 8)
            : clamp(Math.min(ball.pos.x - 8, defLineX + 0.5), 8, PITCH_WIDTH - 10);

        let bestY = usableYs[0];
        let bestGapScore = -Infinity;
        for (const cy of usableYs) {
          const minDefDist = attOpps.reduce((minD, opp) => {
            if (Math.abs(opp.pos.x - defLineX) > 16) return minD;
            return Math.min(minD, dist({ x: rawTargetX, y: cy }, opp.pos));
          }, 18);
          const rolePref = ['CA', 'SA'].includes(runner.role)
            ? -Math.abs(cy - PITCH_MID_Y) * 0.14
            : -Math.abs(cy - (runner.tacticalHomePos.y < PITCH_MID_Y ? 22 : 46)) * 0.12;
          const gapScore = minDefDist + rolePref;
          if (gapScore > bestGapScore) {
            bestGapScore = gapScore;
            bestY = cy;
          }
        }
        depthRunnerTarget = {
          x: clamp(rawTargetX + attDir * 0.0, 8, PITCH_WIDTH - 8),
          y: clamp(bestY, 8, PITCH_HEIGHT - 8),
        };
      }
    }
  }

  // Atualizar movimento de cada jogador ativo
  for (const player of players) {
    if (player.sentOff) {
      player.vel = { x: 0, y: 0 };
      continue;
    }
    const isCarrier = carrier?.id === player.id;
    const isHome = player.side === 'HOME';
    const maxSpd = playerMaxSpeed(player);
    let desired: Vec2 = computeBaseAnchor(
      player,
      ball.pos,
      possession,
      isHome ? prev.activeTeamOrders : prev.opponentTeamOrders,
      isHome ? prev.roleDirectives : prev.opponentRoleDirectives
    );
    let speedFactor = 0.88;

    const holdLineRule = isHome ? getActiveSituationalRule(player, 'HOLD_DEFENSIVE_LINE') : null;
    const pressRule = isHome ? getActiveSituationalRule(player, 'PRESS_BALL_CARRIER') : null;

    if (player.role === 'GK') {
      const gkX = isHome ? 3.8 : PITCH_WIDTH - 3.8;
      const gkY = clamp(
        PITCH_MID_Y + (ball.pos.y - PITCH_MID_Y) * 0.34,
        GOAL_TOP_Y - 1,
        GOAL_BOTTOM_Y + 1
      );
      desired = { x: gkX, y: gkY };
      speedFactor = 0.96;
    } else if (isCarrier) {
      const dir = isHome ? 1 : -1;
      const oppGoalX = isHome ? PITCH_WIDTH : 0;
      const distToOppGoal = Math.abs(oppGoalX - player.pos.x);
      const isHolding = isHome && player.holdForTargetTimer > 0 && player.activeRuleHint?.startsWith('Segurando');
      const teamWide = hasTeamOrder(intermediateState, 'WIDE_PLAY', player.side);
      const carrierOverlap = hasRoleBehavior(intermediateState, player, 'OVERLAP_AS_WINGER', 'ATTACK');
      const carrierInverted = hasRoleBehavior(intermediateState, player, 'INVERT_INSIDE', 'ATTACK');
      const onWing = Math.abs(player.pos.y - PITCH_MID_Y) > 16;

      const opps = players.filter((p) => p.side !== player.side && !p.sentOff && p.role !== 'GK');
      const closestOpp = opps.sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos))[0];
      const closestOppDist = closestOpp ? dist(closestOpp.pos, player.pos) : Infinity;
      const carrierFrontSpaceClear = hasOpenFrontSpace(
        player,
        opps,
        dir,
        distToOppGoal,
        closestOppDist
      );

      let dY = (PITCH_MID_Y - player.pos.y) * (carrierFrontSpaceClear ? 0.22 : 0.25);
      if ((teamWide || carrierOverlap) && onWing && distToOppGoal > 14) {
        const flankY = player.pos.y < PITCH_MID_Y ? 8 : PITCH_HEIGHT - 8;
        dY = (flankY - player.pos.y) * 0.55;
      } else if (carrierInverted) {
        const halfSpaceY =
          player.tacticalHomePos.y < PITCH_MID_Y ? PITCH_MID_Y - 9.5 : PITCH_MID_Y + 9.5;
        dY = (halfSpaceY - player.pos.y) * 0.55;
      }

      const forwardPush = isHolding ? 3.0 : carrierFrontSpaceClear ? 14 : 10;
      desired = {
        x: clamp(player.pos.x + dir * forwardPush, 6, PITCH_WIDTH - 6),
        y: clamp(player.pos.y + dY, 5, PITCH_HEIGHT - 5),
      };
      if (closestOpp && closestOppDist < 7) {
        desired.y = clamp(
          desired.y + (player.pos.y >= closestOpp.pos.y ? 5 : -5),
          5,
          PITCH_HEIGHT - 5
        );
      }
      speedFactor = isHolding
        ? 0.45
        : carrierFrontSpaceClear
          ? stagnantPassCount >= OFFENSIVE_AI_CALIBRATION.impatiencePassThreshold
            ? OFFENSIVE_AI_CALIBRATION.impatientCarrySpeedFactor
            : OFFENSIVE_AI_CALIBRATION.openSpaceCarrySpeedFactor
          : 0.82;
    } else if (ball.mode === 'IN_FLIGHT' && ball.passTargetId === player.id) {
      const ballSpd = Math.hypot(ball.vel.x, ball.vel.y);
      const leadSec = clamp(dist(player.pos, ball.pos) / Math.max(12, ballSpd), 0.16, 0.72);
      desired = {
        x: clamp(ball.pos.x + ball.vel.x * leadSec, 3, PITCH_WIDTH - 3),
        y: clamp(ball.pos.y + ball.vel.y * leadSec, 3, PITCH_HEIGHT - 3),
      };
      speedFactor = 1.05;
    } else if (ball.mode === 'LOOSE' && (player.id === homeChaser?.id || player.id === awayChaser?.id)) {
      desired = { ...ball.pos };
      speedFactor = 1.02;
    } else if (
      ball.mode === 'IN_FLIGHT' &&
      !ball.isShot &&
      ball.z < BALL_PHYSICS_CALIBRATION.outfieldInterceptMaxHeightM &&
      player.side !== ball.lastTouchSide
    ) {
      // Reação ativa de volantes e marcadores a passes rasteiros que cruzam sua zona
      const predEnd: Vec2 = {
        x: ball.pos.x + ball.vel.x * 0.72,
        y: ball.pos.y + ball.vel.y * 0.72,
      };
      const abx = predEnd.x - ball.pos.x;
      const aby = predEnd.y - ball.pos.y;
      const lenSq = abx * abx + aby * aby;
      const tProj =
        lenSq > 0.2
          ? clamp(((player.pos.x - ball.pos.x) * abx + (player.pos.y - ball.pos.y) * aby) / lenSq, 0, 1)
          : 0;
      const closestPt: Vec2 = {
        x: clamp(ball.pos.x + abx * tProj, 2, PITCH_WIDTH - 2),
        y: clamp(ball.pos.y + aby * tProj, 2, PITCH_HEIGHT - 2),
      };
      if (tProj > 0.02 && dist(player.pos, closestPt) <= BALL_PHYSICS_CALIBRATION.laneReactionDistM) {
        desired = closestPt;
        speedFactor = 1.08;
      } else if (player.activeOrder && player.activeOrder.delayRemaining <= 0) {
        desired = { ...player.activeOrder.target };
        speedFactor = player.activeOrder.status === 'LEARNED' ? 1.12 : 0.92;
      }
    } else if (player.activeOrder && player.activeOrder.delayRemaining <= 0) {
      desired = { ...player.activeOrder.target };
      speedFactor = player.activeOrder.status === 'LEARNED' ? 1.12 : 0.92;
      if (
        player.activeOrder.targetMode !== 'DYNAMIC_COVER_CARRIER' &&
        dist(player.pos, player.activeOrder.target) < 2.0
      ) {
        player.activeOrder = {
          ...player.activeOrder,
          durationRemaining: Math.min(player.activeOrder.durationRemaining, 0.8),
        };
      }
    } else if (protectCoverId === player.id) {
      desired = resolveDynamicOrderTarget(
        'DYNAMIC_COVER_CARRIER',
        player.pos,
        { x: 0, y: 0 },
        player,
        intermediateState
      );
      speedFactor = 1.04;
      player.activeRuleHint = 'Cobrindo GK';
    } else if (
      player.side === defendingSide &&
      isLaneCoverDefender(player) &&
      player.id !== primaryPresserId
    ) {
      // Fechar linha de passe: em vez de ir junto na bola, posiciona entre o portador rival e o receptor livre mais próximo
      const oppTargets = players
        .filter((p) => p.side !== player.side && !p.sentOff && p.role !== 'GK' && p.id !== carrier?.id)
        .sort((a, b) => {
          const scoreA = dist(a.pos, player.pos) * 0.7 + dist(a.pos, ball.pos) * 0.3;
          const scoreB = dist(b.pos, player.pos) * 0.7 + dist(b.pos, ball.pos) * 0.3;
          return scoreA - scoreB;
        });
      const targetOpp = oppTargets[0];
      if (targetOpp) {
        const laneX = ball.pos.x * 0.45 + targetOpp.pos.x * 0.55;
        const laneY = ball.pos.y * 0.45 + targetOpp.pos.y * 0.55;
        // Mantém distância mínima da bola para não ir junto no bote
        const toBall = { x: laneX - ball.pos.x, y: laneY - ball.pos.y };
        const dLaneBall = Math.hypot(toBall.x, toBall.y);
        const safeFactor = dLaneBall < 7.5 && dLaneBall > 0.1 ? 7.5 / dLaneBall : 1;
        desired = {
          x: clamp(ball.pos.x + toBall.x * safeFactor, 6, PITCH_WIDTH - 6),
          y: clamp(ball.pos.y + toBall.y * safeFactor, 6, PITCH_HEIGHT - 6),
        };
        speedFactor = 0.92;
        player.activeRuleHint = 'Fechando passe';
      }
    } else if (pressRule && possession === 'AWAY' && dist(player.pos, ball.pos) < 28) {
      desired = { ...ball.pos };
      speedFactor = pressRule.status === 'LEARNED' ? 1.08 : 0.94;
      player.activeRuleHint = 'Pressionando';
    } else if (player.side === defendingSide && (player.id === primaryPresserId || player.id === secondaryPresserId)) {
      desired = { ...ball.pos };
      speedFactor = secondaryPresserId === player.id ? 0.94 : 0.97;
    } else if (player.side === defendingSide && (player.role.includes('CB') || player.role === 'ZAG')) {
      const dangerRunner = players.find(
        (p) =>
          p.side !== player.side &&
          !p.sentOff &&
          p.activeOrder?.intent === 'RUN_CHANNEL' &&
          dist(p.pos, player.pos) < 16
      );
      if (dangerRunner && !isHome) {
        const minCbX = Math.max(54, ball.pos.x - 6);
        desired = {
          x: clamp(desired.x * 0.72 + dangerRunner.pos.x * 0.28, minCbX, 91),
          y: clamp(desired.y * 0.75 + dangerRunner.pos.y * 0.25, 14, PITCH_HEIGHT - 14),
        };
        speedFactor = 0.84;
      }
    } else if (carrier && possession === player.side) {
      // Movimentação dinâmica sem bola (fim do time estático nas âncoras da formação)
      const attDir = isHome ? 1 : -1;
      const hasStayBack =
        hasRoleBehavior(intermediateState, player, 'STAY_BACK', 'ATTACK') ||
        (isHome && Boolean(holdLineRule));
      const hasDropBuild =
        hasRoleBehavior(intermediateState, player, 'DROP_TO_BUILDUP', 'ATTACK') ||
        hasRoleBehavior(intermediateState, player, 'DROP_BETWEEN_CBS', 'ATTACK');

      if (!hasStayBack && !hasDropBuild) {
        const attOpps = players.filter(
          (p) => p.side !== player.side && !p.sentOff && p.role !== 'GK'
        );

        // 1) Ataque à profundidade nas costas da última linha
        if (player.id === depthRunnerId && depthRunnerTarget) {
          desired = { ...depthRunnerTarget };
          speedFactor = 1.02;
        } else {
          // 2) Pass-and-move após tocar a bola (cria tabela 1-2 real)
          if (
            player.id === lastPasserId &&
            elapsedSec - lastPassTimeSec <= OFFENSIVE_AI_CALIBRATION.postPassMoveWindowSec &&
            player.role !== 'ZAG'
          ) {
            const advancedX = isHome
              ? Math.max(desired.x, player.pos.x + OFFENSIVE_AI_CALIBRATION.postPassAdvanceX)
              : Math.min(desired.x, player.pos.x - OFFENSIVE_AI_CALIBRATION.postPassAdvanceX);
            const awayY = player.pos.y >= carrier.pos.y ? 6 : -6;
            desired = {
              x: clamp(advancedX, 10, PITCH_WIDTH - 10),
              y: clamp(desired.y + awayY, 6, PITCH_HEIGHT - 6),
            };
            speedFactor = Math.max(speedFactor, 0.98);
          }

          // 3) Amplitude e projeção quando a bola está pelo centro
          if (
            Math.abs(ball.pos.y - PITCH_MID_Y) < 14 &&
            ['PE', 'PD', 'ME', 'MD', 'ALD', 'ALE'].includes(player.role) &&
            !hasRoleBehavior(intermediateState, player, 'INVERT_INSIDE', 'ATTACK') &&
            !hasTeamOrder(intermediateState, 'COMPACT_CENTER', player.side)
          ) {
            const flankSign = player.tacticalHomePos.y < PITCH_MID_Y ? -1 : 1;
            const targetY =
              flankSign < 0
                ? ['PE', 'PD'].includes(player.role)
                  ? 7.5
                  : 10.0
                : ['PE', 'PD'].includes(player.role)
                  ? PITCH_HEIGHT - 7.5
                  : PITCH_HEIGHT - 10.0;
            const projectedX = clamp(
              ball.pos.x + attDir * OFFENSIVE_AI_CALIBRATION.widthStretchPushX,
              12,
              PITCH_WIDTH - 12
            );
            const advancedX = isHome
              ? Math.max(desired.x, projectedX)
              : Math.min(desired.x, projectedX);
            desired = {
              x: clamp(advancedX, 10, PITCH_WIDTH - 10),
              y: clamp(desired.y * 0.25 + targetY * 0.75, 5.5, PITCH_HEIGHT - 5.5),
            };
            speedFactor = Math.max(speedFactor, 0.95);
          }

          // 4) Apoio e desmarque saindo da sombra de marcação
          if (['VOL', 'MC', 'MEI', 'ME', 'MD', 'PE', 'PD', 'SA', 'CA'].includes(player.role)) {
            const dCarrier = dist(player.pos, carrier.pos);
            if (dCarrier >= 7 && dCarrier <= 28) {
              if (
                ['MC', 'MEI', 'ME', 'MD'].includes(player.role) &&
                (carrier.pos.x - desired.x) * attDir > 16
              ) {
                desired.x = clamp(desired.x + attDir * 7, 10, PITCH_WIDTH - 10);
              }

              const toDesiredX = desired.x - carrier.pos.x;
              const toDesiredY = desired.y - carrier.pos.y;
              const laneLen = Math.hypot(toDesiredX, toDesiredY);
              const inCoverShadow =
                laneLen > 4 &&
                attOpps.some((opp) => {
                  const ox = opp.pos.x - carrier.pos.x;
                  const oy = opp.pos.y - carrier.pos.y;
                  const dot = ox * toDesiredX + oy * toDesiredY;
                  return (
                    dot > 0 &&
                    dist(carrier.pos, opp.pos) < laneLen + 1.8 &&
                    pointToSegmentDist(opp.pos, carrier.pos, desired) <
                      OFFENSIVE_AI_CALIBRATION.shadowBlockDistM
                  );
                });

              if (inCoverShadow) {
                const laneDir = normalize({ x: toDesiredX, y: toDesiredY });
                const perp = { x: -laneDir.y, y: laneDir.x };
                const candA: Vec2 = {
                  x: desired.x + perp.x * OFFENSIVE_AI_CALIBRATION.unmarkShiftM + attDir * 2.5,
                  y: desired.y + perp.y * OFFENSIVE_AI_CALIBRATION.unmarkShiftM,
                };
                const candB: Vec2 = {
                  x: desired.x - perp.x * OFFENSIVE_AI_CALIBRATION.unmarkShiftM + attDir * 2.5,
                  y: desired.y - perp.y * OFFENSIVE_AI_CALIBRATION.unmarkShiftM,
                };
                const scoreCandidate = (cand: Vec2): number => {
                  if (cand.x < 6 || cand.x > PITCH_WIDTH - 6 || cand.y < 5 || cand.y > PITCH_HEIGHT - 5) {
                    return -Infinity;
                  }
                  let minLaneClear = 15;
                  let minOppDist = 15;
                  for (const opp of attOpps) {
                    const seg = pointToSegmentDist(opp.pos, carrier.pos, cand);
                    const od = dist(opp.pos, cand);
                    if (seg < minLaneClear) minLaneClear = seg;
                    if (od < minOppDist) minOppDist = od;
                  }
                  return minLaneClear * 2.2 + minOppDist;
                };
                const scoreA = scoreCandidate(candA);
                const scoreB = scoreCandidate(candB);
                const bestCand = scoreA >= scoreB ? candA : candB;
                if (Math.max(scoreA, scoreB) > -Infinity) {
                  desired = {
                    x: clamp(bestCand.x, 6, PITCH_WIDTH - 6),
                    y: clamp(bestCand.y, 5, PITCH_HEIGHT - 5),
                  };
                  speedFactor = Math.max(speedFactor, 0.96);
                }
              } else {
                const tightMarker = attOpps
                  .filter((opp) => dist(opp.pos, player.pos) < OFFENSIVE_AI_CALIBRATION.tightMarkerDistM)
                  .sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos))[0];
                if (tightMarker) {
                  const away = normalize({
                    x: player.pos.x - tightMarker.pos.x + attDir * 0.8,
                    y: player.pos.y - tightMarker.pos.y,
                  });
                  desired = {
                    x: clamp(player.pos.x + away.x * 5.5, 8, PITCH_WIDTH - 8),
                    y: clamp(player.pos.y + away.y * 5.5, 5.5, PITCH_HEIGHT - 5.5),
                  };
                  speedFactor = Math.max(speedFactor, 0.94);
                }
              }
            }
          }
        }
      }
    }

    // Atacantes com QI Tático alto (>= 70) seguram a linha de impedimento antes do passe
    if (possession === player.side && !isCarrier && player.role !== 'GK' && player.attributes.tacticalIQ >= 70) {
      if (isHome) {
        const limitX = Math.max(ball.pos.x, offsideLineHome - 0.8);
        if (desired.x > limitX && ball.mode === 'CARRIED') {
          desired.x = limitX;
        }
      } else {
        const limitX = Math.min(ball.pos.x, offsideLineAway + 0.8);
        if (desired.x < limitX && ball.mode === 'CARRIED') {
          desired.x = limitX;
        }
      }
    }

    if (holdLineRule && possession === 'HOME' && !isCarrier) {
      desired.x = Math.min(desired.x, player.tacticalHomePos.x + 5);
    }

    const toTarget = { x: desired.x - player.pos.x, y: desired.y - player.pos.y };
    const distance = Math.hypot(toTarget.x, toTarget.y);

    let sepX = 0;
    let sepY = 0;
    for (const other of players) {
      if (other.id === player.id || other.sentOff) continue;
      const d = dist(player.pos, other.pos);
      const minSep = PLAYER_RADIUS * 2.8;
      if (d > 0.01 && d < minSep) {
        const push = (minSep - d) / minSep;
        sepX += ((player.pos.x - other.pos.x) / d) * push * 2.5;
        sepY += ((player.pos.y - other.pos.y) / d) * push * 2.5;
      }
    }

    const targetVel: Vec2 =
      distance > 0.65
        ? {
            x: (toTarget.x / distance) * Math.min(maxSpd * speedFactor, distance * 3.8) + sepX,
            y: (toTarget.y / distance) * Math.min(maxSpd * speedFactor, distance * 3.8) + sepY,
          }
        : { x: sepX, y: sepY };

    const accel = 7.0 * dt;
    player.vel.x += (targetVel.x - player.vel.x) * Math.min(1, accel);
    player.vel.y += (targetVel.y - player.vel.y) * Math.min(1, accel);

    player.pos.x = clamp(player.pos.x + player.vel.x * dt, 1.5, PITCH_WIDTH - 1.5);
    player.pos.y = clamp(player.pos.y + player.vel.y * dt, 1.5, PITCH_HEIGHT - 1.5);

    if (Math.hypot(player.vel.x, player.vel.y) > 0.6) {
      player.facing = Math.atan2(player.vel.y, player.vel.x);
    }
  }

  // Atualizar bola e decisões do portador
  if (ball.mode === 'CARRIED' && carrier) {
    const offset = PLAYER_RADIUS + BALL_RADIUS * 0.7;
    ball.pos = {
      x: clamp(carrier.pos.x + Math.cos(carrier.facing) * offset, 1, PITCH_WIDTH - 1),
      y: clamp(carrier.pos.y + Math.sin(carrier.facing) * offset, 1, PITCH_HEIGHT - 1),
    };
    ball.vel = { ...carrier.vel };
    ball.z = 0;
    ball.vz = 0;
    ball.trajectoryKind = 'GROUND';
    ball.trail = [];

    // Checar desarme / falta / cartão / pênalti / saída pela lateral
    if (tackleCooldown <= 0) {
      const tackler = players.find(
        (p) =>
          p.side !== carrier.side &&
          !p.sentOff &&
          dist(p.pos, carrier.pos) < PLAYER_RADIUS * 2.05
      );
      if (tackler) {
        const foulProb =
          tackler.role === 'GK'
            ? 0.03
            : clamp(
                0.11 +
                  (tackler.attributes.aggression / 100) * 0.22 -
                  (tackler.attributes.defending / 100) * 0.09,
                0.07,
                0.34
              );

        if (rng() < foulProb) {
          const spot: Vec2 = {
            x: clamp(carrier.pos.x, 4, PITCH_WIDTH - 4),
            y: clamp(carrier.pos.y, 4, PITCH_HEIGHT - 4),
          };
          const inPenalty = isInsidePenaltyBox(spot, tackler.side);
          const cardProb = clamp(
            0.18 + (tackler.attributes.aggression / 100) * 0.35 + (inPenalty ? 0.25 : 0),
            0.1,
            0.72
          );
          let cardText = '';
          if (rng() < cardProb) {
            tackler.yellowCards += 1;
            if (tackler.side === 'HOME') stats.homeCards += 1;
            else stats.awayCards += 1;

            if (tackler.yellowCards >= 2) {
              tackler.sentOff = true;
              cardText = ` · Cartão VERMELHO (#${tackler.number})`;
            } else {
              cardText = ` · Cartão amarelo (#${tackler.number})`;
            }
          }

          if (tackler.side === 'HOME') stats.homeFouls += 1;
          else stats.awayFouls += 1;

          const taker = pickSetPieceTaker(players, carrier.side, prev.freeKickTakerNumber);
          const oppGoalX = carrier.side === 'HOME' ? PITCH_WIDTH : 0;
          const oppGoalPos: Vec2 = { x: oppGoalX, y: PITCH_MID_Y };

          if (inPenalty) {
            const penSpot: Vec2 = {
              x: carrier.side === 'HOME' ? PITCH_WIDTH - 11 : 11,
              y: PITCH_MID_Y,
            };
            taker.pos = {
              x: penSpot.x + (carrier.side === 'HOME' ? -1.4 : 1.4),
              y: penSpot.y,
            };
            ball.pos = { ...penSpot };
            ball.vel = { x: 0, y: 0 };
            ball.z = 0;
            ball.vz = 0;
            ball.trajectoryKind = 'GROUND';
            ball.mode = 'LOOSE';
            ball.carrierId = null;
            pendingRestart = {
              kind: 'PENALTY',
              side: carrier.side,
              spot: penSpot,
              takerId: taker.id,
            };
            restartTimer = 1.4;
            wallSpots = [];
            eventBanner = {
              kind: 'PENALTY',
              title: 'PÊNALTI!',
              subtitle: `Batedor: #${taker.number} ${taker.shortName} (FLT ${taker.attributes.freeKick})${cardText}`,
              side: carrier.side,
              timer: 1.5,
            };
            lastEvent = { type: cardText ? 'CARD' : 'WHISTLE', side: carrier.side, timer: 1.0 };
          } else {
            const distToGoal = dist(spot, oppGoalPos);
            const yFromCenter = Math.abs(spot.y - PITCH_MID_Y);
            const decision: FreeKickDecision =
              distToGoal <= SET_PIECE_CALIBRATION.freeKickDirectMaxDistM && yFromCenter <= 22
                ? 'DIRECT_SHOT'
                : distToGoal <= SET_PIECE_CALIBRATION.freeKickCrossMaxDistM
                  ? 'CROSS'
                  : 'SHORT_PASS';
            const isDirectShot = decision === 'DIRECT_SHOT';
            const newWallSpots = setupFreeKickScene(
              players,
              spot,
              carrier.side,
              tackler.side,
              taker,
              decision
            );

            ball.pos = { ...spot };
            ball.vel = { x: 0, y: 0 };
            ball.z = 0;
            ball.vz = 0;
            ball.trajectoryKind = 'GROUND';
            ball.mode = 'LOOSE';
            ball.carrierId = null;
            pendingRestart = {
              kind: 'FREE_KICK',
              side: carrier.side,
              spot,
              takerId: taker.id,
              isDirectShot,
              decision,
              wallSpots: newWallSpots,
            };
            restartTimer = SET_PIECE_CALIBRATION.freeKickPauseSec;
            wallSpots = newWallSpots;
            eventBanner = {
              kind: cardText.includes('VERMELHO') ? 'CARD' : 'FOUL',
              title:
                decision === 'DIRECT_SHOT'
                  ? 'FALTA PERIGOSA!'
                  : decision === 'CROSS'
                    ? 'FALTA NA INTERMEDIÁRIA!'
                    : 'FALTA!',
              subtitle:
                decision === 'DIRECT_SHOT'
                  ? `Cobrança: #${taker.number} ${taker.shortName} (FLT ${taker.attributes.freeKick})${cardText}`
                  : decision === 'CROSS'
                    ? `Bola na área: #${taker.number} ${taker.shortName}${cardText}`
                    : `Falta de #${tackler.number} ${tackler.shortName}${cardText}`,
              side: carrier.side,
              timer: 1.55,
            };
            lastEvent = { type: cardText ? 'CARD' : 'FOUL', side: carrier.side, timer: 1.0 };
          }
          return {
            ...prev,
            elapsedSec,
            remainingSec,
            homeScore,
            awayScore,
            possession: carrier.side,
            players,
            ball,
            decisionTimer: 0.2,
            tackleCooldown: 0.6,
            ...RESET_PASS_RHYTHM,
            restartTimer,
            pendingRestart,
            wallSpots,
            goalBanner,
            eventBanner,
            offsideLineVisual,
            lastEvent,
            stats,
          };
        }

        // Divididas perto das linhas laterais podem espirrar a bola para fora (laterais realistas)
        const nearSideline =
          carrier.pos.y < SET_PIECE_CALIBRATION.touchlineDuelZoneM ||
          carrier.pos.y > PITCH_HEIGHT - SET_PIECE_CALIBRATION.touchlineDuelZoneM;
        const nearDefEndline =
          (carrier.side === 'HOME' && carrier.pos.x < 18) ||
          (carrier.side === 'AWAY' && carrier.pos.x > PITCH_WIDTH - 18);
        const nearAttEndline =
          (carrier.side === 'HOME' && carrier.pos.x > PITCH_WIDTH - 22) ||
          (carrier.side === 'AWAY' && carrier.pos.x < 22);

        if (nearAttEndline && rng() < SET_PIECE_CALIBRATION.crossClearanceCornerChance) {
          // Zagueiro bloqueia ou corta a jogada na linha de fundo → escanteio
          const outDirX = carrier.side === 'HOME' ? 1 : -1;
          const outDirY = carrier.pos.y < PITCH_MID_Y ? -1 : 1;
          ball.mode = 'LOOSE';
          ball.carrierId = null;
          ball.passTargetId = null;
          ball.isShot = false;
          ball.pos = {
            x: clamp(carrier.pos.x + outDirX * 0.8, 1.5, PITCH_WIDTH - 1.5),
            y:
              Math.abs(carrier.pos.y - PITCH_MID_Y) < 7
                ? PITCH_MID_Y + outDirY * 7.5
                : carrier.pos.y,
          };
          ball.vel = {
            x: outDirX * (18.5 + rng() * 6.0),
            y: outDirY * (11.0 + rng() * 6.5),
          };
          ball.z = 0.7;
          ball.vz = 4.2 + rng() * 2.2;
          ball.trajectoryKind = 'LOFTED';
          ball.lastTouchSide = tackler.side;
          carrier.holdForTargetTimer = 0;
          carrier.activeRuleHint = null;
          tackleCooldown = 0.6;
          lastEvent = { type: 'STEAL', side: tackler.side, timer: 0.55 };
          resetPassRhythm();
        } else if (nearSideline && rng() < SET_PIECE_CALIBRATION.touchlineDuelOutChance) {
          const outDirY = carrier.pos.y < PITCH_MID_Y ? -1 : 1;
          ball.mode = 'LOOSE';
          ball.carrierId = null;
          ball.passTargetId = null;
          ball.isShot = false;
          ball.vel = {
            x: (rng() - 0.5) * 6.0,
            y: outDirY * (16.5 + rng() * 6.5),
          };
          ball.z = 0.4;
          ball.vz = 2.6 + rng() * 1.6;
          ball.trajectoryKind = 'GROUND';
          ball.lastTouchSide = rng() < 0.55 ? tackler.side : carrier.side;
          carrier.holdForTargetTimer = 0;
          carrier.activeRuleHint = null;
          tackleCooldown = 0.55;
          lastEvent = { type: 'STEAL', side: tackler.side, timer: 0.55 };
          resetPassRhythm();
        } else if (nearDefEndline && rng() < SET_PIECE_CALIBRATION.forcedClearanceOutChance) {
          const outDirX = carrier.side === 'HOME' ? -1 : 1;
          const outDirY = carrier.pos.y < PITCH_MID_Y ? -1 : 1;
          const clearForCorner = rng() < 0.58;
          ball.mode = 'LOOSE';
          ball.carrierId = null;
          ball.passTargetId = null;
          ball.isShot = false;
          ball.vel = clearForCorner
            ? {
                x: outDirX * (17.5 + rng() * 6.0),
                y: outDirY * (12.0 + rng() * 6.0),
              }
            : {
                x: outDirX * (4.0 + rng() * 4.0),
                y: outDirY * (18.0 + rng() * 6.0),
              };
          ball.z = 0.6;
          ball.vz = 3.6 + rng() * 2.0;
          ball.trajectoryKind = 'LOFTED';
          ball.lastTouchSide = carrier.side;
          carrier.holdForTargetTimer = 0;
          carrier.activeRuleHint = null;
          tackleCooldown = 0.55;
          lastEvent = { type: 'STEAL', side: tackler.side, timer: 0.55 };
          resetPassRhythm();
        } else {
          const tacklePower = tackler.attributes.defending * 0.72 + rng() * 35;
          const holdPower = carrier.attributes.passing * 0.5 + carrier.attributes.speed * 0.35 + rng() * 32;
          if (tacklePower > holdPower || tackler.role === 'GK') {
            possession = tackler.side;
            ball.carrierId = tackler.id;
            ball.lastTouchSide = tackler.side;
            carrier.holdForTargetTimer = 0;
            carrier.activeRuleHint = null;
            tackleCooldown = 0.65;
            decisionTimer = 0.2;
            lastEvent = { type: 'STEAL', side: tackler.side, timer: 0.7 };
            resetPassRhythm();
          } else {
            tackleCooldown = 0.45;
          }
        }
      }
    }

    // Condução progressiva alivia a impaciência de passes estagnados
    if (ball.mode === 'CARRIED' && ball.carrierId === carrier.id && lastPassBallX !== null) {
      const carryDir = carrier.side === 'HOME' ? 1 : -1;
      if ((carrier.pos.x - lastPassBallX) * carryDir >= 7.0) {
        lastPassBallX = carrier.pos.x;
        stagnantPassCount = 0;
      }
    }

    if (ball.mode === 'CARRIED' && ball.carrierId === carrier.id && decisionTimer <= 0) {
      decisionTimer = carrier.side === 'HOME' && fastCounterActive ? 0.16 : 0.24;
      const action = chooseCarrierAction(
        carrier,
        {
          ...intermediateState,
          players,
          ball,
          possession,
          lastPasserId,
          lastPasserPos,
          lastPassTimeSec,
          stagnantPassCount,
          lastPassBallX,
        },
        rng
      );
      carrier.activeRuleHint = action.ruleHint ?? null;

      if (action.type === 'CARRY' && action.holdForTarget) {
        carrier.holdForTargetTimer += 0.24;
      } else {
        carrier.holdForTargetTimer = 0;
      }

      if (action.type === 'SHOOT' && action.target && action.speed) {
        const dir = normalize({
          x: action.target.x - ball.pos.x,
          y: action.target.y - ball.pos.y,
        });
        ball.mode = 'IN_FLIGHT';
        ball.carrierId = null;
        ball.passTargetId = null;
        ball.isShot = true;
        ball.offsideFlagged = false;
        ball.offsideTargetId = null;
        ball.lastTouchSide = carrier.side;
        ball.vel = { x: dir.x * action.speed, y: dir.y * action.speed };
        ball.z = 0.12;
        ball.vz = action.initialVz ?? 2.2;
        ball.trajectoryKind = action.trajectoryKind ?? 'SHOT_LOW';
        tackleCooldown = 0.35;
        if (carrier.side === 'HOME') stats.homeShots += 1;
        else stats.awayShots += 1;
        lastEvent = { type: 'SHOT', side: carrier.side, timer: 0.7 };
        resetPassRhythm();
      } else if (action.type === 'PASS' && action.target && action.speed) {
        const offLine = carrier.side === 'HOME' ? offsideLineHome : offsideLineAway;
        const flagged = action.targetPlayer
          ? isPlayerOffsideAtPass(action.targetPlayer, ball.pos, carrier.side, offLine)
          : false;

        const attackDirPass = carrier.side === 'HOME' ? 1 : -1;
        const refX = lastPassBallX ?? carrier.pos.x;
        const targetEndX = action.targetPlayer ? action.targetPlayer.pos.x : action.target.x;
        const netGainM = (targetEndX - refX) * attackDirPass;
        if (netGainM >= OFFENSIVE_AI_CALIBRATION.stagnantTerritoryGainM) {
          stagnantPassCount = 0;
          lastPassBallX = targetEndX;
        } else {
          stagnantPassCount += 1;
          if (lastPassBallX === null) lastPassBallX = carrier.pos.x;
        }
        lastPasserId = carrier.id;
        lastPasserPos = { ...carrier.pos };
        lastPassTimeSec = elapsedSec;

        const dir = normalize({
          x: action.target.x - ball.pos.x,
          y: action.target.y - ball.pos.y,
        });
        const traj = action.trajectoryKind ?? 'GROUND';
        const vz = action.initialVz ?? 0;
        ball.mode = 'IN_FLIGHT';
        ball.carrierId = null;
        ball.passTargetId = action.targetPlayer?.id ?? null;
        ball.isShot = false;
        ball.offsideFlagged = flagged;
        ball.offsideTargetId = flagged ? action.targetPlayer!.id : null;
        ball.offsideLineX = flagged ? offLine : null;
        ball.offsideSpot = flagged ? { ...action.targetPlayer!.pos } : null;
        ball.lastTouchSide = carrier.side;
        ball.vel = { x: dir.x * action.speed, y: dir.y * action.speed };
        ball.z = vz > 0 ? 0.15 : 0;
        ball.vz = vz;
        ball.trajectoryKind = traj;
        tackleCooldown = 0.25;
        lastEvent = { type: 'PASS', side: carrier.side, timer: 0.35 };
      }
    }
  } else {
    const prevBallPos: Vec2 = { x: ball.pos.x, y: ball.pos.y };
    ball.trail.push({ x: ball.pos.x, y: ball.pos.y, z: ball.z });
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;

    // Integração vertical (eixo Z) com gravidade e quique realista no gramado
    if (ball.z > 0 || ball.vz !== 0) {
      ball.z += ball.vz * dt;
      ball.vz -= BALL_PHYSICS_CALIBRATION.gravityMps2 * dt;
      if (ball.z <= 0) {
        ball.z = 0;
        if (Math.abs(ball.vz) > 1.8) {
          ball.vz = -ball.vz * BALL_PHYSICS_CALIBRATION.bounceRestitution;
        } else {
          ball.vz = 0;
          if (!ball.isShot) ball.trajectoryKind = 'GROUND';
        }
      }
    }

    const airborne = ball.z > 0.35;
    const drag = ball.isShot
      ? airborne
        ? BALL_PHYSICS_CALIBRATION.airDragShot
        : BALL_PHYSICS_CALIBRATION.groundDragShot
      : airborne
        ? BALL_PHYSICS_CALIBRATION.airDragPass
        : BALL_PHYSICS_CALIBRATION.groundDragPass;
    const damp = Math.max(0, 1 - drag * dt);
    ball.vel.x *= damp;
    ball.vel.y *= damp;

    if (Math.hypot(ball.vel.x, ball.vel.y) < 3.5 && ball.z < 0.25) {
      ball.mode = 'LOOSE';
      ball.isShot = false;
    }

    const inGoalMouth = ball.pos.y >= GOAL_TOP_Y && ball.pos.y <= GOAL_BOTTOM_Y;
    const underCrossbar = ball.z <= 2.65;
    if (ball.pos.x >= PITCH_WIDTH && inGoalMouth && underCrossbar) {
      homeScore += 1;
      goalBanner = { side: 'HOME', timer: 1.5 };
      eventBanner = {
        kind: 'GOAL',
        title: 'GOL!',
        subtitle: `VOCÊ · ${homeScore} × ${awayScore}`,
        side: 'HOME',
        timer: 1.5,
      };
      restartTimer = 1.45;
      pendingRestart = { kind: 'KICKOFF', side: 'AWAY' };
      ball.pos = { x: PITCH_WIDTH, y: ball.pos.y };
      ball.vel = { x: 0, y: 0 };
      ball.z = 0;
      ball.vz = 0;
      ball.trajectoryKind = 'GROUND';
      ball.mode = 'LOOSE';
      ball.offsideFlagged = false;
      lastEvent = { type: 'GOAL', side: 'HOME', timer: 1.5 };
      resetPassRhythm();
    } else if (ball.pos.x <= 0 && inGoalMouth && underCrossbar) {
      awayScore += 1;
      goalBanner = { side: 'AWAY', timer: 1.5 };
      eventBanner = {
        kind: 'GOAL',
        title: 'GOL!',
        subtitle: `RIVAL · ${homeScore} × ${awayScore}`,
        side: 'AWAY',
        timer: 1.5,
      };
      restartTimer = 1.45;
      pendingRestart = { kind: 'KICKOFF', side: 'HOME' };
      ball.pos = { x: 0, y: ball.pos.y };
      ball.vel = { x: 0, y: 0 };
      ball.z = 0;
      ball.vz = 0;
      ball.trajectoryKind = 'GROUND';
      ball.mode = 'LOOSE';
      ball.offsideFlagged = false;
      lastEvent = { type: 'GOAL', side: 'AWAY', timer: 1.5 };
      resetPassRhythm();
    } else if (
      ball.pos.y < 0.45 ||
      ball.pos.y > PITCH_HEIGHT - 0.45 ||
      ((ball.pos.x < 0.45 || ball.pos.x > PITCH_WIDTH - 0.45) && (!inGoalMouth || !underCrossbar))
    ) {
      const crossedEndline = ball.pos.x < 0.45 || ball.pos.x > PITCH_WIDTH - 0.45;
      ball.offsideFlagged = false;
      ball.offsideTargetId = null;
      ball.z = 0;
      ball.vz = 0;
      ball.trajectoryKind = 'GROUND';
      resetPassRhythm();

      if (crossedEndline) {
        const defendingEndSide: TeamSide = ball.pos.x < 0.45 ? 'HOME' : 'AWAY';
        const attackingEndSide: TeamSide = defendingEndSide === 'HOME' ? 'AWAY' : 'HOME';

        if (ball.lastTouchSide === defendingEndSide) {
          // ESCANTEIO!
          const cornerTop = ball.pos.y < PITCH_MID_Y;
          const taker = pickSetPieceTaker(players, attackingEndSide, prev.freeKickTakerNumber);
          const cornerSpot = setupCornerScene(players, attackingEndSide, defendingEndSide, cornerTop, taker);
          if (attackingEndSide === 'HOME') stats.homeCorners += 1;
          else stats.awayCorners += 1;

          possession = attackingEndSide;
          ball.pos = { ...cornerSpot };
          ball.vel = { x: 0, y: 0 };
          ball.mode = 'LOOSE';
          ball.carrierId = null;
          ball.passTargetId = null;
          ball.isShot = false;
          ball.trail = [];
          pendingRestart = {
            kind: 'CORNER',
            side: attackingEndSide,
            spot: cornerSpot,
            takerId: taker.id,
            cornerTop,
          };
          restartTimer = SET_PIECE_CALIBRATION.cornerPauseSec;
          wallSpots = [];
          eventBanner = {
            kind: 'CORNER',
            title: 'ESCANTEIO!',
            subtitle: `Cobrança: #${taker.number} ${taker.shortName}`,
            side: attackingEndSide,
            timer: 1.35,
          };
          lastEvent = { type: 'WHISTLE', side: attackingEndSide, timer: 0.9 };
        } else {
          // Tiro de meta (goleiro reinicia)
          const gk = players.find((p) => p.side === defendingEndSide && p.role === 'GK')!;
          possession = defendingEndSide;
          ball.mode = 'CARRIED';
          ball.carrierId = gk.id;
          ball.passTargetId = null;
          ball.isShot = false;
          ball.lastTouchSide = defendingEndSide;
          ball.pos = { x: gk.pos.x + (defendingEndSide === 'HOME' ? 1.4 : -1.4), y: gk.pos.y };
          ball.vel = { x: 0, y: 0 };
          ball.trail = [];
          decisionTimer = 0.25;
        }
      } else {
        // ARREMESSO LATERAL!
        const throwSide: TeamSide = ball.lastTouchSide === 'HOME' ? 'AWAY' : 'HOME';
        const defendingThrowSide: TeamSide = throwSide === 'HOME' ? 'AWAY' : 'HOME';
        const throwSpot: Vec2 = {
          x: clamp(ball.pos.x, 3, PITCH_WIDTH - 3),
          y: ball.pos.y < PITCH_MID_Y ? 0.5 : PITCH_HEIGHT - 0.5,
        };
        const taker =
          players
            .filter((p) => p.side === throwSide && !p.sentOff && p.role !== 'GK')
            .sort((a, b) => {
              const fbBonusA = ['LD', 'LE', 'PE', 'PD'].includes(a.role) ? -5 : 0;
              const fbBonusB = ['LD', 'LE', 'PE', 'PD'].includes(b.role) ? -5 : 0;
              return (dist(a.pos, throwSpot) + fbBonusA) - (dist(b.pos, throwSpot) + fbBonusB);
            })[0] ?? players.find((p) => p.side === throwSide && !p.sentOff)!;

        setupThrowInScene(players, throwSpot, throwSide, defendingThrowSide, taker);
        if (throwSide === 'HOME') stats.homeThrowIns += 1;
        else stats.awayThrowIns += 1;

        possession = throwSide;
        ball.pos = { ...taker.pos };
        ball.vel = { x: 0, y: 0 };
        ball.mode = 'LOOSE';
        ball.carrierId = null;
        ball.passTargetId = null;
        ball.isShot = false;
        ball.trail = [];
        pendingRestart = {
          kind: 'THROW_IN',
          side: throwSide,
          spot: throwSpot,
          takerId: taker.id,
        };
        restartTimer = SET_PIECE_CALIBRATION.throwInPauseSec;
        wallSpots = [];
        eventBanner = {
          kind: 'THROW_IN',
          title: 'LATERAL',
          subtitle: `${throwSide === 'HOME' ? 'VOCÊ' : prev.opponent.shortName} · #${taker.number} ${taker.shortName}`,
          side: throwSide,
          timer: 1.0,
        };
        lastEvent = { type: 'WHISTLE', side: throwSide, timer: 0.65 };
      }
    } else {
      for (const p of players) {
        if (p.sentOff) continue;
        const catchRadius = p.role === 'GK' ? PLAYER_RADIUS + 1.0 : PLAYER_RADIUS + 0.45;
        const segDist = pointToSegmentDist(p.pos, prevBallPos, ball.pos);

        // Detecção de impedimento quando o jogador irregular alcança a bola
        if (
          ball.offsideFlagged &&
          ball.offsideTargetId === p.id &&
          segDist <= catchRadius + 1.1 &&
          ball.z <= BALL_PHYSICS_CALIBRATION.aerialTargetReachHeightM + 0.35
        ) {
          const oppSide: TeamSide = p.side === 'HOME' ? 'AWAY' : 'HOME';
          if (p.side === 'HOME') stats.homeOffsides += 1;
          else stats.awayOffsides += 1;

          offsideLineVisual = {
            x: ball.offsideLineX ?? p.pos.x,
            timer: 1.4,
          };
          pendingRestart = {
            kind: 'OFFSIDE_FK',
            side: oppSide,
            spot: ball.offsideSpot ? { ...ball.offsideSpot } : { ...p.pos },
          };
          restartTimer = 1.1;
          eventBanner = {
            kind: 'OFFSIDE',
            title: 'IMPEDIMENTO!',
            subtitle: `#${p.number} ${p.shortName} estava à frente da linha`,
            side: p.side,
            timer: 1.25,
          };
          ball.vel = { x: 0, y: 0 };
          ball.z = 0;
          ball.vz = 0;
          ball.trajectoryKind = 'GROUND';
          ball.mode = 'LOOSE';
          ball.offsideFlagged = false;
          ball.offsideTargetId = null;
          lastEvent = { type: 'WHISTLE', side: oppSide, timer: 0.9 };
          resetPassRhythm();
          break;
        }

        // Alcance vertical: bolas altas passam por cima de marcadores intermediários!
        const maxReachZ =
          p.role === 'GK'
            ? BALL_PHYSICS_CALIBRATION.gkReachHeightM
            : ball.passTargetId === p.id
              ? BALL_PHYSICS_CALIBRATION.aerialTargetReachHeightM
              : BALL_PHYSICS_CALIBRATION.outfieldInterceptMaxHeightM;
        if (ball.z > maxReachZ) continue;

        // Interceptação ativa de passes rasteiros / meia-altura por volantes e marcadores
        if (
          ball.mode === 'IN_FLIGHT' &&
          !ball.isShot &&
          p.side !== ball.lastTouchSide &&
          p.role !== 'GK'
        ) {
          const defSkill = (p.attributes.defending * 0.65 + p.attributes.tacticalIQ * 0.35) / 100;
          const interceptRadius =
            BALL_PHYSICS_CALIBRATION.baseInterceptRadiusM +
            defSkill *
              (BALL_PHYSICS_CALIBRATION.maxInterceptRadiusM - BALL_PHYSICS_CALIBRATION.baseInterceptRadiusM);
          if (segDist <= interceptRadius) {
            const heightPenalty = ball.z > 0.7 ? (ball.z - 0.7) * 0.28 : 0;
            const ballSpd = Math.hypot(ball.vel.x, ball.vel.y);
            const speedPenalty = clamp((ballSpd - 16) * 0.015, 0, 0.22);
            const proximityBonus = segDist < 0.85 ? 0.26 : 0;
            const interceptChance = clamp(
              0.38 + defSkill * 0.36 + proximityBonus - heightPenalty - speedPenalty,
              0.18,
              0.88
            );
            const roll = rng();
            // Corte de cruzamento dentro/perto da própria área: zagueiro pode mandar para escanteio!
            const inOwnDangerBox =
              (p.side === 'HOME' && p.pos.x < 22) || (p.side === 'AWAY' && p.pos.x > PITCH_WIDTH - 22);
            if (
              ball.trajectoryKind === 'CROSS' &&
              inOwnDangerBox &&
              roll < interceptChance &&
              rng() < SET_PIECE_CALIBRATION.crossClearanceCornerChance
            ) {
              const outX = p.side === 'HOME' ? -1 : 1;
              const outY = p.pos.y < PITCH_MID_Y ? -1 : 1;
              ball.vel = {
                x: outX * (17.5 + rng() * 5.5),
                y: outY * (14.5 + rng() * 6.0),
              };
              ball.z = Math.max(ball.z, 1.0);
              ball.vz = 3.2 + rng() * 1.8;
              ball.mode = 'LOOSE';
              ball.passTargetId = null;
              ball.offsideFlagged = false;
              ball.offsideTargetId = null;
              ball.lastTouchSide = p.side;
              tackleCooldown = 0.35;
              lastEvent = { type: 'SAVE', side: p.side, timer: 0.55 };
              resetPassRhythm();
              break;
            }
            if (roll < interceptChance * 0.66) {
              possession = p.side;
              ball.mode = 'CARRIED';
              ball.carrierId = p.id;
              ball.passTargetId = null;
              ball.isShot = false;
              ball.offsideFlagged = false;
              ball.offsideTargetId = null;
              ball.lastTouchSide = p.side;
              ball.vel = { x: 0, y: 0 };
              ball.z = 0;
              ball.vz = 0;
              ball.trajectoryKind = 'GROUND';
              tackleCooldown = 0.42;
              decisionTimer = 0.2;
              lastEvent = { type: 'STEAL', side: p.side, timer: 0.65 };
              resetPassRhythm();
              break;
            }
            if (roll < interceptChance) {
              // Desvio / corte parcial (em jogadas abertas espirra firme para a lateral)
              const deflectSign = p.pos.y < PITCH_MID_Y ? -1 : 1;
              const nearWing = p.pos.y < 22 || p.pos.y > PITCH_HEIGHT - 22;
              ball.vel.x = -ball.vel.x * 0.2 + (rng() - 0.5) * 4;
              ball.vel.y = deflectSign * (nearWing ? 15.5 + rng() * 7.5 : 8.0 + rng() * 5.5);
              ball.z = Math.max(ball.z, 0.35);
              ball.vz = 2.4 + rng() * 1.6;
              ball.mode = 'LOOSE';
              ball.passTargetId = null;
              ball.offsideFlagged = false;
              ball.offsideTargetId = null;
              ball.lastTouchSide = p.side;
              tackleCooldown = 0.3;
              lastEvent = { type: 'STEAL', side: p.side, timer: 0.5 };
              resetPassRhythm();
              break;
            }
          }
          continue;
        }

        if (segDist > catchRadius) continue;

        if (
          ball.mode === 'IN_FLIGHT' &&
          p.side === ball.lastTouchSide &&
          ball.passTargetId !== p.id &&
          tackleCooldown > 0.1
        ) {
          continue;
        }

        if (ball.isShot && p.side !== ball.lastTouchSide) {
          if (p.role === 'GK') {
            const saveChance = 0.3 + (p.attributes.defending / 100) * 0.44;
            if (rng() < saveChance) {
              if (rng() < SET_PIECE_CALIBRATION.gkParryChance) {
                // Espalmada do goleiro para fora da trave pela linha de fundo (gera escanteio limpo, nunca gol contra)
                const outX = p.side === 'HOME' ? -1 : 1;
                const outY = ball.pos.y < PITCH_MID_Y ? -1 : 1;
                ball.pos = {
                  x: ball.pos.x,
                  y: clamp(ball.pos.y + outY * 1.8, 1.5, PITCH_HEIGHT - 1.5),
                };
                ball.vel = {
                  x: outX * (10.5 + rng() * 4.0),
                  y: outY * (21.0 + rng() * 6.0),
                };
                ball.z = Math.max(ball.z, 0.95);
                ball.vz = 3.0 + rng() * 1.8;
                ball.mode = 'LOOSE';
                ball.carrierId = null;
                ball.passTargetId = null;
                ball.isShot = false;
                ball.offsideFlagged = false;
                ball.lastTouchSide = p.side;
                lastEvent = { type: 'SAVE', side: p.side, timer: 0.95 };
                resetPassRhythm();
                break;
              }
              possession = p.side;
              ball.mode = 'CARRIED';
              ball.carrierId = p.id;
              ball.passTargetId = null;
              ball.isShot = false;
              ball.offsideFlagged = false;
              ball.lastTouchSide = p.side;
              ball.vel = { x: 0, y: 0 };
              ball.z = 0;
              ball.vz = 0;
              ball.trajectoryKind = 'GROUND';
              decisionTimer = 0.45;
              lastEvent = { type: 'SAVE', side: p.side, timer: 1.0 };
              resetPassRhythm();
              break;
            }
          } else if (rng() < SET_PIECE_CALIBRATION.defenderShotBlockChance) {
            // Bloqueio do defensor (desvia pela linha de fundo -> escanteio, ou pela lateral)
            const towardEndline = rng() < 0.56;
            const defGoalDir = p.side === 'HOME' ? -1 : 1;
            const outY = p.pos.y < PITCH_MID_Y ? -1 : 1;
            ball.vel.x = towardEndline
              ? defGoalDir * (16.5 + rng() * 6.0)
              : -ball.vel.x * 0.25;
            ball.vel.y = outY * (14.5 + rng() * 6.5);
            ball.z = Math.max(ball.z, 0.6);
            ball.vz = 3.0 + rng() * 2.2;
            ball.isShot = false;
            ball.mode = 'LOOSE';
            ball.passTargetId = null;
            ball.lastTouchSide = p.side;
            lastEvent = { type: 'SAVE', side: p.side, timer: 0.6 };
            resetPassRhythm();
            break;
          }
          continue;
        }

        possession = p.side;
        ball.mode = 'CARRIED';
        ball.carrierId = p.id;
        ball.passTargetId = null;
        ball.isShot = false;
        ball.offsideFlagged = false;
        ball.offsideTargetId = null;
        ball.lastTouchSide = p.side;
        ball.vel = { x: 0, y: 0 };
        ball.z = 0;
        ball.vz = 0;
        ball.trajectoryKind = 'GROUND';
        tackleCooldown = 0.4;
        decisionTimer = 0.2;
        if (p.side !== prev.possession) {
          lastEvent = { type: 'STEAL', side: p.side, timer: 0.65 };
          resetPassRhythm();
        }
        break;
      }
    }
  }

  return {
    ...prev,
    elapsedSec,
    remainingSec,
    finished,
    homeScore,
    awayScore,
    possession,
    players,
    ball,
    decisionTimer,
    tackleCooldown,
    lastPasserId,
    lastPasserPos,
    lastPassTimeSec,
    stagnantPassCount,
    lastPassBallX,
    restartTimer,
    pendingRestart,
    wallSpots,
    goalBanner,
    eventBanner,
    offsideLineVisual,
    lastEvent,
    stats,
  };
}
