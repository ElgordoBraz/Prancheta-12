import { TRACKING_CALIBRATION } from './calibration';
import { FORMATION_PRESETS } from './formations';
import { createOpponentPlayers, getOpponentProfile } from './opponents';
import { matchesRoleGroup } from './tacticalVoiceParser';
import {
  ActiveTeamOrder,
  GOAL_BOTTOM_Y,
  GOAL_TOP_Y,
  PITCH_HEIGHT,
  PITCH_MID_X,
  PITCH_MID_Y,
  PITCH_WIDTH,
  RoleDirective,
  SandboxMatchState,
  SandboxPlayer,
  SandboxPlayerAttributes,
  TeamSide,
  Vec2,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computePlayerOverall(role: string, a: SandboxPlayerAttributes): number {
  if (role === 'GK') {
    return Math.round(a.defending * 0.62 + a.passing * 0.14 + a.tacticalIQ * 0.14 + a.speed * 0.1);
  }
  if (role === 'ZAG') {
    return Math.round(a.defending * 0.48 + a.tacticalIQ * 0.2 + a.speed * 0.16 + a.passing * 0.12 + a.freeKick * 0.04);
  }
  if (role === 'LD' || role === 'LE' || role === 'ALD' || role === 'ALE') {
    return Math.round(a.defending * 0.3 + a.speed * 0.28 + a.passing * 0.22 + a.tacticalIQ * 0.14 + a.freeKick * 0.06);
  }
  if (role === 'VOL') {
    return Math.round(a.defending * 0.34 + a.passing * 0.24 + a.tacticalIQ * 0.2 + a.speed * 0.14 + a.freeKick * 0.08);
  }
  if (role === 'MC' || role === 'MEI') {
    return Math.round(a.passing * 0.36 + a.tacticalIQ * 0.24 + a.shooting * 0.16 + a.speed * 0.12 + a.freeKick * 0.12);
  }
  if (role === 'PE' || role === 'PD' || role === 'ME' || role === 'MD') {
    return Math.round(a.speed * 0.32 + a.shooting * 0.24 + a.passing * 0.24 + a.tacticalIQ * 0.12 + a.freeKick * 0.08);
  }
  // CA / SA
  return Math.round(a.shooting * 0.42 + a.speed * 0.22 + a.passing * 0.14 + a.tacticalIQ * 0.14 + a.freeKick * 0.08);
}

interface PlayerSeed {
  number: number;
  name: string;
  shortName: string;
  role: string;
  startPos: Vec2;
  attributes: SandboxPlayerAttributes;
}

const HOME_PLAYER_INFO: Record<
  number,
  { name: string; shortName: string; attributes: SandboxPlayerAttributes }
> = {
  1: {
    name: 'Gabriel Martins',
    shortName: 'G. Martins',
    attributes: { speed: 62, passing: 68, shooting: 30, defending: 86, aggression: 38, freeKick: 30, tacticalIQ: 75 },
  },
  2: {
    name: 'Thiago Mendes',
    shortName: 'T. Mendes',
    attributes: { speed: 80, passing: 71, shooting: 48, defending: 75, aggression: 66, freeKick: 68, tacticalIQ: 72 },
  },
  3: {
    name: 'Rafael Costa',
    shortName: 'R. Costa',
    attributes: { speed: 69, passing: 66, shooting: 36, defending: 84, aggression: 76, freeKick: 42, tacticalIQ: 70 },
  },
  4: {
    name: 'Diego Souza',
    shortName: 'D. Souza',
    attributes: { speed: 68, passing: 64, shooting: 35, defending: 81, aggression: 82, freeKick: 40, tacticalIQ: 68 },
  },
  6: {
    name: 'Pedro Henrique',
    shortName: 'P. Henrique',
    attributes: { speed: 79, passing: 69, shooting: 45, defending: 73, aggression: 72, freeKick: 74, tacticalIQ: 48 },
  },
  5: {
    name: 'Bruno Guerra',
    shortName: 'B. Guerra',
    attributes: { speed: 71, passing: 76, shooting: 52, defending: 82, aggression: 88, freeKick: 55, tacticalIQ: 66 },
  },
  8: {
    name: 'Matheus Alves',
    shortName: 'M. Alves',
    attributes: { speed: 75, passing: 82, shooting: 60, defending: 70, aggression: 62, freeKick: 80, tacticalIQ: 82 },
  },
  10: {
    name: 'Lucas Prado',
    shortName: 'L. Prado',
    attributes: { speed: 78, passing: 92, shooting: 76, defending: 48, aggression: 46, freeKick: 92, tacticalIQ: 90 },
  },
  7: {
    name: 'Enzo Lima',
    shortName: 'E. Lima',
    attributes: { speed: 86, passing: 78, shooting: 80, defending: 42, aggression: 52, freeKick: 78, tacticalIQ: 90 },
  },
  9: {
    name: 'Caio Rocha',
    shortName: 'C. Rocha',
    attributes: { speed: 80, passing: 66, shooting: 86, defending: 34, aggression: 68, freeKick: 70, tacticalIQ: 60 },
  },
  11: {
    // Cenário calibrado: rápido e perigoso, QI baixo (precisa repetir instruções)
    name: 'Kauã Silva',
    shortName: 'K. Silva',
    attributes: { speed: 89, passing: 72, shooting: 81, defending: 38, aggression: 58, freeKick: 64, tacticalIQ: 32 },
  },
};

const HOME_ORDER = [1, 2, 3, 4, 6, 5, 8, 10, 7, 9, 11];

const HOME_BENCH_SEEDS: PlayerSeed[] = [
  {
    number: 12,
    name: 'Felipe Nogueira',
    shortName: 'F. Nogueira',
    role: 'GK',
    startPos: { x: 4.5, y: PITCH_MID_Y },
    attributes: { speed: 60, passing: 65, shooting: 28, defending: 79, aggression: 34, freeKick: 28, tacticalIQ: 70 },
  },
  {
    number: 14,
    name: 'Igor Teixeira',
    shortName: 'I. Teixeira',
    role: 'ZAG',
    startPos: { x: 22, y: 34 },
    attributes: { speed: 70, passing: 70, shooting: 38, defending: 80, aggression: 48, freeKick: 44, tacticalIQ: 78 },
  },
  {
    number: 15,
    name: 'Juninho Bastos',
    shortName: 'J. Bastos',
    role: 'MEI',
    startPos: { x: 49.5, y: 34 },
    attributes: { speed: 73, passing: 85, shooting: 79, defending: 45, aggression: 45, freeKick: 95, tacticalIQ: 88 },
  },
  {
    number: 17,
    name: 'Vini Moura',
    shortName: 'V. Moura',
    role: 'PE',
    startPos: { x: 53, y: 9 },
    attributes: { speed: 91, passing: 74, shooting: 78, defending: 40, aggression: 50, freeKick: 68, tacticalIQ: 76 },
  },
  {
    number: 19,
    name: 'Arthur Gomes',
    shortName: 'A. Gomes',
    role: 'CA',
    startPos: { x: 66, y: 34.5 },
    attributes: { speed: 77, passing: 68, shooting: 84, defending: 36, aggression: 74, freeKick: 62, tacticalIQ: 74 },
  },
];

// Time AWAY (4-4-2) em escala FIFA 105x68 atacando direita -> esquerda
const AWAY_SEEDS: PlayerSeed[] = [
  {
    number: 1,
    name: 'Marcos Paulo',
    shortName: 'M. Paulo',
    role: 'GK',
    startPos: { x: 100.5, y: PITCH_MID_Y },
    attributes: { speed: 61, passing: 65, shooting: 30, defending: 83, aggression: 40, freeKick: 35, tacticalIQ: 72 },
  },
  {
    number: 2,
    name: 'Heitor Duarte',
    shortName: 'H. Duarte',
    role: 'LD',
    startPos: { x: 80, y: 11.5 },
    attributes: { speed: 74, passing: 68, shooting: 40, defending: 74, aggression: 74, freeKick: 58, tacticalIQ: 68 },
  },
  {
    number: 3,
    name: 'Gustavo Melo',
    shortName: 'G. Melo',
    role: 'ZAG',
    startPos: { x: 85, y: 25.5 },
    attributes: { speed: 66, passing: 64, shooting: 34, defending: 79, aggression: 80, freeKick: 44, tacticalIQ: 66 },
  },
  {
    number: 4,
    name: 'Léo Ramos',
    shortName: 'L. Ramos',
    role: 'ZAG',
    startPos: { x: 85, y: 42.5 },
    attributes: { speed: 67, passing: 64, shooting: 34, defending: 79, aggression: 84, freeKick: 42, tacticalIQ: 67 },
  },
  {
    number: 6,
    name: 'Danilo Ferreira',
    shortName: 'D. Ferreira',
    role: 'LE',
    startPos: { x: 80, y: 56.5 },
    attributes: { speed: 75, passing: 68, shooting: 40, defending: 74, aggression: 70, freeKick: 62, tacticalIQ: 68 },
  },
  {
    number: 7,
    name: 'Samuel Neves',
    shortName: 'S. Neves',
    role: 'MD',
    startPos: { x: 69, y: 14 },
    attributes: { speed: 78, passing: 72, shooting: 64, defending: 56, aggression: 60, freeKick: 72, tacticalIQ: 65 },
  },
  {
    number: 5,
    name: 'Otávio Pires',
    shortName: 'O. Pires',
    role: 'MC',
    startPos: { x: 72, y: 28 },
    attributes: { speed: 71, passing: 74, shooting: 54, defending: 75, aggression: 82, freeKick: 60, tacticalIQ: 68 },
  },
  {
    number: 8,
    name: 'Rodrigo Assis',
    shortName: 'R. Assis',
    role: 'MC',
    startPos: { x: 72, y: 41 },
    attributes: { speed: 72, passing: 74, shooting: 55, defending: 74, aggression: 72, freeKick: 66, tacticalIQ: 68 },
  },
  {
    number: 11,
    name: 'Kevin Barros',
    shortName: 'K. Barros',
    role: 'ME',
    startPos: { x: 69, y: 54 },
    attributes: { speed: 79, passing: 73, shooting: 65, defending: 54, aggression: 55, freeKick: 74, tacticalIQ: 65 },
  },
  {
    number: 9,
    name: 'Yuri Santos',
    shortName: 'Y. Santos',
    role: 'CA',
    startPos: { x: 54.5, y: 22.5 },
    attributes: { speed: 77, passing: 65, shooting: 80, defending: 34, aggression: 66, freeKick: 70, tacticalIQ: 64 },
  },
  {
    number: 10,
    name: 'André Dias',
    shortName: 'A. Dias',
    role: 'SA',
    startPos: { x: 55.5, y: 45.5 },
    attributes: { speed: 76, passing: 76, shooting: 74, defending: 40, aggression: 52, freeKick: 82, tacticalIQ: 72 },
  },
];

function makePlayer(side: TeamSide, seed: PlayerSeed): SandboxPlayer {
  return {
    id: `${side.toLowerCase()}_${seed.number}`,
    name: seed.name,
    shortName: seed.shortName,
    overall: computePlayerOverall(seed.role, seed.attributes),
    side,
    number: seed.number,
    role: seed.role,
    pos: { ...seed.startPos },
    tacticalHomePos: { ...seed.startPos },
    customPositioned: false,
    vel: { x: 0, y: 0 },
    facing: side === 'HOME' ? 0 : Math.PI,
    attributes: { ...seed.attributes },
    yellowCards: 0,
    sentOff: false,
    learnedInstructions: [],
    situationalRules: [],
    activeOrder: null,
    queuedCommand: null,
    feedbackBadge: null,
    lastCommandDeliveredSec: -10,
    memoryCooldown: 0,
    holdForTargetTimer: 0,
    activeRuleHint: null,
  };
}

export function createInitialPlayers(opponentIndex = 0): SandboxPlayer[] {
  const defaultPreset = FORMATION_PRESETS['4-2-3-1'];
  const homePlayers = HOME_ORDER.map((num) =>
    makePlayer('HOME', {
      number: num,
      name: HOME_PLAYER_INFO[num].name,
      shortName: HOME_PLAYER_INFO[num].shortName,
      role: defaultPreset[num].role,
      startPos: defaultPreset[num].pos,
      attributes: HOME_PLAYER_INFO[num].attributes,
    })
  );
  const opponentProfile = getOpponentProfile(opponentIndex);
  return [...homePlayers, ...createOpponentPlayers(opponentProfile)];
}

export function createInitialBench(): SandboxPlayer[] {
  return HOME_BENCH_SEEDS.map((seed) => makePlayer('HOME', seed));
}

export function getKickoffPosition(side: TeamSide, number: number): Vec2 {
  if (side === 'HOME') {
    const slot = FORMATION_PRESETS['4-2-3-1'][number];
    return slot ? { ...slot.pos } : { x: PITCH_MID_X, y: PITCH_MID_Y };
  }
  const seed = AWAY_SEEDS.find((s) => s.number === number);
  return seed ? { ...seed.startPos } : { x: PITCH_MID_X, y: PITCH_MID_Y };
}

export function getKickoffPositionForPlayer(player: SandboxPlayer): Vec2 {
  return { ...player.tacticalHomePos };
}

/**
 * Troca um titular HOME por um jogador do banco preservando posição/função do slot.
 */
export function swapStarterAndBench(
  state: SandboxMatchState,
  starterId: string,
  benchId: string,
  keepOutgoingOnBench: boolean
): SandboxMatchState {
  const starterIdx = state.players.findIndex((p) => p.side === 'HOME' && p.id === starterId);
  const benchIdx = state.bench.findIndex((p) => p.id === benchId);
  if (starterIdx < 0 || benchIdx < 0) return state;

  const outgoing = state.players[starterIdx];
  const incoming = state.bench[benchIdx];

  const promoted: SandboxPlayer = {
    ...incoming,
    side: 'HOME',
    role: outgoing.role,
    overall: computePlayerOverall(outgoing.role, incoming.attributes),
    pos: { ...outgoing.pos },
    tacticalHomePos: { ...outgoing.tacticalHomePos },
    customPositioned: outgoing.customPositioned,
    vel: { x: 0, y: 0 },
    facing: outgoing.facing,
    learnedInstructions: [],
    situationalRules: [],
    activeOrder: null,
    queuedCommand: null,
    feedbackBadge: null,
    holdForTargetTimer: 0,
    activeRuleHint: null,
    sentOff: false,
  };

  const nextPlayers = state.players.map((p, i) => (i === starterIdx ? promoted : p));
  const nextBench = keepOutgoingOnBench
    ? state.bench.map((b, i) =>
        i === benchIdx
          ? {
              ...outgoing,
              activeOrder: null,
              queuedCommand: null,
              feedbackBadge: null,
              vel: { x: 0, y: 0 },
            }
          : b
      )
    : state.bench.filter((_, i) => i !== benchIdx);

  const nextBall =
    state.ball.carrierId === outgoing.id
      ? { ...state.ball, carrierId: promoted.id }
      : state.ball;

  let nextTaker = state.freeKickTakerNumber;
  if (state.freeKickTakerNumber === outgoing.number) {
    // Escolhe o novo melhor batedor entre os titulares em campo
    const best = nextPlayers
      .filter((p) => p.side === 'HOME' && !p.sentOff)
      .sort((a, b) => b.attributes.freeKick - a.attributes.freeKick)[0];
    if (best) nextTaker = best.number;
  }

  return {
    ...state,
    players: nextPlayers,
    bench: nextBench,
    ball: nextBall,
    freeKickTakerNumber: nextTaker,
  };
}

export function computeBaseAnchor(
  player: SandboxPlayer,
  ballPos: Vec2,
  possession: TeamSide,
  activeTeamOrders: ActiveTeamOrder[] = [],
  roleDirectives: RoleDirective[] = []
): Vec2 {
  const isHome = player.side === 'HOME';
  const attackDir = isHome ? 1 : -1;
  const attacking = possession === player.side;
  const currentPhase = attacking ? 'ATTACK' : 'DEFENSE';
  const shiftX =
    (ballPos.x - PITCH_MID_X) *
    (attacking ? TRACKING_CALIBRATION.ballShiftXAttack : TRACKING_CALIBRATION.ballShiftXDefense);
  const shiftY = (ballPos.y - PITCH_MID_Y) * TRACKING_CALIBRATION.ballShiftY;

  if (player.role === 'GK') {
    const gkX = isHome ? 4.2 : PITCH_WIDTH - 4.2;
    const gkY = clamp(
      PITCH_MID_Y + (ballPos.y - PITCH_MID_Y) * 0.28,
      GOAL_TOP_Y - 1,
      GOAL_BOTTOM_Y + 1
    );
    return { x: gkX, y: gkY };
  }

  const matchingDirectives = roleDirectives.filter(
    (d) =>
      (d.phase === 'BOTH' || d.phase === currentPhase) &&
      matchesRoleGroup(player, d.targetGroup)
  );

  const hx = player.tacticalHomePos.x;
  const hy = player.tacticalHomePos.y;
  const ownSideDepth = isHome ? hx : PITCH_WIDTH - hx;

  const isDefaultWing11 =
    isHome &&
    player.number === 11 &&
    !player.customPositioned &&
    player.tacticalHomePos.y <= 12 &&
    attacking &&
    matchingDirectives.length === 0;

  let baseX: number;
  let baseY: number;

  if (isDefaultWing11) {
    baseX = clamp(ballPos.x + 3.5, 46, 75);
    baseY = clamp(9 + (ballPos.y - PITCH_MID_Y) * 0.08, 5.5, 13);
  } else {
    // Linhas de defesa e meio sobem juntas no ataque e comprimem de forma coesa sem a bola
    const attackPush = ownSideDepth >= 58 ? 8.5 : ownSideDepth >= 38 ? 10.5 : 11.5;
    const defRetreat = ownSideDepth >= 58 ? 13.5 : ownSideDepth >= 38 ? 7.5 : 3.5;
    baseX = attacking ? hx + attackDir * attackPush : hx - attackDir * defRetreat;
    baseY = hy;
  }

  let hasLowBlockOrder = false;
  for (const order of activeTeamOrders) {
    const compliance =
      player.attributes.tacticalIQ >= 50 || order.repetitions >= 2 ? 1.0 : 0.7;

    switch (order.id) {
      case 'HIGH_PRESS':
        baseX += attackDir * TRACKING_CALIBRATION.highPressPushM * compliance;
        break;
      case 'LOW_BLOCK':
        hasLowBlockOrder = true;
        baseX -= attackDir * TRACKING_CALIBRATION.lowBlockRetreatM * compliance;
        baseY += (PITCH_MID_Y - baseY) * TRACKING_CALIBRATION.lowBlockNarrowFactor * compliance;
        break;
      case 'ALL_OUT_ATTACK':
        baseX += attackDir * 15 * compliance;
        break;
      case 'PROTECT_BOX':
        hasLowBlockOrder = true;
        baseX -= attackDir * 9 * compliance;
        if (['ZAG', 'LD', 'LE', 'VOL', 'ALD', 'ALE'].includes(player.role)) {
          baseX = isHome ? Math.min(baseX, 38) : Math.max(baseX, PITCH_WIDTH - 38);
        }
        break;
      case 'COMPACT_CENTER':
        baseY += (PITCH_MID_Y - baseY) * TRACKING_CALIBRATION.compactCenterFactor * compliance;
        break;
      case 'WIDE_PLAY': {
        const offsetFromMid = baseY - PITCH_MID_Y;
        if (Math.abs(offsetFromMid) > 9) {
          baseY += Math.sign(offsetFromMid) * TRACKING_CALIBRATION.widePlayPushM * compliance;
        }
        break;
      }
      case 'POSSESSION_SHORT':
        if (attacking && ownSideDepth >= 35) {
          baseX += (ballPos.x - baseX) * 0.14 * compliance;
          baseY += (ballPos.y - baseY) * 0.12 * compliance;
        }
        break;
      case 'FAST_COUNTER':
        if (attacking && ownSideDepth >= 46) {
          baseX += attackDir * 9 * compliance;
        }
        break;
      default:
        break;
    }
  }

  // Aplica diretivas táticas por setor (ex.: laterais como pontas, pontas cortando para dentro)
  for (const dir of matchingDirectives) {
    const compliance =
      player.attributes.tacticalIQ >= 55 || dir.repetitions >= 2 ? 1.0 : 0.65;
    const flankSign = hy < PITCH_MID_Y ? -1 : hy > PITCH_MID_Y ? 1 : isHome ? -1 : 1;

    switch (dir.behavior) {
      case 'OVERLAP_AS_WINGER': {
        const flankY = flankSign < 0 ? 7.5 : PITCH_HEIGHT - 7.5;
        baseX += attackDir * 24 * compliance;
        baseY += (flankY - baseY) * 0.85 * compliance;
        break;
      }
      case 'INVERT_INSIDE': {
        const halfSpaceY = PITCH_MID_Y + flankSign * 9.5;
        baseX += attackDir * 5.5 * compliance;
        baseY += (halfSpaceY - baseY) * 0.88 * compliance;
        break;
      }
      case 'STAY_WIDE': {
        const wideY = flankSign < 0 ? 6.5 : PITCH_HEIGHT - 6.5;
        baseY += (wideY - baseY) * 0.85 * compliance;
        break;
      }
      case 'STAY_BACK': {
        baseX = isHome
          ? Math.min(baseX, hx + 1.5 * (1 - compliance))
          : Math.max(baseX, hx - 1.5 * (1 - compliance));
        break;
      }
      case 'DROP_BETWEEN_CBS': {
        const cbX = isHome ? 21 : PITCH_WIDTH - 21;
        baseX += (cbX - baseX) * 0.88 * compliance;
        baseY += (PITCH_MID_Y - baseY) * 0.82 * compliance;
        break;
      }
      case 'JOIN_BOX_ATTACK': {
        baseX += attackDir * 16 * compliance;
        baseY += (PITCH_MID_Y - baseY) * 0.35 * compliance;
        break;
      }
      case 'DROP_TO_BUILDUP': {
        baseX -= attackDir * 11 * compliance;
        baseY += (ballPos.y - baseY) * 0.25 * compliance;
        break;
      }
      case 'RUN_IN_BEHIND_GROUP': {
        baseX += attackDir * 13 * compliance;
        break;
      }
      case 'PRESS_HIGH_GROUP': {
        baseX += attackDir * 14 * compliance;
        break;
      }
      case 'TRACK_BACK_DEFENSE': {
        baseX -= attackDir * 8.5 * compliance;
        baseY += (hy - baseY) * 0.35 * compliance;
        break;
      }
      case 'COVER_PASSING_LANES':
      case 'NO_LONG_SHOTS':
        break;
    }
  }

  if (isDefaultWing11) {
    return {
      x: clamp(baseX, 4.5, PITCH_WIDTH - 4.5),
      y: clamp(baseY, 4.5, PITCH_HEIGHT - 4.5),
    };
  }

  let finalX = clamp(baseX + shiftX, 6.5, PITCH_WIDTH - 6.5);
  const finalY = clamp(baseY + shiftY, 4.5, PITCH_HEIGHT - 4.5);

  // Evita empilhamento dentro da própria área quando a bola está longe do gol defendido
  const ballDistToOwnGoal = isHome ? ballPos.x : PITCH_WIDTH - ballPos.x;
  const playerDistToOwnGoal = isHome ? finalX : PITCH_WIDTH - finalX;
  const isBackline = ['ZAG', 'LD', 'LE', 'ALD', 'ALE'].includes(player.role);
  const isMidfield = ['VOL', 'MC', 'MEI', 'ME', 'MD'].includes(player.role);

  const minBacklineDist = hasLowBlockOrder
    ? clamp(ballDistToOwnGoal * 0.34, 12.0, 26.0)
    : clamp(ballDistToOwnGoal * 0.44, 14.5, 38.0);
  const minMidfieldDist = hasLowBlockOrder
    ? clamp(minBacklineDist + 6.5, 18.0, 35.0)
    : clamp(minBacklineDist + 9.0, 23.5, 48.0);

  if (isBackline && playerDistToOwnGoal < minBacklineDist) {
    finalX = isHome ? minBacklineDist : PITCH_WIDTH - minBacklineDist;
  } else if (isMidfield && playerDistToOwnGoal < minMidfieldDist) {
    finalX = isHome ? minMidfieldDist : PITCH_WIDTH - minMidfieldDist;
  }

  return {
    x: clamp(finalX, 6.5, PITCH_WIDTH - 6.5),
    y: finalY,
  };
}
