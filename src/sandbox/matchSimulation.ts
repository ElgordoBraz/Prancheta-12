import { DECISION_CALIBRATION, OFFBALL_RUN_TRIGGERS } from './calibration';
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
  DirectivePhase,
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

function chooseCarrierAction(
  carrier: SandboxPlayer,
  state: SandboxMatchState,
  rng: () => number
): {
  type: 'SHOOT' | 'PASS' | 'CARRY';
  target?: Vec2;
  targetPlayer?: SandboxPlayer;
  speed?: number;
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
  const carrierOverlap = hasRoleBehavior(state, carrier, 'OVERLAP_AS_WINGER', 'ATTACK');
  const carrierInverted = hasRoleBehavior(state, carrier, 'INVERT_INSIDE', 'ATTACK');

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
  const dribbleRule = isHome ? getActiveSituationalRule(carrier, 'DRIBBLE_TAKE_ON') : null;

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
      return {
        type: 'PASS',
        target: aim,
        targetPlayer: targetMate,
        speed: passSpeed,
        ruleHint: 'Cruzamento',
      };
    }
  }

  // 1. Finalização na área ou zona perigosa (calibrado pela distribuição real P75–P85 StatsBomb)
  const yDistFromCenter = Math.abs(carrier.pos.y - PITCH_MID_Y);
  const shootRange =
    shootRule || teamAllOutAttack
      ? DECISION_CALIBRATION.shootRangeAggressiveM
      : DECISION_CALIBRATION.shootRangeM;
  const shootWidth =
    shootRule || teamAllOutAttack
      ? DECISION_CALIBRATION.shootWidthM + 4.5
      : DECISION_CALIBRATION.shootWidthM;
  const inShootZone =
    ((distToGoal < shootRange && yDistFromCenter < shootWidth) ||
      (distToGoal < (shootRule ? 35 : DECISION_CALIBRATION.longShotOpenRangeM) &&
        yDistFromCenter < 11.5 &&
        nearestOppDist > 3.8)) &&
    !((teamWidePlay || carrierOverlap) && carrierOnWing && distToGoal > 14);

  if (inShootZone && carrier.role !== 'GK') {
    const gk = opponents.find((p) => p.role === 'GK');
    const preferTop = gk ? gk.pos.y > PITCH_MID_Y : rng() < 0.5;
    const spread = (rng() - 0.5) * 3.0;
    const aimY = clamp(
      (preferTop ? GOAL_TOP_Y + 1.3 : GOAL_BOTTOM_Y - 1.3) + spread,
      GOAL_TOP_Y + 0.65,
      GOAL_BOTTOM_Y - 0.65
    );
    const shotSpeed = 26 + (carrier.attributes.shooting / 100) * 11;
    return {
      type: 'SHOOT',
      target: { x: oppGoalX, y: aimY },
      speed: shotSpeed,
      ruleHint: shootRule ? 'Finalizando' : null,
    };
  }

  // 2. Avaliar passes (com variação real de WIDE_PLAY / COMPACT_CENTER / virada / overlap)
  let bestTeammate: SandboxPlayer | null = null;
  let bestScore = -Infinity;
  let bestPassTarget: Vec2 = carrier.pos;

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

    const passSpeed = 17 + (carrier.attributes.passing / 100) * 7.5;
    const flightTime = clamp(d / passSpeed, 0.25, 1.5);
    const leadTarget: Vec2 = isMakingChannelRun
      ? {
          x: clamp(mate.pos.x + mate.vel.x * flightTime * 0.8 + attackDir * 2.2, 4, PITCH_WIDTH - 4),
          y: clamp(mate.pos.y + mate.vel.y * flightTime * 0.6, 4, PITCH_HEIGHT - 4),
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

    const openness = clamp(minMateOppDist, 0, 14) * 2.0;
    const channelBonus = isMakingChannelRun ? 40 : 0;
    const visionBonus = isMakingChannelRun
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

    const forwardBonus = progress * (teamFastCounter ? 1.3 : 1.0);
    const safetyBonus =
      nearestOppDist < 4.8 && progress > -10
        ? DECISION_CALIBRATION.underPressureSafetyBonus
        : 0;
    const randomJitter = (rng() - 0.5) * 6;

    const score =
      openness +
      channelBonus +
      visionBonus +
      firstTimeBonus +
      shortBonus +
      counterBonus +
      overlapBonus +
      widthBonus +
      forwardBonus +
      safetyBonus -
      laneRisk -
      offsidePenalty -
      (d > 42 && !teamWidePlay ? 12 : 0) +
      randomJitter;

    if (score > bestScore) {
      bestScore = score;
      bestTeammate = mate;
      bestPassTarget = leadTarget;
    }
  }

  const wantsThroughBall =
    bestTeammate?.activeOrder?.intent === 'RUN_CHANNEL' && bestScore > 12;
  const passThreshold =
    dribbleRule && nearestOppDist > 3.6
      ? 38
      : firstTimeRule
        ? 10
        : teamPossessionShort
          ? DECISION_CALIBRATION.possessionShortThreshold
          : DECISION_CALIBRATION.passBaseThreshold;

  if (
    bestTeammate &&
    (wantsThroughBall ||
      (nearestOppDist < 5.0 && bestScore > 2) ||
      (bestScore > passThreshold && rng() < (firstTimeRule ? 0.92 : 0.76)) ||
      (carrier.role === 'GK' && bestScore > -10))
  ) {
    const d = dist(carrier.pos, bestPassTarget);
    const passSpeed = 17 + (carrier.attributes.passing / 100) * 7.5 + (wantsThroughBall || teamFastCounter ? 2.0 : 0);
    const inaccuracy = (1 - carrier.attributes.passing / 100) * (d * 0.06 + 0.4);
    const targetWithError: Vec2 = {
      x: clamp(bestPassTarget.x + (rng() - 0.5) * inaccuracy * 2, 3, PITCH_WIDTH - 3),
      y: clamp(bestPassTarget.y + (rng() - 0.5) * inaccuracy * 2, 3, PITCH_HEIGHT - 3),
    };
    const isWidePass = teamWidePlay && Math.abs(bestTeammate.pos.y - PITCH_MID_Y) > 17;
    return {
      type: 'PASS',
      target: targetWithError,
      targetPlayer: bestTeammate,
      speed: passSpeed,
      ruleHint:
        firstTimeRule && firstTimeRule.targetPlayerNumber === bestTeammate.number
          ? `1ª p/ #${bestTeammate.number}`
          : isWidePass
            ? 'Por fora'
            : null,
    };
  }

  // 3. Condução (em WIDE_PLAY ou OVERLAP_AS_WINGER, avança pela lateral; em INVERT_INSIDE, fecha ao meio-espaço)
  let steerY = (PITCH_MID_Y - carrier.pos.y) * 0.16;
  let steerX = attackDir * 12;
  if ((teamWidePlay || carrierOverlap) && carrierOnWing && distToGoal > 14) {
    const flankY = carrier.pos.y < PITCH_MID_Y ? 8 : PITCH_HEIGHT - 8;
    steerY = (flankY - carrier.pos.y) * 0.55;
    steerX = attackDir * 14;
  } else if (carrierInverted) {
    const halfSpaceY =
      carrier.tacticalHomePos.y < PITCH_MID_Y ? PITCH_MID_Y - 9.5 : PITCH_MID_Y + 9.5;
    steerY = (halfSpaceY - carrier.pos.y) * 0.55;
    steerX = attackDir * 11;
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
            : null,
    target: {
      x: clamp(carrier.pos.x + steerX, 6, PITCH_WIDTH - 6),
      y: clamp(carrier.pos.y + steerY, 6, PITCH_HEIGHT - 6),
    },
  };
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
      pendingRestart: null,
      restartTimer: 0,
      wallSpots: [],
      tackleCooldown: 0.4,
      lastEvent: { type: 'SHOT', side: pending.side, timer: 0.6 },
    };
  }

  // FREE_KICK
  const taker =
    players.find((p) => p.id === pending.takerId && !p.sentOff) ??
    pickSetPieceTaker(players, pending.side, state.freeKickTakerNumber);
  const oppGoalX = pending.side === 'HOME' ? PITCH_WIDTH : 0;

  if (pending.isDirectShot) {
    const fkSkill = taker.attributes.freeKick / 100;
    const cornerY = rng() < 0.5 ? GOAL_TOP_Y + 0.95 : GOAL_BOTTOM_Y - 0.95;
    const errorSpan = (1 - fkSkill) * 5.8;
    const aimY = clamp(cornerY + (rng() - 0.5) * errorSpan, GOAL_TOP_Y - 2.2, GOAL_BOTTOM_Y + 2.2);
    const hitWall = fkSkill < 0.68 && rng() < 0.45 - fkSkill * 0.4;
    const dir = normalize({ x: oppGoalX - pending.spot.x, y: aimY - pending.spot.y });
    const speed = hitWall ? 14 : 24 + fkSkill * 14;

    return {
      ...state,
      players,
      possession: pending.side,
      ball: {
        pos: { ...pending.spot },
        vel: { x: hitWall ? -dir.x * 8 : dir.x * speed, y: dir.y * speed },
        mode: hitWall ? 'LOOSE' : 'IN_FLIGHT',
        carrierId: null,
        passTargetId: null,
        lastTouchSide: pending.side,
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
      pendingRestart: null,
      restartTimer: 0,
      wallSpots: [],
      tackleCooldown: 0.35,
      lastEvent: { type: hitWall ? 'SAVE' : 'SHOT', side: pending.side, timer: 0.7 },
    };
  }

  // Falta longe: saída/lançamento rápido para colega livre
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

  let players = prev.players.map((p) => ({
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
          const runTarget: Vec2 = {
            x: clamp(player.pos.x + 22, 58, 90),
            y: clamp(player.pos.y + (PITCH_MID_Y - player.pos.y) * 0.45, 14, PITCH_HEIGHT - 14),
          };
          player.activeOrder = {
            instructionId: runRule.id,
            intent: 'RUN_CHANNEL',
            phase: 'ATTACK',
            targetMode: 'BLENDED_TARGET',
            situationTag: 'ATTACK_CHANNEL_BEHIND_LINE',
            origin: { ...player.pos },
            target: runTarget,
            delayRemaining: runRule.status === 'PARTIAL' ? 0.35 : 0,
            durationRemaining: 3.8,
            fromMemory: true,
            status: runRule.status,
          };
          player.memoryCooldown = 5.2;
          player.activeRuleHint = 'Facão';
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
              x: clamp(carrier.pos.x - dir.x * 7, 10, PITCH_WIDTH - 10),
              y: clamp(carrier.pos.y - dir.y * 7, 8, PITCH_HEIGHT - 8),
            },
            delayRemaining: dropRule.status === 'PARTIAL' ? 0.35 : 0,
            durationRemaining: 2.8,
            fromMemory: true,
            status: dropRule.status,
          };
          player.memoryCooldown = 5.0;
          player.activeRuleHint = 'Aproximando';
        } else {
          const triggered = findTriggeredInstruction(player, intermediateState);
          if (triggered) {
            player.activeOrder = triggered;
            player.memoryCooldown = 5.6;
            if (triggered.intent === 'COVER_GK') {
              player.activeRuleHint = 'Cobrindo GK';
            }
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

      if (farPostRunner) {
        farPostRunner.activeOrder = {
          instructionId: 'auto_far_post',
          intent: 'RUN_CHANNEL',
          phase: 'ATTACK',
          targetMode: 'BLENDED_TARGET',
          situationTag: 'ATTACK_CHANNEL_BEHIND_LINE',
          origin: { ...farPostRunner.pos },
          target: {
            x: 91.5,
            y: PITCH_MID_Y + oppFlankSign * 6.5,
          },
          delayRemaining: 0,
          durationRemaining: OFFBALL_RUN_TRIGGERS.farPostDurationSec,
          fromMemory: true,
          status: 'LEARNED',
        };
        farPostRunner.memoryCooldown = OFFBALL_RUN_TRIGGERS.farPostCooldownSec;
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

      if (supportRunner) {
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
            x: clamp(carrier.pos.x - dir.x * 8.5, 10, PITCH_WIDTH - 10),
            y: clamp(carrier.pos.y - dir.y * 8.5, 8, PITCH_HEIGHT - 8),
          },
          delayRemaining: 0,
          durationRemaining: OFFBALL_RUN_TRIGGERS.supportDurationSec,
          fromMemory: true,
          status: 'LEARNED',
        };
        supportRunner.memoryCooldown = OFFBALL_RUN_TRIGGERS.supportCooldownSec;
        supportRunner.activeRuleHint = 'Apoio curto';
      }
    }
  }

  const defendingSide: TeamSide = possession === 'HOME' ? 'AWAY' : 'HOME';
  const sortedDefenders = players
    .filter((p) => p.side === defendingSide && !p.sentOff && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos));
  const primaryPresserId = sortedDefenders[0]?.id ?? null;
  const secondaryPresserId =
    highPressActive ? sortedDefenders[1]?.id ?? null : null;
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
      const isHolding = isHome && player.holdForTargetTimer > 0 && player.activeRuleHint?.startsWith('Segurando');
      const teamWide = hasTeamOrder(intermediateState, 'WIDE_PLAY', player.side);
      const carrierOverlap = hasRoleBehavior(intermediateState, player, 'OVERLAP_AS_WINGER', 'ATTACK');
      const carrierInverted = hasRoleBehavior(intermediateState, player, 'INVERT_INSIDE', 'ATTACK');
      const onWing = Math.abs(player.pos.y - PITCH_MID_Y) > 16;

      let dY = (PITCH_MID_Y - player.pos.y) * 0.25;
      if ((teamWide || carrierOverlap) && onWing && Math.abs((isHome ? PITCH_WIDTH : 0) - player.pos.x) > 14) {
        const flankY = player.pos.y < PITCH_MID_Y ? 8 : PITCH_HEIGHT - 8;
        dY = (flankY - player.pos.y) * 0.55;
      } else if (carrierInverted) {
        const halfSpaceY =
          player.tacticalHomePos.y < PITCH_MID_Y ? PITCH_MID_Y - 9.5 : PITCH_MID_Y + 9.5;
        dY = (halfSpaceY - player.pos.y) * 0.55;
      }

      desired = {
        x: clamp(player.pos.x + dir * (isHolding ? 3.0 : 10), 6, PITCH_WIDTH - 6),
        y: clamp(player.pos.y + dY, 5, PITCH_HEIGHT - 5),
      };
      const closestOpp = players
        .filter((p) => p.side !== player.side && !p.sentOff && p.role !== 'GK')
        .sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos))[0];
      if (closestOpp && dist(closestOpp.pos, player.pos) < 7) {
        desired.y = clamp(
          desired.y + (player.pos.y >= closestOpp.pos.y ? 5 : -5),
          5,
          PITCH_HEIGHT - 5
        );
      }
      speedFactor = isHolding ? 0.45 : 0.82;
    } else if (ball.mode === 'IN_FLIGHT' && ball.passTargetId === player.id) {
      desired = {
        x: clamp(ball.pos.x + ball.vel.x * 0.22, 3, PITCH_WIDTH - 3),
        y: clamp(ball.pos.y + ball.vel.y * 0.22, 3, PITCH_HEIGHT - 3),
      };
      speedFactor = 1.05;
    } else if (ball.mode === 'LOOSE' && (player.id === homeChaser?.id || player.id === awayChaser?.id)) {
      desired = { ...ball.pos };
      speedFactor = 1.02;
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
        desired = {
          x: clamp(desired.x * 0.72 + dangerRunner.pos.x * 0.28, 74, 96),
          y: clamp(desired.y * 0.75 + dangerRunner.pos.y * 0.25, 14, PITCH_HEIGHT - 14),
        };
        speedFactor = 0.82;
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
    ball.trail = [];

    // Checar desarme / falta / cartão / pênalti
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
            ? 0.02
            : clamp(
                0.06 +
                  (tackler.attributes.aggression / 100) * 0.18 -
                  (tackler.attributes.defending / 100) * 0.11,
                0.03,
                0.28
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
            const isDirectShot = distToGoal <= 31;
            const newWallSpots: Vec2[] = [];

            if (isDirectShot) {
              const dirToGoal = normalize({ x: oppGoalX - spot.x, y: PITCH_MID_Y - spot.y });
              const perp = { x: -dirToGoal.y, y: dirToGoal.x };
              const wallCenter = {
                x: clamp(spot.x + dirToGoal.x * 9.15, 4, PITCH_WIDTH - 4),
                y: clamp(spot.y + dirToGoal.y * 9.15, 4, PITCH_HEIGHT - 4),
              };
              for (const offsetM of [-1.45, 0, 1.45]) {
                newWallSpots.push({
                  x: clamp(wallCenter.x + perp.x * offsetM, 3, PITCH_WIDTH - 3),
                  y: clamp(wallCenter.y + perp.y * offsetM, 3, PITCH_HEIGHT - 3),
                });
              }
              const wallDefenders = players
                .filter((p) => p.side === tackler.side && !p.sentOff && p.role !== 'GK')
                .sort((a, b) => dist(a.pos, wallCenter) - dist(b.pos, wallCenter))
                .slice(0, 3);
              wallDefenders.forEach((wd, i) => {
                if (newWallSpots[i]) wd.pos = { ...newWallSpots[i] };
              });
            }

            taker.pos = {
              x: clamp(spot.x + (carrier.side === 'HOME' ? -1.4 : 1.4), 3, PITCH_WIDTH - 3),
              y: spot.y,
            };
            ball.pos = { ...spot };
            ball.vel = { x: 0, y: 0 };
            ball.mode = 'LOOSE';
            ball.carrierId = null;
            pendingRestart = {
              kind: 'FREE_KICK',
              side: carrier.side,
              spot,
              takerId: taker.id,
              isDirectShot,
              wallSpots: newWallSpots,
            };
            restartTimer = 1.35;
            wallSpots = newWallSpots;
            eventBanner = {
              kind: cardText.includes('VERMELHO') ? 'CARD' : 'FOUL',
              title: isDirectShot ? 'FALTA PERIGOSA!' : 'FALTA!',
              subtitle: isDirectShot
                ? `Cobrança: #${taker.number} ${taker.shortName} (FLT ${taker.attributes.freeKick})${cardText}`
                : `Falta de #${tackler.number} ${tackler.shortName}${cardText}`,
              side: carrier.side,
              timer: 1.45,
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
        } else {
          tackleCooldown = 0.45;
        }
      }
    }

    if (ball.mode === 'CARRIED' && ball.carrierId === carrier.id && decisionTimer <= 0) {
      decisionTimer = carrier.side === 'HOME' && fastCounterActive ? 0.16 : 0.24;
      const action = chooseCarrierAction(carrier, { ...intermediateState, players, ball, possession }, rng);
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
        tackleCooldown = 0.35;
        if (carrier.side === 'HOME') stats.homeShots += 1;
        else stats.awayShots += 1;
        lastEvent = { type: 'SHOT', side: carrier.side, timer: 0.7 };
      } else if (action.type === 'PASS' && action.target && action.speed) {
        const offLine = carrier.side === 'HOME' ? offsideLineHome : offsideLineAway;
        const flagged = action.targetPlayer
          ? isPlayerOffsideAtPass(action.targetPlayer, ball.pos, carrier.side, offLine)
          : false;

        const dir = normalize({
          x: action.target.x - ball.pos.x,
          y: action.target.y - ball.pos.y,
        });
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
        tackleCooldown = 0.25;
        lastEvent = { type: 'PASS', side: carrier.side, timer: 0.35 };
      }
    }
  } else {
    ball.trail.push({ ...ball.pos });
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;

    const drag = ball.isShot ? 0.45 : 0.95;
    const damp = Math.max(0, 1 - drag * dt);
    ball.vel.x *= damp;
    ball.vel.y *= damp;

    if (Math.hypot(ball.vel.x, ball.vel.y) < 3.5) {
      ball.mode = 'LOOSE';
      ball.isShot = false;
    }

    const inGoalMouth = ball.pos.y >= GOAL_TOP_Y && ball.pos.y <= GOAL_BOTTOM_Y;
    if (ball.pos.x >= PITCH_WIDTH && inGoalMouth) {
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
      ball.mode = 'LOOSE';
      ball.offsideFlagged = false;
      lastEvent = { type: 'GOAL', side: 'HOME', timer: 1.5 };
    } else if (ball.pos.x <= 0 && inGoalMouth) {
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
      ball.mode = 'LOOSE';
      ball.offsideFlagged = false;
      lastEvent = { type: 'GOAL', side: 'AWAY', timer: 1.5 };
    } else if (
      ball.pos.y < 0.6 ||
      ball.pos.y > PITCH_HEIGHT - 0.6 ||
      (ball.pos.x < 0.5 && !inGoalMouth) ||
      (ball.pos.x > PITCH_WIDTH - 0.5 && !inGoalMouth)
    ) {
      const restartSide: TeamSide = ball.lastTouchSide === 'HOME' ? 'AWAY' : 'HOME';
      ball.offsideFlagged = false;
      if (ball.pos.x < 0.5 || ball.pos.x > PITCH_WIDTH - 0.5) {
        const gkSide: TeamSide = ball.pos.x < 0.5 ? 'HOME' : 'AWAY';
        const gk = players.find((p) => p.side === gkSide && p.role === 'GK')!;
        possession = gkSide;
        ball.mode = 'CARRIED';
        ball.carrierId = gk.id;
        ball.passTargetId = null;
        ball.isShot = false;
        ball.lastTouchSide = gkSide;
        ball.pos = { x: gk.pos.x + (gkSide === 'HOME' ? 1.4 : -1.4), y: gk.pos.y };
        ball.vel = { x: 0, y: 0 };
        decisionTimer = 0.25;
      } else {
        const clampedY = clamp(ball.pos.y, 4, PITCH_HEIGHT - 4);
        const clampedX = clamp(ball.pos.x, 8, PITCH_WIDTH - 8);
        const taker = players
          .filter((p) => p.side === restartSide && !p.sentOff && p.role !== 'GK')
          .sort((a, b) => dist(a.pos, { x: clampedX, y: clampedY }) - dist(b.pos, { x: clampedX, y: clampedY }))[0];
        if (taker) {
          taker.pos = { x: clampedX, y: clampedY };
          possession = restartSide;
          ball.mode = 'CARRIED';
          ball.carrierId = taker.id;
          ball.passTargetId = null;
          ball.isShot = false;
          ball.lastTouchSide = restartSide;
          ball.pos = { x: clampedX, y: clampedY };
          ball.vel = { x: 0, y: 0 };
          decisionTimer = 0.25;
        }
      }
    } else {
      for (const p of players) {
        if (p.sentOff) continue;
        const catchRadius = p.role === 'GK' ? PLAYER_RADIUS + 0.95 : PLAYER_RADIUS + 0.42;
        const d = dist(p.pos, ball.pos);

        // Detecção de impedimento quando o jogador irregular alcança a bola
        if (
          ball.offsideFlagged &&
          ball.offsideTargetId === p.id &&
          d <= catchRadius + 1.1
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
          ball.mode = 'LOOSE';
          ball.offsideFlagged = false;
          ball.offsideTargetId = null;
          lastEvent = { type: 'WHISTLE', side: oppSide, timer: 0.9 };
          break;
        }

        if (d > catchRadius) continue;

        if (ball.mode === 'IN_FLIGHT' && p.side === ball.lastTouchSide && ball.passTargetId !== p.id && tackleCooldown > 0.1) {
          continue;
        }

        if (ball.isShot && p.side !== ball.lastTouchSide) {
          if (p.role === 'GK') {
            const saveChance = 0.28 + (p.attributes.defending / 100) * 0.44;
            if (rng() < saveChance) {
              possession = p.side;
              ball.mode = 'CARRIED';
              ball.carrierId = p.id;
              ball.passTargetId = null;
              ball.isShot = false;
              ball.offsideFlagged = false;
              ball.lastTouchSide = p.side;
              ball.vel = { x: 0, y: 0 };
              decisionTimer = 0.45;
              lastEvent = { type: 'SAVE', side: p.side, timer: 1.0 };
              break;
            }
          } else if (rng() < 0.2) {
            ball.vel.x *= -0.35;
            ball.vel.y += (rng() - 0.5) * 8;
            ball.isShot = false;
            ball.mode = 'LOOSE';
            ball.lastTouchSide = p.side;
            lastEvent = { type: 'SAVE', side: p.side, timer: 0.6 };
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
        tackleCooldown = 0.4;
        decisionTimer = 0.2;
        if (p.side !== prev.possession) {
          lastEvent = { type: 'STEAL', side: p.side, timer: 0.65 };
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
