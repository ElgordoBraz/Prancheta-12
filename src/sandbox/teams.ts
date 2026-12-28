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

// Time HOME (4-2-3-1) atacando esquerda -> direita (x: 0 -> 100)
const HOME_SEEDS: PlayerSeed[] = [
  {
    number: 1,
    role: 'GK',
    startPos: { x: 4.5, y: 32.5 },
    attributes: { speed: 62, passing: 68, shooting: 30, defending: 86, tacticalIQ: 75 },
  },
  {
    number: 2,
    role: 'RB',
    startPos: { x: 28, y: 54 },
    attributes: { speed: 80, passing: 70, shooting: 48, defending: 75, tacticalIQ: 72 },
  },
  {
    number: 3,
    role: 'RCB',
    startPos: { x: 23, y: 40 },
    attributes: { speed: 69, passing: 66, shooting: 36, defending: 82, tacticalIQ: 70 },
  },
  {
    number: 4,
    role: 'LCB',
    startPos: { x: 23, y: 25 },
    attributes: { speed: 68, passing: 64, shooting: 35, defending: 81, tacticalIQ: 68 },
  },
  {
    number: 6,
    role: 'LB',
    startPos: { x: 28, y: 11 },
    attributes: { speed: 79, passing: 68, shooting: 45, defending: 73, tacticalIQ: 48 },
  },
  {
    number: 5,
    role: 'CDM',
    startPos: { x: 37, y: 39 },
    attributes: { speed: 71, passing: 76, shooting: 52, defending: 80, tacticalIQ: 66 },
  },
  {
    number: 8,
    role: 'CM',
    startPos: { x: 40, y: 24 },
    attributes: { speed: 75, passing: 81, shooting: 60, defending: 70, tacticalIQ: 82 },
  },
  {
    number: 10,
    role: 'CAM',
    startPos: { x: 48, y: 32.5 },
    attributes: { speed: 78, passing: 92, shooting: 76, defending: 48, tacticalIQ: 90 },
  },
  {
    number: 7,
    role: 'RW',
    startPos: { x: 52.5, y: 56 },
    attributes: { speed: 86, passing: 78, shooting: 80, defending: 42, tacticalIQ: 90 },
  },
  {
    number: 9,
    role: 'ST',
    startPos: { x: 64, y: 33 },
    attributes: { speed: 80, passing: 66, shooting: 86, defending: 34, tacticalIQ: 60 },
  },
  {
    // Cenário calibrado: QI tático baixo, começa aberto e atrás do lateral direito rival (#2)
    number: 11,
    role: 'LW',
    startPos: { x: 51, y: 8.5 },
    attributes: { speed: 88, passing: 72, shooting: 81, defending: 38, tacticalIQ: 32 },
  },
];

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
    role: 'RB',
    startPos: { x: 69, y: 11 }, // Marca o lado esquerdo do ataque HOME (abre espaço no half-space)
    attributes: { speed: 74, passing: 68, shooting: 40, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 3,
    role: 'RCB',
    startPos: { x: 75, y: 24.5 }, // Deixa corredor y ~ 16-22 explorável pelo facão do #11
    attributes: { speed: 66, passing: 64, shooting: 34, defending: 79, tacticalIQ: 66 },
  },
  {
    number: 4,
    role: 'LCB',
    startPos: { x: 75, y: 40.5 },
    attributes: { speed: 67, passing: 64, shooting: 34, defending: 79, tacticalIQ: 67 },
  },
  {
    number: 6,
    role: 'LB',
    startPos: { x: 69, y: 54 },
    attributes: { speed: 75, passing: 68, shooting: 40, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 7,
    role: 'RM',
    startPos: { x: 58, y: 13 },
    attributes: { speed: 78, passing: 72, shooting: 64, defending: 56, tacticalIQ: 65 },
  },
  {
    number: 5,
    role: 'RCM',
    startPos: { x: 59, y: 27 },
    attributes: { speed: 71, passing: 74, shooting: 54, defending: 75, tacticalIQ: 68 },
  },
  {
    number: 8,
    role: 'LCM',
    startPos: { x: 59, y: 39 },
    attributes: { speed: 72, passing: 74, shooting: 55, defending: 74, tacticalIQ: 68 },
  },
  {
    number: 11,
    role: 'LM',
    startPos: { x: 58, y: 52 },
    attributes: { speed: 79, passing: 73, shooting: 65, defending: 54, tacticalIQ: 65 },
  },
  {
    number: 9,
    role: 'ST',
    startPos: { x: 43, y: 28 },
    attributes: { speed: 77, passing: 65, shooting: 80, defending: 34, tacticalIQ: 64 },
  },
  {
    number: 10,
    role: 'CF',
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
    vel: { x: 0, y: 0 },
    facing: side === 'HOME' ? 0 : Math.PI,
    attributes: { ...seed.attributes },
    learnedInstructions: [],
    activeOrder: null,
    queuedCommand: null,
    feedbackBadge: null,
    lastCommandDeliveredSec: -10,
    memoryCooldown: 0,
  };
}

