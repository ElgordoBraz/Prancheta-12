import { computeBaseAnchor, createInitialPlayers, getKickoffPosition } from './teams';
import { findTriggeredInstruction } from './tacticalCommands';
import {
  BALL_RADIUS,
  GOAL_BOTTOM_Y,
  GOAL_TOP_Y,
  PITCH_HEIGHT,
  PITCH_WIDTH,
  PLAYER_RADIUS,
  SANDBOX_MATCH_DURATION_SEC,
  SandboxMatchState,
  SandboxPlayer,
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
  // ~10.8 u/s para vel 60; ~14.4 u/s para vel 88 (ótimo ritmo para campo 100x65)
  return 6.4 + (player.attributes.speed / 100) * 9.2;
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
    possession: 'HOME',
    homeScore: 0,
    awayScore: 0,
    players,
    ball: {
      pos: { x: home10.pos.x + 1.8, y: home10.pos.y },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: home10.id,
      passTargetId: null,
      lastTouchSide: 'HOME',
      isShot: false,
      trail: [],
    },
    decisionTimer: 0.25,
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
    const start = getKickoffPosition(p.side, p.number);
    return {
      ...p,
      pos: start,
      vel: { x: 0, y: 0 },
      facing: p.side === 'HOME' ? 0 : Math.PI,
      activeOrder: null,
      memoryCooldown: p.side === 'HOME' ? 1.5 : 0,
    };
  });

  const carrier =
    updated.find((p) => p.side === kickoffSide && p.number === 10) ??
    updated.find((p) => p.side === kickoffSide && p.number === 9)!;
  carrier.pos = { x: kickoffSide === 'HOME' ? 48 : 52, y: 32.5 };

  const ballPos = {
    x: carrier.pos.x + (kickoffSide === 'HOME' ? 1.8 : -1.8),
    y: carrier.pos.y,
  };

  return { players: updated, carrierId: carrier.id, ballPos };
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
} {
  const isHome = carrier.side === 'HOME';
  const attackDir = isHome ? 1 : -1;
  const oppGoalX = isHome ? PITCH_WIDTH : 0;
  const distToGoal = Math.abs(oppGoalX - carrier.pos.x);

  const opponents = state.players.filter((p) => p.side !== carrier.side);
  const teammates = state.players.filter((p) => p.side === carrier.side && p.id !== carrier.id);

  // Pressão imediata ao portador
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

  // 1. Finalização na área ou zona perigosa com ângulo razoável
  const yDistFromCenter = Math.abs(carrier.pos.y - 32.5);
  const inShootZone =
    (distToGoal < 24 && yDistFromCenter < 17) || (distToGoal < 30 && yDistFromCenter < 11 && nearestOppDist > 4.5);

  if (inShootZone && carrier.role !== 'GK') {
    const gk = opponents.find((p) => p.role === 'GK');
    // Mira no canto oposto ao posicionamento do goleiro
    const preferTop = gk ? gk.pos.y > 32.5 : rng() < 0.5;
    const spread = (rng() - 0.5) * 4.2;
    const aimY = clamp(
      (preferTop ? GOAL_TOP_Y + 2.0 : GOAL_BOTTOM_Y - 2.0) + spread,
      GOAL_TOP_Y + 0.9,
      GOAL_BOTTOM_Y - 0.9
    );
    const shotSpeed = 37 + (carrier.attributes.shooting / 100) * 14;
    return {
      type: 'SHOOT',
      target: { x: oppGoalX, y: aimY },
      speed: shotSpeed,
    };
  }

  // 2. Avaliar passes (com bônus enorme para colegas fazendo facão / RUN_CHANNEL!)
  let bestTeammate: SandboxPlayer | null = null;
  let bestScore = -Infinity;
  let bestPassTarget: Vec2 = carrier.pos;

  for (const mate of teammates) {
    if (mate.role === 'GK' && distToGoal < 70) continue;
    const d = dist(carrier.pos, mate.pos);
    if (d < 5.5 || d > 44) continue;

    // Progresso no campo em direção ao gol adversário
    const progress = (mate.pos.x - carrier.pos.x) * attackDir;
    if (progress < -18 && nearestOppDist > 6.5) continue;

    const isMakingChannelRun =
      mate.activeOrder?.intent === 'RUN_CHANNEL' &&
      mate.activeOrder.delayRemaining <= 0.15;

    // Projeção futura para bola enfiada na corrida
    const passSpeed = 24 + (carrier.attributes.passing / 100) * 9.5;
    const flightTime = clamp(d / passSpeed, 0.25, 1.35);
    const leadTarget: Vec2 = isMakingChannelRun
      ? {
          x: clamp(mate.pos.x + mate.vel.x * flightTime * 0.82 + attackDir * 2.5, 4, PITCH_WIDTH - 4),
          y: clamp(mate.pos.y + mate.vel.y * flightTime * 0.65, 4, PITCH_HEIGHT - 4),
        }
      : {
          x: clamp(mate.pos.x + mate.vel.x * flightTime * 0.35, 4, PITCH_WIDTH - 4),
          y: clamp(mate.pos.y + mate.vel.y * flightTime * 0.35, 4, PITCH_HEIGHT - 4),
        };

    // Checa interceptadores na linha do passe
    let laneRisk = 0;
    for (const opp of opponents) {
      if (opp.role === 'GK') continue;
      const segDist = pointToSegmentDist(opp.pos, carrier.pos, leadTarget);
      if (segDist < 3.6) laneRisk += 28;
      else if (segDist < 5.8) laneRisk += 10;
    }

    // Espaço livre ao redor do recebedor
    let minMateOppDist = Infinity;
    for (const opp of opponents) {
      const od = dist(leadTarget, opp.pos);
      if (od < minMateOppDist) minMateOppDist = od;
    }

    // Avalia se está à frente e livre
    const openness = clamp(minMateOppDist, 0, 14) * 2.1;
    const channelBonus = isMakingChannelRun ? 40 : 0;
    const visionBonus = isMakingChannelRun ? (carrier.attributes.passing / 100) * 14 : 0;
    const forwardBonus = progress * 1.15;
    const safetyBonus = nearestOppDist < 5.5 && progress > -10 ? 18 : 0;
    const randomJitter = (rng() - 0.5) * 6;

    const score =
      openness +
      channelBonus +
      visionBonus +
      forwardBonus +
      safetyBonus -
      laneRisk -
      (d > 34 ? 12 : 0) +
      randomJitter;

    if (score > bestScore) {
      bestScore = score;
      bestTeammate = mate;
      bestPassTarget = leadTarget;
    }
  }

  // Preferir enfiada imediatamente quando alguém dispara no facão com nota boa
  const wantsThroughBall =
    bestTeammate?.activeOrder?.intent === 'RUN_CHANNEL' && bestScore > 12;

  if (
    bestTeammate &&
    (wantsThroughBall ||
      (nearestOppDist < 6.2 && bestScore > 2) ||
      (bestScore > 22 && rng() < 0.72) ||
      (carrier.role === 'GK' && bestScore > -10))
  ) {
    const d = dist(carrier.pos, bestPassTarget);
    const passSpeed = 24 + (carrier.attributes.passing / 100) * 9.5 + (wantsThroughBall ? 2.5 : 0);
    // Pequena imprecisão natural conforme atributo de passe
    const inaccuracy = (1 - carrier.attributes.passing / 100) * (d * 0.08 + 0.5);
    const targetWithError: Vec2 = {
      x: clamp(bestPassTarget.x + (rng() - 0.5) * inaccuracy * 2, 3, PITCH_WIDTH - 3),
      y: clamp(bestPassTarget.y + (rng() - 0.5) * inaccuracy * 2, 3, PITCH_HEIGHT - 3),
    };
    return {
      type: 'PASS',
      target: targetWithError,
      targetPlayer: bestTeammate,
      speed: passSpeed,
    };
  }

  // 3. Conduzir em direção ao gol, desviando suavemente do marcador mais próximo
  let steerY = (32.5 - carrier.pos.y) * 0.16;
  let steerX = attackDir * 14;
  if (nearestOpp && nearestOppDist < 9) {
    const away = normalize({
      x: carrier.pos.x - nearestOpp.pos.x,
      y: carrier.pos.y - nearestOpp.pos.y,
    });
    steerX += away.x * 5;
    steerY += away.y * 9;
  }
  return {
    type: 'CARRY',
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
    vel: { ...p.vel },
    memoryCooldown: Math.max(0, p.memoryCooldown - dt),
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

  // Durante comemoração de gol ou reinício rápido
  if (restartTimer > 0) {
    if (prev.restartTimer > 0 && restartTimer <= 0 && !finished) {
      // Finalizou espera: retoma jogo no centro ou de quem reinicia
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

  // Checar encerramento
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

  // Disparar instruções aprendidas pela memória em jogadas parecidas (somente HOME)
  for (const player of players) {
    if (player.side !== 'HOME') continue;
    if (player.activeOrder && player.activeOrder.durationRemaining <= 0) {
      player.activeOrder = null;
    }
    if (!player.activeOrder && player.memoryCooldown <= 0 && ball.carrierId !== player.id) {
      const triggered = findTriggeredInstruction(player, intermediateState);
      if (triggered) {
        player.activeOrder = triggered;
        player.memoryCooldown = 5.8;
      }
    }
  }

  const carrier = ball.carrierId ? players.find((p) => p.id === ball.carrierId) ?? null : null;

  // Escolher qual defensor mais próximo pressiona o portador da bola
  const defendingSide: TeamSide = possession === 'HOME' ? 'AWAY' : 'HOME';
  const defOutfield = players.filter((p) => p.side === defendingSide && p.role !== 'GK');
  let primaryPresserId: string | null = null;
  let nearestPresserDist = Infinity;
  for (const def of defOutfield) {
    const d = dist(def.pos, ball.pos);
    if (d < nearestPresserDist) {
      nearestPresserDist = d;
      primaryPresserId = def.id;
    }
  }

  // Escolher jogador mais próximo para buscar bola solta ou passe
  const homeChaser = players
    .filter((p) => p.side === 'HOME' && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos))[0];
  const awayChaser = players
    .filter((p) => p.side === 'AWAY' && p.role !== 'GK')
    .sort((a, b) => dist(a.pos, ball.pos) - dist(b.pos, ball.pos))[0];

  // Atualizar movimento de cada jogador
  for (const player of players) {
    const isCarrier = carrier?.id === player.id;
    const isHome = player.side === 'HOME';
    const maxSpd = playerMaxSpeed(player);
    let desired: Vec2 = computeBaseAnchor(player, ball.pos, possession);
    let speedFactor = 0.85;

    if (player.role === 'GK') {
      const gkX = isHome ? 3.8 : PITCH_WIDTH - 3.8;
      const gkY = clamp(32.5 + (ball.pos.y - 32.5) * 0.34, GOAL_TOP_Y - 1, GOAL_BOTTOM_Y + 1);
      desired = { x: gkX, y: gkY };
      speedFactor = 0.95;
    } else if (isCarrier) {
      const dir = isHome ? 1 : -1;
      desired = {
        x: clamp(player.pos.x + dir * 10, 6, PITCH_WIDTH - 6),
        y: clamp(player.pos.y + (32.5 - player.pos.y) * 0.25, 6, PITCH_HEIGHT - 6),
      };
      // Desviar de zagueiro diretamente à frente
      const closestOpp = players
        .filter((p) => p.side !== player.side && p.role !== 'GK')
        .sort((a, b) => dist(a.pos, player.pos) - dist(b.pos, player.pos))[0];
      if (closestOpp && dist(closestOpp.pos, player.pos) < 8) {
        desired.y = clamp(
          desired.y + (player.pos.y >= closestOpp.pos.y ? 6 : -6),
          5,
          PITCH_HEIGHT - 5
        );
      }
      speedFactor = 0.82;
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
      // Corrida aprendida/facão ganha explosão extra
      speedFactor = player.activeOrder.status === 'LEARNED' ? 1.12 : 0.92;
      if (dist(player.pos, player.activeOrder.target) < 2.2) {
        player.activeOrder = { ...player.activeOrder, durationRemaining: Math.min(player.activeOrder.durationRemaining, 0.8) };
      }
    } else if (player.side === defendingSide && player.id === primaryPresserId) {
      desired = { ...ball.pos };
      speedFactor = 0.96;
    } else if (player.side === defendingSide && player.role.includes('CB')) {
      // Zagueiros recuam levemente quando ameaçados por facão, mas com delay natural
      const dangerRunner = players.find(
        (p) =>
          p.side !== player.side &&
          p.activeOrder?.intent === 'RUN_CHANNEL' &&
          dist(p.pos, player.pos) < 16
      );
      if (dangerRunner && !isHome) {
        desired = {
          x: clamp(desired.x * 0.72 + dangerRunner.pos.x * 0.28, 70, 91),
          y: clamp(desired.y * 0.75 + dangerRunner.pos.y * 0.25, 14, 51),
        };
        speedFactor = 0.78;
      }
    }

    const toTarget = { x: desired.x - player.pos.x, y: desired.y - player.pos.y };
    const distance = Math.hypot(toTarget.x, toTarget.y);

    // Separação suave entre companheiros para evitar botões empilhados
    let sepX = 0;
    let sepY = 0;
    for (const other of players) {
      if (other.id === player.id) continue;
      const d = dist(player.pos, other.pos);
      const minSep = PLAYER_RADIUS * 2.25;
      if (d > 0.01 && d < minSep) {
        const push = (minSep - d) / minSep;
        sepX += ((player.pos.x - other.pos.x) / d) * push * 5.2;
        sepY += ((player.pos.y - other.pos.y) / d) * push * 5.2;
      }
    }

    const targetVel: Vec2 =
      distance > 0.75
        ? {
            x: (toTarget.x / distance) * Math.min(maxSpd * speedFactor, distance * 4.2) + sepX,
            y: (toTarget.y / distance) * Math.min(maxSpd * speedFactor, distance * 4.2) + sepY,
          }
        : { x: sepX, y: sepY };

    const accel = 7.5 * dt;
    player.vel.x += (targetVel.x - player.vel.x) * Math.min(1, accel);
    player.vel.y += (targetVel.y - player.vel.y) * Math.min(1, accel);

    player.pos.x = clamp(player.pos.x + player.vel.x * dt, 1.5, PITCH_WIDTH - 1.5);
    player.pos.y = clamp(player.pos.y + player.vel.y * dt, 1.5, PITCH_HEIGHT - 1.5);

    if (Math.hypot(player.vel.x, player.vel.y) > 0.8) {
      player.facing = Math.atan2(player.vel.y, player.vel.x);
    }
  }

  // Atualizar bola e decisões do portador
  if (ball.mode === 'CARRIED' && carrier) {
    const offset = PLAYER_RADIUS + BALL_RADIUS * 0.55;
    ball.pos = {
      x: clamp(carrier.pos.x + Math.cos(carrier.facing) * offset, 1, PITCH_WIDTH - 1),
      y: clamp(carrier.pos.y + Math.sin(carrier.facing) * offset, 1, PITCH_HEIGHT - 1),
    };
    ball.vel = { ...carrier.vel };
    ball.trail = [];

    // Checar desarme / dividida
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
          tackleCooldown = 0.65;
          decisionTimer = 0.22;
          lastEvent = { type: 'STEAL', side: tackler.side, timer: 0.7 };
        } else {
          tackleCooldown = 0.45;
        }
      }
    }

    // Decisão periódica de passe/chute
    if (ball.mode === 'CARRIED' && ball.carrierId === carrier.id && decisionTimer <= 0) {
      decisionTimer = 0.24;
      const action = chooseCarrierAction(carrier, { ...intermediateState, players, ball, possession }, rng);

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
    // Bola livre ou em voo
    ball.trail.push({ ...ball.pos });
    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;

    // Atrito do gramado
    const drag = ball.isShot ? 0.55 : 1.15;
    const damp = Math.max(0, 1 - drag * dt);
    ball.vel.x *= damp;
    ball.vel.y *= damp;

    if (Math.hypot(ball.vel.x, ball.vel.y) < 4.5) {
      ball.mode = 'LOOSE';
      ball.isShot = false;
    }

    // Checar gol nas duas metas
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
      ball.pos.y < 0.8 ||
      ball.pos.y > PITCH_HEIGHT - 0.8 ||
      ball.pos.x < 0.5 ||
      ball.pos.x > PITCH_WIDTH - 0.5
    ) {
      // Reinício rápido (lateral / tiro de meta) para manter ritmo de 2 minutos
      const restartSide: TeamSide = ball.lastTouchSide === 'HOME' ? 'AWAY' : 'HOME';
      if (ball.pos.x < 0.5 || ball.pos.x > PITCH_WIDTH - 0.5) {
        // Tiro de meta com o goleiro
        const gkSide: TeamSide = ball.pos.x < 0.5 ? 'HOME' : 'AWAY';
        const gk = players.find((p) => p.side === gkSide && p.role === 'GK')!;
        possession = gkSide;
        ball.mode = 'CARRIED';
        ball.carrierId = gk.id;
        ball.passTargetId = null;
        ball.isShot = false;
        ball.lastTouchSide = gkSide;
        ball.pos = { x: gk.pos.x + (gkSide === 'HOME' ? 2 : -2), y: gk.pos.y };
        ball.vel = { x: 0, y: 0 };
        decisionTimer = 0.25;
      } else {
        // Lateral rápido para o jogador mais próximo do time oposto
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
      // Checar recepção, defesa do goleiro ou interceptação
      for (const p of players) {
        const catchRadius = p.role === 'GK' ? PLAYER_RADIUS + 1.15 : PLAYER_RADIUS + 0.55;
        const d = dist(p.pos, ball.pos);
        if (d > catchRadius) continue;

        // Evita o próprio passador recolar instantaneamente na bola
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
          } else if (rng() < 0.22) {
            // Bloqueio parcial de zagueiro
            ball.vel.x *= -0.35;
            ball.vel.y += (rng() - 0.5) * 10;
            ball.isShot = false;
            ball.mode = 'LOOSE';
            ball.lastTouchSide = p.side;
            lastEvent = { type: 'SAVE', side: p.side, timer: 0.6 };
            break;
          }
          continue;
        }

        // Recepção ou interceptação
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
