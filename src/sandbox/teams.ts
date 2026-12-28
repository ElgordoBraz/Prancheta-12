import { FORMATION_PRESETS } from './formations';
import {
  ActiveTeamOrder,
  GOAL_BOTTOM_Y,
  GOAL_TOP_Y,
  PITCH_HEIGHT,
  PITCH_MID_X,
  PITCH_MID_Y,
  PITCH_WIDTH,
  SandboxPlayer,
  SandboxPlayerAttributes,
  TeamSide,
  Vec2,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

interface PlayerSeed {
  number: number;
  role: string;
  startPos: Vec2;
  attributes: SandboxPlayerAttributes;
}

const HOME_ATTRS: Record<number, SandboxPlayerAttributes> = {
  1: { speed: 62, passing: 68, shooting: 30, defending: 86, tacticalIQ: 75 },
  2: { speed: 80, passing: 70, shooting: 48, defending: 75, tacticalIQ: 72 },
  3: { speed: 69, passing: 66, shooting: 36, defending: 82, tacticalIQ: 70 },
  4: { speed: 68, passing: 64, shooting: 35, defending: 81, tacticalIQ: 68 },
  6: { speed: 79, passing: 68, shooting: 45, defending: 73, tacticalIQ: 48 },
  5: { speed: 71, passing: 76, shooting: 52, defending: 80, tacticalIQ: 66 },
  8: { speed: 75, passing: 81, shooting: 60, defending: 70, tacticalIQ: 82 },
  10: { speed: 78, passing: 92, shooting: 76, defending: 48, tacticalIQ: 90 },
  7: { speed: 86, passing: 78, shooting: 80, defending: 42, tacticalIQ: 90 },
  9: { speed: 80, passing: 66, shooting: 86, defending: 34, tacticalIQ: 60 },
  // Cenário calibrado: QI tático baixo, começa aberto atrás do lateral direito rival (#2)
  11: { speed: 88, passing: 72, shooting: 81, defending: 38, tacticalIQ: 32 },
};

const HOME_ORDER = [1, 2, 3, 4, 6, 5, 8, 10, 7, 9, 11];

// Time AWAY (4-4-2) em escala FIFA 105x68 atacando direita -> esquerda
const AWAY_SEEDS: PlayerSeed[] = [
  {
    number: 1,
    role: 'GK',
    startPos: { x: 100.5, y: PITCH_MID_Y },
    attributes: { speed: 61, passing: 65, shooting: 30, defending: 83, tacticalIQ: 72 },
  },
  {
    number: 2,
    role: 'LD',
    startPos: { x: 80, y: 11.5 },
    attributes: { speed: 74, passing: 68, shooting: 40, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 3,
    role: 'ZAG',
    startPos: { x: 85, y: 25.5 }, // Deixa corredor y ~ 16-23 explorável pelo facão do #11
    attributes: { speed: 66, passing: 64, shooting: 34, defending: 79, tacticalIQ: 66 },
  },
  {
    number: 4,
    role: 'ZAG',
    startPos: { x: 85, y: 42.5 },
    attributes: { speed: 67, passing: 64, shooting: 34, defending: 79, tacticalIQ: 67 },
  },
  {
    number: 6,
    role: 'LE',
    startPos: { x: 80, y: 56.5 },
    attributes: { speed: 75, passing: 68, shooting: 40, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 7,
    role: 'MD',
    startPos: { x: 69, y: 14 },
    attributes: { speed: 78, passing: 72, shooting: 64, defending: 56, tacticalIQ: 65 },
  },
  {
    number: 5,
    role: 'MC',
    startPos: { x: 72, y: 28 },
    attributes: { speed: 71, passing: 74, shooting: 54, defending: 75, tacticalIQ: 68 },
  },
  {
    number: 8,
    role: 'MC',
    startPos: { x: 72, y: 41 },
    attributes: { speed: 72, passing: 74, shooting: 55, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 11,
    role: 'ME',
    startPos: { x: 69, y: 54 },
    attributes: { speed: 79, passing: 73, shooting: 65, defending: 54, tacticalIQ: 65 },
  },
  {
    number: 9,
    role: 'CA',
    startPos: { x: 54.5, y: 22.5 },
    attributes: { speed: 77, passing: 65, shooting: 80, defending: 34, tacticalIQ: 64 },
  },
  {
    number: 10,
    role: 'SA',
    startPos: { x: 55.5, y: 45.5 },
    attributes: { speed: 76, passing: 76, shooting: 74, defending: 40, tacticalIQ: 72 },
  },
];

function makePlayer(side: TeamSide, seed: PlayerSeed): SandboxPlayer {
  return {
    id: `${side.toLowerCase()}_${seed.number}`,
    side,
    number: seed.number,
    role: seed.role,
    pos: { ...seed.startPos },
    tacticalHomePos: { ...seed.startPos },
    customPositioned: false,
    vel: { x: 0, y: 0 },
    facing: side === 'HOME' ? 0 : Math.PI,
    attributes: { ...seed.attributes },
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
      role: defaultPreset[num].role,
      startPos: defaultPreset[num].pos,
      attributes: HOME_ATTRS[num],
    })
  );
  return [...homePlayers, ...AWAY_SEEDS.map((s) => makePlayer('AWAY', s))];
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
 * Calcula a âncora dinâmica de cada jogador em escala FIFA 105x68,
 * aplicando tacticalHomePos (PES) e ordens coletivas ativas (com filtro de QI).
 */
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

    // Aplica ordens coletivas do time todo ponderadas pelo QI Tático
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
          if (Math.abs(offsetFromMid) > 10) {
            baseY += Math.sign(offsetFromMid) * 6 * compliance;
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
        y: clamp(baseY, 5, PITCH_HEIGHT - 5),
      };
    }
  } else {
    // 4-4-2 AWAY (105x68, ataca 105 -> 0)
    switch (player.number) {
      case 2: // LD
        baseX = attacking ? 64 : 76;
        baseY = attacking ? 9.5 : 11.5;
        break;
      case 3: // ZAG D
        baseX = attacking ? 72 : 81;
        baseY = 25.5;
        break;
      case 4: // ZAG E
        baseX = attacking ? 72 : 81;
        baseY = 42.5;
        break;
      case 6: // LE
        baseX = attacking ? 64 : 76;
        baseY = attacking ? 58.5 : 56.5;
        break;
      case 7: // MD
        baseX = attacking ? 49 : 63;
        baseY = 14;
        break;
      case 5: // MC D
        baseX = attacking ? 51 : 65;
        baseY = 28;
        break;
      case 8: // MC E
        baseX = attacking ? 51 : 65;
        baseY = 41;
        break;
      case 11: // ME
        baseX = attacking ? 49 : 63;
        baseY = 54;
        break;
      case 9: // CA
        baseX = attacking ? 28 : 54.5;
        baseY = 24.5;
        break;
      case 10: // SA
        baseX = attacking ? 32 : 55.5;
        baseY = 43.5;
        break;
      default:
        break;
      }
  }

  return {
    x: clamp(baseX + shiftX, 4.5, PITCH_WIDTH - 4.5),
    y: clamp(baseY + shiftY, 5, PITCH_HEIGHT - 5),
  };
}