export function createInitialPlayers(): SandboxPlayer[] {
  return [
    ...HOME_SEEDS.map((s) => makePlayer('HOME', s)),
    ...AWAY_SEEDS.map((s) => makePlayer('AWAY', s)),
  ];
}

export function getKickoffPosition(side: TeamSide, number: number): Vec2 {
  const list = side === 'HOME' ? HOME_SEEDS : AWAY_SEEDS;
  const seed = list.find((s) => s.number === number);
  return seed ? { ...seed.startPos } : { x: 50, y: 32.5 };
}

/**
 * Calcula a âncora dinâmica de cada jogador conforme a bola e a fase de posse.
 * Mantém o #11 do HOME aberto e atrás do lateral direito rival quando sem instrução aprendida.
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
    // 4-2-3-1 HOME (ataca 0 -> 100)
    switch (player.number) {
      case 2: // RB
        baseX = attacking ? 39 : 25;
        baseY = attacking ? 55 : 52;
        break;
      case 3: // RCB
        baseX = attacking ? 31 : 21;
        baseY = 40;
        break;
      case 4: // LCB
        baseX = attacking ? 31 : 21;
        baseY = 25;
        break;
      case 6: // LB
        baseX = attacking ? 39 : 25;
        baseY = attacking ? 10 : 13;
        break;
      case 5: // CDM
        baseX = attacking ? 45 : 35;
        baseY = 39;
        break;
      case 8: // CM
        baseX = attacking ? 49 : 36;
        baseY = 24;
        break;
      case 10: // CAM
        baseX = attacking ? 60 : 45;
        baseY = 32.5;
        break;
      case 7: // RW
        baseX = attacking ? 68 : 49;
        baseY = attacking ? 54 : 50;
        break;
      case 9: // ST
        baseX = attacking ? 75 : 54;
        baseY = 32.5;
        break;
      case 11: // LW — comportamento padrão conservador: aberto e atrás do lateral rival
        if (attacking) {
          return {
            x: clamp(ballPos.x + 3, 44, 71),
            y: clamp(8.5 + (ballPos.y - 32.5) * 0.08, 6, 12.5),
          };
        }
        baseX = 48;
        baseY = 12;
        break;
      default:
        break;
    }
  } else {
    // 4-4-2 AWAY (ataca 100 -> 0)
    switch (player.number) {
      case 2: // RB — segura a faixa direita da defesa (y ~ 11)
        baseX = attacking ? 60 : 72;
        baseY = attacking ? 9.5 : 11;
        break;
      case 3: // RCB — posicionamento deixa corredor y ~ 16-22 explorável
        baseX = attacking ? 68 : 77;
        baseY = 24.5;
        break;
      case 4: // LCB
        baseX = attacking ? 68 : 77;
        baseY = 40.5;
        break;
      case 6: // LB
        baseX = attacking ? 60 : 72;
        baseY = attacking ? 55.5 : 54;
        break;
      case 7: // RM
        baseX = attacking ? 46 : 59;
        baseY = 12.5;
        break;
      case 5: // RCM
        baseX = attacking ? 48 : 61;
        baseY = 27;
        break;
      case 8: // LCM
        baseX = attacking ? 48 : 61;
        baseY = 39;
        break;
      case 11: // LM
        baseX = attacking ? 46 : 59;
        baseY = 52.5;
        break;
      case 9: // ST
        baseX = attacking ? 26 : 44;
        baseY = 27;
        break;
      case 10: // CF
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
