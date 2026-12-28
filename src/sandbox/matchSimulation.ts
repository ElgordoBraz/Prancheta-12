import { computeBaseAnchor, createInitialPlayers, getKickoffPositionForPlayer } from './teams';
import { isGkExposed1v1, resolveDynamicOrderTarget } from './situationDetector';
import { findTriggeredInstruction } from './tacticalCommands';
import {
  BALL_RADIUS,
  GOAL_BOTTOM_Y,
  GOAL_TOP_Y,
  PITCH_HEIGHT,
  PITCH_MID_X,
  PITCH_MID_Y,
  PITCH_WIDTH,
  PLAYER_RADIUS,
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
  // Escala FIFA realista (~7.2 m/s a ~8.5 m/s)
  return 4.6 + (player.attributes.speed / 100) * 4.4;
}

function hasTeamOrder(state: SandboxMatchState, id: TeamOrderId): boolean {
  return state.activeTeamOrders.some((o) => o.id === id);
}

export function createSandboxMatch(): SandboxMatchState {
  const players = createInitialPlayers();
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
    possession: 'HOME',
    homeScore: 0,
    awayScore: 0,
    players,
    ball: {
      pos: { x: home10.pos.x + 1.25, y: home10.pos.y },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: home10.id,
      passTargetId: null,
      lastTouchSide: 'HOME',
      isShot: false,
      trail: [],
    },
    decisionTimer: 0.24,
    tackleCooldown: 0.4,
    restartTimer: 0,
    goalBanner: null,
    lastEvent: null,
    stats: {
      homeShots: 0,
      awayShots: 0,
      homePossessionSec: 0,
      awayPossessionSec: 0,
      commandsGiven: 0,
      patternsLearned: 0,
    },
  };
}

