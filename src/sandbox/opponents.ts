import { buildRoleDirectiveDraft } from './tacticalVoiceParser';
import { TEAM_ORDER_CATALOG } from './teamOrders';
import {
  ActiveTeamOrder,
  DirectivePhase,
  OpponentProfileSummary,
  PITCH_MID_Y,
  RoleDirective,
  RoleDirectiveBehavior,
  RoleTargetGroup,
  SandboxPlayer,
  SandboxPlayerAttributes,
  TeamOrderId,
  Vec2,
} from './types';

interface OpponentPlayerSeed {
  number: number;
  name: string;
  shortName: string;
  role: string;
  startPos: Vec2;
  attributes: SandboxPlayerAttributes;
}

interface OpponentDirectiveSeed {
  targetGroup: RoleTargetGroup;
  behavior: RoleDirectiveBehavior;
  phase: DirectivePhase;
}

export interface OpponentProfile extends OpponentProfileSummary {
  orders: TeamOrderId[];
  directives: OpponentDirectiveSeed[];
  roster: OpponentPlayerSeed[];
}

function calcOverall(role: string, a: SandboxPlayerAttributes): number {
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
  return Math.round(a.shooting * 0.42 + a.speed * 0.22 + a.passing * 0.14 + a.tacticalIQ * 0.14 + a.freeKick * 0.08);
}

