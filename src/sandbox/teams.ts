import { FORMATION_PRESETS } from './formations';
import {
  PITCH_HEIGHT,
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

// Atributos base do time HOME (4-2-3-1 inicial vem de FORMATION_PRESETS['4-2-3-1'])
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

// Time AWAY (4-4-2) atacando direita -> esquerda (x: 100 -> 0)
const AWAY_SEEDS: PlayerSeed[] = [
  {
    number: 1,
    role: 'GK',
    startPos: { x: 95.5, y: 32.5 },
    attributes: { speed: 61, passing: 65, shooting: 30, defending: 83, tacticalIQ: 72 },
  },
  {
    number: 2,
    role: 'LD',
    startPos: { x: 69, y: 11 }, // Marca a faixa esquerda do ataque HOME (abre espaço no half-space)
    attributes: { speed: 74, passing: 68, shooting: 40, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 3,
    role: 'ZAG',
    startPos: { x: 75, y: 24.5 }, // Deixa corredor y ~ 16-22 explorável pelo facão do #11
    attributes: { speed: 66, passing: 64, shooting: 34, defending: 79, tacticalIQ: 66 },
  },
  {
    number: 4,
    role: 'ZAG',
    startPos: { x: 75, y: 40.5 },
    attributes: { speed: 67, passing: 64, shooting: 34, defending: 79, tacticalIQ: 67 },
  },
  {
    number: 6,
    role: 'LE',
    startPos: { x: 69, y: 54 },
    attributes: { speed: 75, passing: 68, shooting: 40, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 7,
    role: 'MD',
    startPos: { x: 58, y: 13 },
    attributes: { speed: 78, passing: 72, shooting: 64, defending: 56, tacticalIQ: 65 },
  },
  {
    number: 5,
    role: 'MC',
    startPos: { x: 59, y: 27 },
    attributes: { speed: 71, passing: 74, shooting: 54, defending: 75, tacticalIQ: 68 },
  },
  {
    number: 8,
    role: 'MC',
    startPos: { x: 59, y: 39 },
    attributes: { speed: 72, passing: 74, shooting: 55, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 11,
    role: 'ME',
    startPos: { x: 58, y: 52 },
    attributes: { speed: 79, passing: 73, shooting: 65, defending: 54, tacticalIQ: 65 },
  },
  {
    number: 9,
    role: 'CA',
    startPos: { x: 43, y: 28 },
    attributes: { speed: 77, passing: 65, shooting: 80, defending: 34, tacticalIQ: 64 },
  },
  {
    number: 10,
    role: 'SA',
    startPos: { x: 45, y: 40 },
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
    return slot ? { ...slot.pos } : { x: 50, y: 32.5 };
  }
  const seed = AWAY_SEEDS.find((s) => s.number === number);
  return seed ? { ...seed.startPos } : { x: 50, y: 32.5 };
}

export function getKickoffPositionForPlayer(player: SandboxPlayer): Vec2 {
  if (player.side === 'HOME') {
    return { ...player.tacticalHomePos };
  }
  return getKickoffPosition('AWAY', player.number);
}

/**
 * Calcula a âncora dinâmica de cada jogador conforme a bola e a posse.
 * HOME respeita diretamente tacticalHomePos (editável estilo PES).
 * Mantém o #11 conservador apenas quando ainda está no preset padrão 4-2-3-1 intacto.
 */
export function computeBaseAnchor(
  player: SandboxPlayer,
  ballPos: Vec2,
  possession: TeamSide
): Vec2 {
  const isHome = player.side === 'HOME';
  const attacking = possession === player.side;
  const shiftX = (ballPos.x - 50) * (attacking ? 0.34 : 0.44);
  const shiftY = (ballPos.y - 32.5) * 0.24;

  // Goleiros acompanham a bola na área pequena
  if (player.role === 'GK') {
    const gkX = isHome ? 4.2 : PITCH_WIDTH - 4.2;
    const gkY = clamp(32.5 + (ballPos.y - 32.5) * 0.28, 26.5, 38.5);
    return { x: gkX, y: gkY };
  }

  let baseX = 50;
  let baseY = 32.5;

  if (isHome) {
    // Preserva o cenário clássico do #11 atrás do lateral apenas no 4-2-3-1 padrão não customizado
    if (
      player.number === 11 &&
      !player.customPositioned &&
      player.tacticalHomePos.y <= 12 &&
      attacking
    ) {
      return {
        x: clamp(ballPos.x + 3, 44, 71),
        y: clamp(8.5 + (ballPos.y - 32.5) * 0.08, 6, 12.5),
      };
    }

    const hx = player.tacticalHomePos.x;
    const hy = player.tacticalHomePos.y;
    const attackPush = hx >= 55 ? 8 : hx >= 38 ? 6 : 5;
    const defRetreat = hx >= 55 ? 14 : hx >= 35 ? 10 : 5;
    baseX = attacking ? hx + attackPush : hx - defRetreat;
    baseY = hy;
  } else {
    // 4-4-2 AWAY (ataca 100 -> 0)
    switch (player.number) {
      case 2: // LD
        baseX = attacking ? 60 : 72;
        baseY = attacking ? 9.5 : 11;
        break;
      case 3: // ZAG D
        baseX = attacking ? 68 : 77;
        baseY = 24.5;
        break;
      case 4: // ZAG E
        baseX = attacking ? 68 : 77;
        baseY = 40.5;
        break;
      case 6: // LE
        baseX = attacking ? 60 : 72;
        baseY = attacking ? 55.5 : 54;
        break;
      case 7: // MD
        baseX = attacking ? 46 : 59;
        baseY = 12.5;
        break;
      case 5: // MC D
        baseX = attacking ? 48 : 61;
        baseY = 27;
        break;
      case 8: // MC E
        baseX = attacking ? 48 : 61;
        baseY = 39;
        break;
      case 11: // ME
        baseX = attacking ? 46 : 59;
        baseY = 52.5;
        break;
      case 9: // CA
        baseX = attacking ? 26 : 44;
        baseY = 27;
        break;
      case 10: // SA
        baseX = attacking ? 30 : 47;
        baseY = 39;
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