function resetPositionsForKickoff(
  players: SandboxPlayer[],
  kickoffSide: TeamSide
): { players: SandboxPlayer[]; carrierId: string; ballPos: Vec2 } {
  const updated = players.map((p) => {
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
    updated.find((p) => p.side === kickoffSide && p.number === 10) ??
    updated.find((p) => p.side === kickoffSide && p.number === 9)!;
  carrier.pos = { x: kickoffSide === 'HOME' ? 49.5 : 55.5, y: PITCH_MID_Y };

  const ballPos = {
    x: carrier.pos.x + (kickoffSide === 'HOME' ? 1.25 : -1.25),
    y: carrier.pos.y,
  };

  return { players: updated, carrierId: carrier.id, ballPos };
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

  const opponents = state.players.filter((p) => p.side !== carrier.side);
  const teammates = state.players.filter((p) => p.side === carrier.side && p.id !== carrier.id);

  // Ordens coletivas aplicáveis ao portador HOME
  const teamPossessionShort = isHome && hasTeamOrder(state, 'POSSESSION_SHORT');
  const teamFastCounter = isHome && hasTeamOrder(state, 'FAST_COUNTER');
  const teamAllOutAttack = isHome && hasTeamOrder(state, 'ALL_OUT_ATTACK');

  let nearestOppDist = Infinity;
  let nearestOpp: SandboxPlayer | null = null;
  for (const opp of opponents) {
    if (opp.role === 'GK') continue;
    const d = dist(carrier.pos, opp.pos);
    if (d < nearestOppDist) {
      nearestOppDist = d;
      nearestOpp = opp;
    }
  }

  const holdPassRule = isHome ? getActiveSituationalRule(carrier, 'HOLD_AND_PASS_ON_OPENING') : null;
  const firstTimeRule = isHome ? getActiveSituationalRule(carrier, 'PASS_FIRST_TIME') : null;
  const shootRule = isHome ? getActiveSituationalRule(carrier, 'SHOOT_AGGRESSIVE') : null;
  const dribbleRule = isHome ? getActiveSituationalRule(carrier, 'DRIBBLE_TAKE_ON') : null;

  // Regra prioritária: segurar a bola e tocar quando o companheiro passando tiver linha limpa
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

  // 1. Finalização na área ou zona perigosa
  const yDistFromCenter = Math.abs(carrier.pos.y - PITCH_MID_Y);
  const shootRange = shootRule || teamAllOutAttack ? 35 : 25;
  const shootWidth = shootRule || teamAllOutAttack ? 20 : 17.5;
  const inShootZone =
    (distToGoal < shootRange && yDistFromCenter < shootWidth) ||
    (distToGoal < (shootRule ? 39 : 31) && yDistFromCenter < 12 && nearestOppDist > 3.8);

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

  // 2. Avaliar passes
  let bestTeammate: SandboxPlayer | null = null;
  let bestScore = -Infinity;
  let bestPassTarget: Vec2 = carrier.pos;

  for (const mate of teammates) {
    if (mate.role === 'GK' && distToGoal < 74) continue;
    const d = dist(carrier.pos, mate.pos);
    if (d < 4.5 || d > 48) continue;

    const progress = (mate.pos.x - carrier.pos.x) * attackDir;
    if (progress < -18 && nearestOppDist > 5.5) continue;

    const isMakingChannelRun =
      mate.activeOrder?.intent === 'RUN_CHANNEL' &&
      mate.activeOrder.delayRemaining <= 0.15;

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
    const visionBonus = isMakingChannelRun ? (carrier.attributes.passing / 100) * 14 : 0;
    const firstTimeBonus =
      firstTimeRule && (!firstTimeRule.targetPlayerNumber || firstTimeRule.targetPlayerNumber === mate.number)
        ? firstTimeRule.status === 'LEARNED'
          ? 52
          : 26
        : 0;
    const shortBonus = teamPossessionShort ? (d <= 25 ? 16 : d > 32 ? -20 : 0) : 0;
    const counterBonus = teamFastCounter && progress > 10 ? 18 : 0;
    const forwardBonus = progress * (teamFastCounter ? 1.3 : 1.05);
    const safetyBonus = nearestOppDist < 4.8 && progress > -10 ? 16 : 0;
    const randomJitter = (rng() - 0.5) * 6;

    const score =
      openness +
      channelBonus +
      visionBonus +
      firstTimeBonus +
      shortBonus +
      counterBonus +
      forwardBonus +
      safetyBonus -
      laneRisk -
      (d > 38 ? 12 : 0) +
      randomJitter;

    if (score > bestScore) {
      bestScore = score;
      bestTeammate = mate;
      bestPassTarget = leadTarget;
    }
  }

  const wantsThroughBall =
    bestTeammate?.activeOrder?.intent === 'RUN_CHANNEL' && bestScore > 12;
  const passThreshold = dribbleRule && nearestOppDist > 3.6 ? 38 : firstTimeRule ? 10 : teamPossessionShort ? 16 : 21;

  if (
    bestTeammate &&
    (wantsThroughBall ||
      (nearestOppDist < 5.0 && bestScore > 2) ||
      (bestScore > passThreshold && rng() < (firstTimeRule ? 0.92 : 0.74)) ||
      (carrier.role === 'GK' && bestScore > -10))
  ) {
    const d = dist(carrier.pos, bestPassTarget);
    const passSpeed = 17 + (carrier.attributes.passing / 100) * 7.5 + (wantsThroughBall || teamFastCounter ? 2.0 : 0);
    const inaccuracy = (1 - carrier.attributes.passing / 100) * (d * 0.06 + 0.4);
    const targetWithError: Vec2 = {
      x: clamp(bestPassTarget.x + (rng() - 0.5) * inaccuracy * 2, 3, PITCH_WIDTH - 3),
      y: clamp(bestPassTarget.y + (rng() - 0.5) * inaccuracy * 2, 3, PITCH_HEIGHT - 3),
    };
    return {
      type: 'PASS',
      target: targetWithError,
      targetPlayer: bestTeammate,
      speed: passSpeed,
      ruleHint:
        firstTimeRule && firstTimeRule.targetPlayerNumber === bestTeammate.number
          ? `1ª p/ #${bestTeammate.number}`
          : null,
    };
  }

  // 3. Conduzir em direção ao gol
  let steerY = (PITCH_MID_Y - carrier.pos.y) * 0.16;
  let steerX = attackDir * 12;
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
    ruleHint: dribbleRule ? 'Partindo 1×1' : null,
    target: {
      x: clamp(carrier.pos.x + steerX, 6, PITCH_WIDTH - 6),
      y: clamp(carrier.pos.y + steerY, 6, PITCH_HEIGHT - 6),
    },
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

  let elapsedSec = prev.elapsedSec + dt;
  let remainingSec = Math.max(0, prev.remainingSec - dt);
  let finished = remainingSec <= 0;

  let homeScore = prev.homeScore;
  let awayScore = prev.awayScore;
  let possession = prev.possession;
  let decisionTimer = prev.decisionTimer - dt;
  let tackleCooldown = Math.max(0, prev.tackleCooldown - dt);
  let restartTimer = Math.max(0, prev.restartTimer - dt);
  let goalBanner = prev.goalBanner
    ? prev.goalBanner.timer - dt > 0
      ? { ...prev.goalBanner, timer: prev.goalBanner.timer - dt }
      : null
    : null;
  let lastEvent = prev.lastEvent
    ? prev.lastEvent.timer - dt > 0
      ? { ...prev.lastEvent, timer: prev.lastEvent.timer - dt }
      : null
    : null;

  const stats = {
    ...prev.stats,
    homePossessionSec: prev.stats.homePossessionSec + (possession === 'HOME' ? dt : 0),
    awayPossessionSec: prev.stats.awayPossessionSec + (possession === 'AWAY' ? dt : 0),
  };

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

  if (restartTimer > 0) {
    if (prev.restartTimer > 0 && restartTimer <= 0 && !finished) {
      if (ball.pos.x <= 0.5 || ball.pos.x >= PITCH_WIDTH - 0.5) {
        const kickoffSide: TeamSide = goalBanner
          ? goalBanner.side === 'HOME'
            ? 'AWAY'
            : 'HOME'
          : ball.lastTouchSide === 'HOME'
            ? 'AWAY'
            : 'HOME';
        const reset = resetPositionsForKickoff(players, kickoffSide);
        players = reset.players;
        possession = kickoffSide;
        ball = {
          pos: reset.ballPos,
          vel: { x: 0, y: 0 },
          mode: 'CARRIED',
          carrierId: reset.carrierId,
          passTargetId: null,
          lastTouchSide: kickoffSide,
          isShot: false,
          trail: [],
        };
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
      decisionTimer: 0.2,
      tackleCooldown: 0.5,
      restartTimer,
      goalBanner,
      lastEvent,
      stats,
    };
  }

  if (finished) {
    return {
      ...prev,
      elapsedSec,
      remainingSec: 0,
      finished: true,
      paused: true,
      homeScore,
      awayScore,
      possession,
      players,
      ball,
      decisionTimer,
      tackleCooldown,
      restartTimer: 0,
      goalBanner,
      lastEvent,
      stats,
    };
  }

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
  const carrier = ball.carrierId ? players.find((p) => p.id === ball.carrierId) ?? null : null;
  const highPressActive = hasTeamOrder(intermediateState, 'HIGH_PRESS');
  const protectBoxActive = hasTeamOrder(intermediateState, 'PROTECT_BOX');
  const fastCounterActive = hasTeamOrder(intermediateState, 'FAST_COUNTER');

  // Memória estrutural e regras situacionais (HOME)
  for (const player of players) {
    if (player.side !== 'HOME') continue;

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

  // Marcadores pressionando a bola (HIGH_PRESS coloca 2 marcadores na bola rival)
  const defendingSide: TeamSide = possession === 'HOME' ? 'AWAY' : 'HOME';
  const sortedDefenders = players
    .filter((p) => p.side === defendingSide && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos));
  const primaryPresserId = sortedDefenders[0]?.id ?? null;
  const secondaryPresserId =
    defendingSide === 'HOME' && highPressActive ? sortedDefenders[1]?.id ?? null : null;
  const protectCoverId =
    defendingSide === 'HOME' && protectBoxActive && gkExposedNow
      ? sortedDefenders[1]?.id ?? null
      : null;

  const homeChaser = players
    .filter((p) => p.side === 'HOME' && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos))[0];
  const awayChaser = players
    .filter((p) => p.side === 'AWAY' && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos))[0];

  // Atualizar movimento de cada jogador (escala FIFA sem empurra-empurra)
  for (const player of players) {
    const isCarrier = carrier?.id === player.id;
    const isHome = player.side === 'HOME';
    const maxSpd = playerMaxSpeed(player);
    let desired: Vec2 = computeBaseAnchor(
      player,
      ball.pos,
      possession,
      isHome ? prev.activeTeamOrders : []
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
      desired = {
        x: clamp(player.pos.x + dir * (isHolding ? 3.0 : 10), 6, PITCH_WIDTH - 6),
        y: clamp(player.pos.y + (PITCH_MID_Y - player.pos.y) * 0.25, 6, PITCH_HEIGHT - 6),
      };
      const closestOpp = players
        .filter((p) => p.side !== player.side && p.role !== 'GK')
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

    if (holdLineRule && possession === 'HOME' && !isCarrier) {
      desired.x = Math.min(desired.x, player.tacticalHomePos.x + 5);
    }

    const toTarget = { x: desired.x - player.pos.x, y: desired.y - player.pos.y };
    const distance = Math.hypot(toTarget.x, toTarget.y);

    // Separação suave (escala FIFA: ~2.66m sem trombada brusca)
    let sepX = 0;
    let sepY = 0;
    for (const other of players) {
      if (other.id === player.id) continue;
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

    if (tackleCooldown <= 0) {
      const tackler = players.find(
        (p) => p.side !== carrier.side && dist(p.pos, carrier.pos) < PLAYER_RADIUS * 2.05
      );
      if (tackler) {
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
        ball.lastTouchSide = carrier.side;
        ball.vel = { x: dir.x * action.speed, y: dir.y * action.speed };
        tackleCooldown = 0.35;
        if (carrier.side === 'HOME') stats.homeShots += 1;
        else stats.awayShots += 1;
        lastEvent = { type: 'SHOT', side: carrier.side, timer: 0.7 };
      } else if (action.type === 'PASS' && action.target && action.speed) {
        const dir = normalize({
          x: action.target.x - ball.pos.x,
          y: action.target.y - ball.pos.y,
        });
        ball.mode = 'IN_FLIGHT';
        ball.carrierId = null;
        ball.passTargetId = action.targetPlayer?.id ?? null;
        ball.isShot = false;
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
      restartTimer = 1.45;
      ball.pos = { x: PITCH_WIDTH, y: ball.pos.y };
      ball.vel = { x: 0, y: 0 };
      ball.mode = 'LOOSE';
      lastEvent = { type: 'GOAL', side: 'HOME', timer: 1.5 };
    } else if (ball.pos.x <= 0 && inGoalMouth) {
      awayScore += 1;
      goalBanner = { side: 'AWAY', timer: 1.5 };
      restartTimer = 1.45;
      ball.pos = { x: 0, y: ball.pos.y };
      ball.vel = { x: 0, y: 0 };
      ball.mode = 'LOOSE';
      lastEvent = { type: 'GOAL', side: 'AWAY', timer: 1.5 };
    } else if (
      ball.pos.y < 0.6 ||
      ball.pos.y > PITCH_HEIGHT - 0.6 ||
      ball.pos.x < 0.5 ||
      ball.pos.x > PITCH_WIDTH - 0.5
    ) {
      const restartSide: TeamSide = ball.lastTouchSide === 'HOME' ? 'AWAY' : 'HOME';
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
          .filter((p) => p.side === restartSide && p.role !== 'GK')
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
        const catchRadius = p.role === 'GK' ? PLAYER_RADIUS + 0.95 : PLAYER_RADIUS + 0.42;
        const d = dist(p.pos, ball.pos);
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
    goalBanner,
    lastEvent,
    stats,
  };
}