export const OPPONENT_PROFILES: OpponentProfile[] = [
  {
    id: 'uniao-442',
    name: 'União Metropolitana',
    shortName: 'UNIÃO',
    formation: '4-4-2',
    styleTitle: 'Equilibrado · Transição Direta',
    scoutingNote: 'Duas linhas de 4 compactas e dupla de ataque móvel.',
    jerseyPrimary: '#E11D48',
    jerseyHighlight: '#FB7185',
    jerseyRing: '#FFE4E6',
    orders: [],
    directives: [],
    roster: [
      { number: 1, name: 'Marcos Paulo', shortName: 'M. Paulo', role: 'GK', startPos: { x: 100.5, y: PITCH_MID_Y }, attributes: { speed: 61, passing: 65, shooting: 30, defending: 83, aggression: 40, freeKick: 35, tacticalIQ: 72 } },
      { number: 2, name: 'Heitor Duarte', shortName: 'H. Duarte', role: 'LD', startPos: { x: 77, y: 11.5 }, attributes: { speed: 74, passing: 68, shooting: 40, defending: 74, aggression: 74, freeKick: 58, tacticalIQ: 68 } },
      { number: 3, name: 'Gustavo Melo', shortName: 'G. Melo', role: 'ZAG', startPos: { x: 81, y: 25.5 }, attributes: { speed: 66, passing: 64, shooting: 34, defending: 79, aggression: 80, freeKick: 44, tacticalIQ: 66 } },
      { number: 4, name: 'Léo Ramos', shortName: 'L. Ramos', role: 'ZAG', startPos: { x: 81, y: 42.5 }, attributes: { speed: 67, passing: 64, shooting: 34, defending: 79, aggression: 84, freeKick: 42, tacticalIQ: 67 } },
      { number: 6, name: 'Danilo Ferreira', shortName: 'D. Ferreira', role: 'LE', startPos: { x: 77, y: 56.5 }, attributes: { speed: 75, passing: 68, shooting: 40, defending: 74, aggression: 70, freeKick: 62, tacticalIQ: 68 } },
      { number: 7, name: 'Samuel Neves', shortName: 'S. Neves', role: 'MD', startPos: { x: 67, y: 14 }, attributes: { speed: 78, passing: 72, shooting: 64, defending: 56, aggression: 60, freeKick: 72, tacticalIQ: 65 } },
      { number: 5, name: 'Otávio Pires', shortName: 'O. Pires', role: 'MC', startPos: { x: 71, y: 29.5 }, attributes: { speed: 71, passing: 74, shooting: 54, defending: 75, aggression: 82, freeKick: 60, tacticalIQ: 68 } },
      { number: 8, name: 'Rodrigo Assis', shortName: 'R. Assis', role: 'MC', startPos: { x: 71, y: 41.5 }, attributes: { speed: 72, passing: 74, shooting: 55, defending: 74, aggression: 72, freeKick: 66, tacticalIQ: 68 } },
      { number: 11, name: 'Kevin Barros', shortName: 'K. Barros', role: 'ME', startPos: { x: 67, y: 54 }, attributes: { speed: 79, passing: 73, shooting: 65, defending: 54, aggression: 55, freeKick: 74, tacticalIQ: 65 } },
      { number: 9, name: 'Yuri Santos', shortName: 'Y. Santos', role: 'CA', startPos: { x: 54.5, y: 22.5 }, attributes: { speed: 77, passing: 65, shooting: 80, defending: 34, aggression: 66, freeKick: 70, tacticalIQ: 64 } },
      { number: 10, name: 'André Dias', shortName: 'A. Dias', role: 'SA', startPos: { x: 55.5, y: 45.5 }, attributes: { speed: 76, passing: 76, shooting: 74, defending: 40, aggression: 52, freeKick: 82, tacticalIQ: 72 } },
    ],
  },
  {
    id: 'alas-352',
    name: 'Atlético das Alas',
    shortName: 'ALAS FC',
    formation: '3-5-2',
    styleTitle: 'Jogo pelos Lados · Alas e Cruzamentos',
    scoutingNote: 'Três zagueiros fixos liberam alas abertos para atacar o fundo.',
    jerseyPrimary: '#EA580C',
    jerseyHighlight: '#FB923C',
    jerseyRing: '#FFEDD5',
    orders: ['WIDE_PLAY', 'FAST_COUNTER'],
    directives: [{ targetGroup: 'FULLBACKS', behavior: 'OVERLAP_AS_WINGER', phase: 'ATTACK' }],
    roster: [
      { number: 1, name: 'Renan Lopes', shortName: 'R. Lopes', role: 'GK', startPos: { x: 100.5, y: PITCH_MID_Y }, attributes: { speed: 62, passing: 66, shooting: 30, defending: 82, aggression: 38, freeKick: 32, tacticalIQ: 71 } },
      { number: 3, name: 'César Augusto', shortName: 'C. Augusto', role: 'ZAG', startPos: { x: 81.5, y: 20 }, attributes: { speed: 68, passing: 66, shooting: 34, defending: 80, aggression: 76, freeKick: 44, tacticalIQ: 70 } },
      { number: 4, name: 'Vitor Hugo', shortName: 'V. Hugo', role: 'ZAG', startPos: { x: 82.5, y: PITCH_MID_Y }, attributes: { speed: 64, passing: 64, shooting: 32, defending: 83, aggression: 84, freeKick: 40, tacticalIQ: 72 } },
      { number: 5, name: 'Murilo Dias', shortName: 'M. Dias', role: 'ZAG', startPos: { x: 81.5, y: 48 }, attributes: { speed: 69, passing: 67, shooting: 34, defending: 79, aggression: 74, freeKick: 46, tacticalIQ: 69 } },
      { number: 2, name: 'Wesley Rocha', shortName: 'W. Rocha', role: 'ALD', startPos: { x: 71, y: 9 }, attributes: { speed: 86, passing: 77, shooting: 54, defending: 68, aggression: 60, freeKick: 70, tacticalIQ: 74 } },
      { number: 6, name: 'Alex Sandro', shortName: 'A. Sandro', role: 'ALE', startPos: { x: 71, y: 59 }, attributes: { speed: 85, passing: 76, shooting: 52, defending: 69, aggression: 62, freeKick: 72, tacticalIQ: 74 } },
      { number: 8, name: 'Douglas Prado', shortName: 'D. Prado', role: 'MC', startPos: { x: 71.5, y: 23 }, attributes: { speed: 72, passing: 78, shooting: 58, defending: 70, aggression: 72, freeKick: 68, tacticalIQ: 74 } },
      { number: 10, name: 'Raul Castro', shortName: 'R. Castro', role: 'MEI', startPos: { x: 71.5, y: PITCH_MID_Y }, attributes: { speed: 74, passing: 84, shooting: 70, defending: 50, aggression: 48, freeKick: 84, tacticalIQ: 80 } },
      { number: 7, name: 'Fábio Tavares', shortName: 'F. Tavares', role: 'MC', startPos: { x: 71.5, y: 45 }, attributes: { speed: 73, passing: 76, shooting: 56, defending: 72, aggression: 76, freeKick: 62, tacticalIQ: 72 } },
      { number: 9, name: 'Pedro Ivo', shortName: 'P. Ivo', role: 'CA', startPos: { x: 55.5, y: 22.5 }, attributes: { speed: 79, passing: 66, shooting: 83, defending: 34, aggression: 70, freeKick: 66, tacticalIQ: 68 } },
      { number: 11, name: 'Breno Leal', shortName: 'B. Leal', role: 'SA', startPos: { x: 55.5, y: 46 }, attributes: { speed: 83, passing: 72, shooting: 78, defending: 38, aggression: 58, freeKick: 74, tacticalIQ: 71 } },
    ],
  },
  {
    id: 'central-4411',
    name: 'Central Paulista',
    shortName: 'CENTRAL',
    formation: '4-4-1-1',
    styleTitle: 'Compacto pelo Meio · Tabelas Curtas',
    scoutingNote: 'Meio congestionado com pontas fechando por dentro para tabelar.',
    jerseyPrimary: '#7C3AED',
    jerseyHighlight: '#A78BFA',
    jerseyRing: '#EDE9FE',
    orders: ['COMPACT_CENTER', 'POSSESSION_SHORT'],
    directives: [{ targetGroup: 'WINGERS', behavior: 'INVERT_INSIDE', phase: 'ATTACK' }],
    roster: [
      { number: 1, name: 'Cássio Nery', shortName: 'C. Nery', role: 'GK', startPos: { x: 100.5, y: PITCH_MID_Y }, attributes: { speed: 60, passing: 70, shooting: 28, defending: 84, aggression: 36, freeKick: 30, tacticalIQ: 76 } },
      { number: 2, name: 'Nícolas Maia', shortName: 'N. Maia', role: 'LD', startPos: { x: 79, y: 14 }, attributes: { speed: 74, passing: 72, shooting: 40, defending: 76, aggression: 66, freeKick: 60, tacticalIQ: 75 } },
      { number: 3, name: 'Sérgio Leal', shortName: 'S. Leal', role: 'ZAG', startPos: { x: 81.5, y: 27 }, attributes: { speed: 67, passing: 70, shooting: 32, defending: 81, aggression: 72, freeKick: 44, tacticalIQ: 77 } },
      { number: 4, name: 'Gilberto Cruz', shortName: 'G. Cruz', role: 'ZAG', startPos: { x: 81.5, y: 41 }, attributes: { speed: 66, passing: 71, shooting: 34, defending: 80, aggression: 74, freeKick: 42, tacticalIQ: 76 } },
      { number: 6, name: 'Tiago Brito', shortName: 'T. Brito', role: 'LE', startPos: { x: 79, y: 54 }, attributes: { speed: 74, passing: 73, shooting: 42, defending: 76, aggression: 64, freeKick: 64, tacticalIQ: 75 } },
      { number: 7, name: 'Emanuel Vaz', shortName: 'E. Vaz', role: 'MD', startPos: { x: 69, y: 16 }, attributes: { speed: 77, passing: 82, shooting: 68, defending: 56, aggression: 52, freeKick: 76, tacticalIQ: 80 } },
      { number: 5, name: 'Ruan Oliveira', shortName: 'R. Oliveira', role: 'VOL', startPos: { x: 72, y: 28.5 }, attributes: { speed: 71, passing: 81, shooting: 52, defending: 78, aggression: 74, freeKick: 64, tacticalIQ: 81 } },
      { number: 8, name: 'Bernardo Reis', shortName: 'B. Reis', role: 'MC', startPos: { x: 72, y: 40.5 }, attributes: { speed: 73, passing: 84, shooting: 62, defending: 70, aggression: 60, freeKick: 74, tacticalIQ: 82 } },
      { number: 11, name: 'Lucca Morais', shortName: 'L. Morais', role: 'ME', startPos: { x: 69, y: 52 }, attributes: { speed: 78, passing: 82, shooting: 69, defending: 54, aggression: 48, freeKick: 78, tacticalIQ: 79 } },
      { number: 10, name: 'Ganso Vieira', shortName: 'G. Vieira', role: 'MEI', startPos: { x: 62.5, y: 38.5 }, attributes: { speed: 70, passing: 88, shooting: 74, defending: 44, aggression: 42, freeKick: 88, tacticalIQ: 86 } },
      { number: 9, name: 'Davi Lucca', shortName: 'D. Lucca', role: 'CA', startPos: { x: 55.5, y: PITCH_MID_Y }, attributes: { speed: 79, passing: 72, shooting: 82, defending: 34, aggression: 62, freeKick: 68, tacticalIQ: 75 } },
    ],
  },
  {
    id: 'furia-433',
    name: 'Fúria do Norte',
    shortName: 'FÚRIA',
    formation: '4-3-3',
    styleTitle: 'Pressão Alta · Pontas Velozes',
    scoutingNote: 'Abafa a saída de bola e aciona pontas velozes nas costas da zaga.',
    jerseyPrimary: '#2563EB',
    jerseyHighlight: '#60A5FA',
    jerseyRing: '#DBEAFE',
    orders: ['HIGH_PRESS', 'FAST_COUNTER'],
    directives: [
      { targetGroup: 'STRIKERS', behavior: 'PRESS_HIGH_GROUP', phase: 'DEFENSE' },
      { targetGroup: 'WINGERS', behavior: 'RUN_IN_BEHIND_GROUP', phase: 'ATTACK' },
    ],
    roster: [
      { number: 1, name: 'Alisson Moura', shortName: 'A. Moura', role: 'GK', startPos: { x: 100.5, y: PITCH_MID_Y }, attributes: { speed: 64, passing: 72, shooting: 28, defending: 84, aggression: 42, freeKick: 32, tacticalIQ: 74 } },
      { number: 2, name: 'Rafa Lima', shortName: 'R. Lima', role: 'LD', startPos: { x: 77, y: 11 }, attributes: { speed: 82, passing: 70, shooting: 44, defending: 74, aggression: 78, freeKick: 60, tacticalIQ: 70 } },
      { number: 3, name: 'Joel Braga', shortName: 'J. Braga', role: 'ZAG', startPos: { x: 80, y: 26 }, attributes: { speed: 72, passing: 66, shooting: 34, defending: 80, aggression: 84, freeKick: 40, tacticalIQ: 68 } },
      { number: 4, name: 'Paulo César', shortName: 'P. César', role: 'ZAG', startPos: { x: 80, y: 42 }, attributes: { speed: 71, passing: 68, shooting: 34, defending: 80, aggression: 82, freeKick: 42, tacticalIQ: 69 } },
      { number: 6, name: 'Caíque Alves', shortName: 'C. Alves', role: 'LE', startPos: { x: 77, y: 57 }, attributes: { speed: 83, passing: 70, shooting: 44, defending: 74, aggression: 76, freeKick: 64, tacticalIQ: 70 } },
      { number: 5, name: 'Wendel Matos', shortName: 'W. Matos', role: 'VOL', startPos: { x: 71.5, y: 22.5 }, attributes: { speed: 76, passing: 74, shooting: 58, defending: 78, aggression: 86, freeKick: 60, tacticalIQ: 72 } },
      { number: 8, name: 'Hugo Martins', shortName: 'H. Martins', role: 'MC', startPos: { x: 71.5, y: 45.5 }, attributes: { speed: 77, passing: 78, shooting: 64, defending: 72, aggression: 76, freeKick: 72, tacticalIQ: 74 } },
      { number: 10, name: 'Rico Sena', shortName: 'R. Sena', role: 'MEI', startPos: { x: 71.5, y: PITCH_MID_Y }, attributes: { speed: 79, passing: 84, shooting: 76, defending: 48, aggression: 58, freeKick: 85, tacticalIQ: 78 } },
      { number: 7, name: 'Talles Gomes', shortName: 'T. Gomes', role: 'PD', startPos: { x: 59, y: 14 }, attributes: { speed: 88, passing: 72, shooting: 79, defending: 38, aggression: 66, freeKick: 68, tacticalIQ: 69 } },
      { number: 9, name: 'Yago Ferraz', shortName: 'Y. Ferraz', role: 'CA', startPos: { x: 58, y: PITCH_MID_Y }, attributes: { speed: 84, passing: 68, shooting: 84, defending: 36, aggression: 78, freeKick: 66, tacticalIQ: 68 } },
      { number: 11, name: 'Mikael Luz', shortName: 'M. Luz', role: 'PE', startPos: { x: 59, y: 54 }, attributes: { speed: 89, passing: 73, shooting: 78, defending: 38, aggression: 62, freeKick: 72, tacticalIQ: 68 } },
    ],
  },
  {
    id: 'serra-532',
    name: 'Fortaleza da Serra',
    shortName: 'SERRA',
    formation: '5-3-2',
    styleTitle: 'Bloco Baixo · Retranca e Contra-Ataque',
    scoutingNote: 'Cinco defensores fechando a área e lançamentos longos nos atacantes.',
    jerseyPrimary: '#B45309',
    jerseyHighlight: '#F59E0B',
    jerseyRing: '#FEF3C7',
    orders: ['LOW_BLOCK', 'FAST_COUNTER'],
    directives: [{ targetGroup: 'FULLBACKS', behavior: 'TRACK_BACK_DEFENSE', phase: 'DEFENSE' }],
    roster: [
      { number: 1, name: 'Weverton Sá', shortName: 'W. Sá', role: 'GK', startPos: { x: 100.5, y: PITCH_MID_Y }, attributes: { speed: 60, passing: 66, shooting: 28, defending: 86, aggression: 44, freeKick: 32, tacticalIQ: 78 } },
      { number: 2, name: 'Fágner Pinto', shortName: 'F. Pinto', role: 'LD', startPos: { x: 75, y: 11 }, attributes: { speed: 75, passing: 68, shooting: 40, defending: 79, aggression: 84, freeKick: 62, tacticalIQ: 75 } },
      { number: 3, name: 'Nataniel Cruz', shortName: 'N. Cruz', role: 'ZAG', startPos: { x: 77.5, y: 22.5 }, attributes: { speed: 65, passing: 62, shooting: 30, defending: 84, aggression: 82, freeKick: 38, tacticalIQ: 76 } },
      { number: 4, name: 'Wallace Mota', shortName: 'W. Mota', role: 'ZAG', startPos: { x: 78.5, y: PITCH_MID_Y }, attributes: { speed: 63, passing: 62, shooting: 32, defending: 86, aggression: 86, freeKick: 36, tacticalIQ: 78 } },
      { number: 5, name: 'Kanu Ribeiro', shortName: 'K. Ribeiro', role: 'ZAG', startPos: { x: 77.5, y: 45.5 }, attributes: { speed: 66, passing: 64, shooting: 32, defending: 83, aggression: 80, freeKick: 40, tacticalIQ: 75 } },
      { number: 6, name: 'Ayrton Vaz', shortName: 'A. Vaz', role: 'LE', startPos: { x: 75, y: 57 }, attributes: { speed: 77, passing: 68, shooting: 42, defending: 78, aggression: 76, freeKick: 64, tacticalIQ: 74 } },
      { number: 7, name: 'Júnior Souza', shortName: 'J. Souza', role: 'VOL', startPos: { x: 66.5, y: 21 }, attributes: { speed: 70, passing: 72, shooting: 52, defending: 81, aggression: 82, freeKick: 58, tacticalIQ: 76 } },
      { number: 8, name: 'Elvis Franco', shortName: 'E. Franco', role: 'MC', startPos: { x: 71.0, y: PITCH_MID_Y }, attributes: { speed: 71, passing: 78, shooting: 60, defending: 74, aggression: 66, freeKick: 84, tacticalIQ: 79 } },
      { number: 10, name: 'Moises Alves', shortName: 'M. Alves', role: 'VOL', startPos: { x: 66.5, y: 47 }, attributes: { speed: 70, passing: 74, shooting: 54, defending: 79, aggression: 78, freeKick: 62, tacticalIQ: 75 } },
      { number: 9, name: 'Rony Mendes', shortName: 'R. Mendes', role: 'CA', startPos: { x: 55.5, y: 22.5 }, attributes: { speed: 86, passing: 64, shooting: 81, defending: 44, aggression: 76, freeKick: 62, tacticalIQ: 68 } },
      { number: 11, name: 'Dudu Freitas', shortName: 'D. Freitas', role: 'SA', startPos: { x: 55.5, y: 46 }, attributes: { speed: 85, passing: 74, shooting: 76, defending: 42, aggression: 64, freeKick: 76, tacticalIQ: 72 } },
    ],
  },
];

