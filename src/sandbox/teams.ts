import { FORMATION_PRESETS } from './formations';
import {
  ActiveTeamOrder,
  GOAL_BOTTOM_Y,
  GOAL_TOP_Y,
  PITCH_HEIGHT,
  PITCH_MID_X,
  PITCH_MID_Y,
  PITCH_WIDTH,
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

export function createInitialPlayers(): SandboxPlayer[] {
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
  return [...homePlayers, ...AWAY_SEEDS.map((s) => makePlayer('AWAY', s))];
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
  if (player.side === 'HOME') {
    return { ...player.tacticalHomePos };
  }
  return getKickoffPosition('AWAY', player.number);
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
  activeTeamOrders: ActiveTeamOrder[] = []
): Vec2 {
  const isHome = player.side === 'HOME';
  const attacking = possession === player.side;
  const shiftX = (ballPos.x - PITCH_MID_X) * (attacking ? 0.34 : 0.44);
  const shiftY = (ballPos.y - PITCH_MID_Y) * 0.24;

  if (player.role === 'GK') {
    const gkX = isHome ? 4.2 : PITCH_WIDTH - 4.2;
    const gkY = clamp(
      PITCH_MID_Y + (ballPos.y - PITCH_MID_Y) * 0.28,
      GOAL_TOP_Y - 1,
      GOAL_BOTTOM_Y + 1
    );
    return { x: gkX, y: gkY };
  }

  let baseX = PITCH_MID_X;
  let baseY = PITCH_MID_Y;

  if (isHome) {
    const isDefaultWing11 =
      player.number === 11 &&
      !player.customPositioned &&
      player.tacticalHomePos.y <= 12 &&
      attacking;

    if (isDefaultWing11) {
      baseX = clamp(ballPos.x + 3.5, 46, 75);
      baseY = clamp(9 + (ballPos.y - PITCH_MID_Y) * 0.08, 5.5, 13);
    } else {
      const hx = player.tacticalHomePos.x;
      const hy = player.tacticalHomePos.y;
      const attackPush = hx >= 58 ? 8.5 : hx >= 40 ? 6.5 : 5;
      const defRetreat = hx >= 58 ? 14.5 : hx >= 38 ? 10 : 5.5;
      baseX = attacking ? hx + attackPush : hx - defRetreat;
      baseY = hy;
    }

    for (const order of activeTeamOrders) {
      const compliance =
        player.attributes.tacticalIQ >= 50 || order.repetitions >= 2 ? 1.0 : 0.7;

      switch (order.id) {
        case 'HIGH_PRESS':
          baseX += 11 * compliance;
          break;
        case 'LOW_BLOCK':
          baseX -= 12 * compliance;
          baseY += (PITCH_MID_Y - baseY) * 0.14 * compliance;
          break;
        case 'ALL_OUT_ATTACK':
          baseX += 15 * compliance;
          break;
        case 'PROTECT_BOX':
          baseX -= 10 * compliance;
          if (['ZAG', 'LD', 'LE', 'VOL'].includes(player.role)) {
            baseX = Math.min(baseX, 36);
          }
          break;
        case 'COMPACT_CENTER':
          baseY += (PITCH_MID_Y - baseY) * 0.28 * compliance;
          break;
        case 'WIDE_PLAY': {
          const offsetFromMid = baseY - PITCH_MID_Y;
          if (Math.abs(offsetFromMid) > 9) {
            baseY += Math.sign(offsetFromMid) * 8.5 * compliance;
          }
          break;
        }
        case 'POSSESSION_SHORT':
          if (attacking && player.tacticalHomePos.x >= 35) {
            baseX += (ballPos.x - baseX) * 0.14 * compliance;
            baseY += (ballPos.y - baseY) * 0.12 * compliance;
          }
          break;
        case 'FAST_COUNTER':
          if (attacking && player.tacticalHomePos.x >= 46) {
            baseX += 9 * compliance;
          }
          break;
        default:
          break;
      }
    }

    if (isDefaultWing11) {
      return {
        x: clamp(baseX, 4.5, PITCH_WIDTH - 4.5),
        y: clamp(baseY, 4.5, PITCH_HEIGHT - 4.5),
      };
    }
  } else {
    switch (player.number) {
      case 2:
        baseX = attacking ? 64 : 76;
        baseY = attacking ? 9.5 : 11.5;
        break;
      case 3:
        baseX = attacking ? 72 : 81;
        baseY = 25.5;
        break;
      case 4:
        baseX = attacking ? 72 : 81;
        baseY = 42.5;
        break;
      case 6:
        baseX = attacking ? 64 : 76;
        baseY = attacking ? 58.5 : 56.5;
        break;
      case 7:
        baseX = attacking ? 49 : 63;
        baseY = 14;
        break;
      case 5:
        baseX = attacking ? 51 : 65;
        baseY = 28;
        break;
      case 8:
        baseX = attacking ? 51 : 65;
        baseY = 41;
        break;
      case 11:
        baseX = attacking ? 49 : 63;
        baseY = 54;
        break;
      case 9:
        baseX = attacking ? 28 : 54.5;
        baseY = 22.5;
        break;
      case 10:
        baseX = attacking ? 32 : 55.5;
        baseY = 45.5;
        break;
      default:
        break;
    }
  }

  return {
    x: clamp(baseX + shiftX, 4.5, PITCH_WIDTH - 4.5),
    y: clamp(baseY + shiftY, 4.5, PITCH_HEIGHT - 4.5),
  };
}