export function getOpponentProfile(index: number): OpponentProfile {
  const len = OPPONENT_PROFILES.length;
  const safeIdx = ((Math.floor(index) % len) + len) % len;
  return OPPONENT_PROFILES[safeIdx];
}

export function getOpponentSummary(profile: OpponentProfile): OpponentProfileSummary {
  return {
    id: profile.id,
    name: profile.name,
    shortName: profile.shortName,
    formation: profile.formation,
    styleTitle: profile.styleTitle,
    scoutingNote: profile.scoutingNote,
    jerseyPrimary: profile.jerseyPrimary,
    jerseyHighlight: profile.jerseyHighlight,
    jerseyRing: profile.jerseyRing,
  };
}

export function buildOpponentActiveOrders(profile: OpponentProfile): ActiveTeamOrder[] {
  return profile.orders.map((orderId) => {
    const def = TEAM_ORDER_CATALOG[orderId];
    return {
      id: def.id,
      label: def.label,
      shortLabel: def.shortLabel,
      group: def.group,
      repetitions: 2,
      activatedAtSec: 0,
    };
  });
}

export function buildOpponentRoleDirectives(profile: OpponentProfile): RoleDirective[] {
  return profile.directives.map((d) => ({
    ...buildRoleDirectiveDraft(d.targetGroup, d.behavior, d.phase, profile.styleTitle),
    repetitions: 2,
    activatedAtSec: 0,
  }));
}

export function createOpponentPlayers(profile: OpponentProfile): SandboxPlayer[] {
  return profile.roster.map((seed) => ({
    id: `away_${seed.number}`,
    name: seed.name,
    shortName: seed.shortName,
    overall: calcOverall(seed.role, seed.attributes),
    side: 'AWAY',
    number: seed.number,
    role: seed.role,
    pos: { ...seed.startPos },
    tacticalHomePos: { ...seed.startPos },
    customPositioned: false,
    vel: { x: 0, y: 0 },
    facing: Math.PI,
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
  }));
}
