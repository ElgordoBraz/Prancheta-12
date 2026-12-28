import { parseSituationalInstruction } from './situationalParser';
import {
  ActiveTeamOrder,
  ParsedRulePreview,
  SandboxMatchState,
  SandboxPlayer,
  TeamOrderGroup,
  TeamOrderId,
} from './types';

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9#\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface TeamOrderDefinition {
  id: TeamOrderId;
  label: string;
  shortLabel: string;
  group: TeamOrderGroup;
  description: string;
  voiceExample: string;
}

export const TEAM_ORDER_GROUPS: Array<{ id: TeamOrderGroup; title: string }> = [
  { id: 'HEIGHT', title: 'Altura do Bloco' },
  { id: 'WIDTH', title: 'Amplitude' },
  { id: 'TEMPO', title: 'Ritmo de Jogo' },
];

export const TEAM_ORDER_CATALOG: Record<TeamOrderId, TeamOrderDefinition> = {
  HIGH_PRESS: {
    id: 'HIGH_PRESS',
    label: 'Pressão Alta',
    shortLabel: 'Pressão',
    group: 'HEIGHT',
    description: 'Sobe o bloco (+11m) e coloca 2 marcadores na bola rival.',
    voiceExample: '"Sobe a marcação!"',
  },
  LOW_BLOCK: {
    id: 'LOW_BLOCK',
    label: 'Bloco Baixo',
    shortLabel: 'Bloco baixo',
    group: 'HEIGHT',
    description: 'Recua o time (-12m) e fecha a casinha à frente da área.',
    voiceExample: '"Fecha a casinha!"',
  },
  ALL_OUT_ATTACK: {
    id: 'ALL_OUT_ATTACK',
    label: 'Todo Mundo Ataque',
    shortLabel: 'Ataque total',
    group: 'HEIGHT',
    description: 'Empurra o time (+15m) e amplia faixa de finalização.',
    voiceExample: '"Todo mundo pro ataque!"',
  },
  PROTECT_BOX: {
    id: 'PROTECT_BOX',
    label: 'Proteger Área',
    shortLabel: 'Proteger área',
    group: 'HEIGHT',
    description: 'Segura zaga/volantes atrás e reforça cobertura do goleiro.',
    voiceExample: '"Protege a área!"',
  },
  COMPACT_CENTER: {
    id: 'COMPACT_CENTER',
    label: 'Fechar o Meio',
    shortLabel: 'Meio fechado',
    group: 'WIDTH',
    description: 'Compacta laterais e meias para travar o corredor central.',
    voiceExample: '"Fecha o meio!"',
  },
  WIDE_PLAY: {
    id: 'WIDE_PLAY',
    label: 'Jogar Aberto',
    shortLabel: 'Aberto',
    group: 'WIDTH',
    description: 'Abre pontas e alas junto às linhas laterais.',
    voiceExample: '"Joga aberto pelas pontas!"',
  },
  POSSESSION_SHORT: {
    id: 'POSSESSION_SHORT',
    label: 'Posse Curta',
    shortLabel: 'Posse curta',
    group: 'TEMPO',
    description: 'Prioriza passes curtos seguros e cadencia a partida.',
    voiceExample: '"Toca curto e cadencia!"',
  },
  FAST_COUNTER: {
    id: 'FAST_COUNTER',
    label: 'Contra-Ataque',
    shortLabel: 'Contra-ataque',
    group: 'TEMPO',
    description: 'Acelera decisões e busca passes verticais em profundidade.',
    voiceExample: '"Contra-ataque rápido!"',
  },
};

export const TEAM_ORDER_LIST: TeamOrderDefinition[] = [
  TEAM_ORDER_CATALOG.HIGH_PRESS,
  TEAM_ORDER_CATALOG.LOW_BLOCK,
  TEAM_ORDER_CATALOG.ALL_OUT_ATTACK,
  TEAM_ORDER_CATALOG.PROTECT_BOX,
  TEAM_ORDER_CATALOG.COMPACT_CENTER,
  TEAM_ORDER_CATALOG.WIDE_PLAY,
  TEAM_ORDER_CATALOG.POSSESSION_SHORT,
  TEAM_ORDER_CATALOG.FAST_COUNTER,
];

export type ParsedTeamOrderResult =
  | { type: 'SET'; orderId: TeamOrderId }
  | { type: 'CLEAR_ALL' }
  | null;

export function parseTeamOrderFromText(rawText: string): ParsedTeamOrderResult {
  const norm = normalizeText(rawText);
  if (norm.length < 3) return null;

  const has = (...terms: string[]) => terms.some((t) => norm.includes(t));

  if (
    has(
      'volta ao normal',
      'limpa ordens',
      'limpar ordens',
      'tira ordens',
      'tirar ordens',
      'reseta time',
      'joga normal',
      'cancela ordens'
    )
  ) {
    return { type: 'CLEAR_ALL' };
  }

  if (
    has(
      'pressao alta',
      'sobe a linha',
      'sobe a marcacao',
      'aperta la em cima',
      'marca pressao',
      'pressiona la em cima',
      'subir a linha',
      'marca alto'
    )
  ) {
    return { type: 'SET', orderId: 'HIGH_PRESS' };
  }

  if (
    has(
      'bloco baixo',
      'fecha a casinha',
      'recua todo mundo',
      'recua o time',
      'baixa a linha',
      'joga fechado',
      'time recuado'
    )
  ) {
    return { type: 'SET', orderId: 'LOW_BLOCK' };
  }

  if (
    has(
      'todo mundo pro ataque',
      'todo mundo ataca',
      'abafa',
      'vai pra cima',
      'ataque total',
      'sobe todo mundo',
      'manda todo mundo subir'
    )
  ) {
    return { type: 'SET', orderId: 'ALL_OUT_ATTACK' };
  }

  if (
    has(
      'protege a area',
      'proteger a area',
      'retranca',
      'fecha a area',
      'volta todo mundo pra defender',
      'defende a area',
      'so defender'
    )
  ) {
    return { type: 'SET', orderId: 'PROTECT_BOX' };
  }

  if (
    has(
      'fecha o meio',
      'compacta',
      'compactar',
      'fecha por dentro',
      'trava o meio',
      'afunila'
    )
  ) {
    return { type: 'SET', orderId: 'COMPACT_CENTER' };
  }

  if (
    has(
      'joga aberto',
      'abre o jogo',
      'pelas pontas',
      'usa os lados',
      'alarga o campo',
      'abre o time',
      'estica o campo'
    )
  ) {
    return { type: 'SET', orderId: 'WIDE_PLAY' };
  }

  if (
    has(
      'posse de bola',
      'posse curta',
      'toca curto',
      'cadencia',
      'segura o jogo',
      'gira a bola',
      'valoriza a posse',
      'calma com a bola'
    )
  ) {
    return { type: 'SET', orderId: 'POSSESSION_SHORT' };
  }

  if (
    has(
      'contra ataque',
      'bola longa',
      'transicao rapida',
      'joga direto',
      'ligacao direta',
      'acelera o jogo',
      'velocidade no ataque'
    )
  ) {
    return { type: 'SET', orderId: 'FAST_COUNTER' };
  }

  return null;
}

const WORD_SUBJECTS: Record<string, number> = {
  dois: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
};

function findLeadingPlayerSubject(
  norm: string,
  players: SandboxPlayer[]
): number | null {
  // Evita confundir expressões coletivas com um jogador específico
  if (
    norm.includes('todo mundo') ||
    norm.includes('time todo') ||
    norm.includes('equipe toda')
  ) {
    return null;
  }

  // Ex.: "onze faz o facao", "camisa 9 se o 10...", "#11 infiltra"
  const leadingMatch = norm.match(
    /^(?:ei |eh |oi |fala |vai )?(?:camisa |numero |#|o |a )?(10|11|[2-9]|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|onze)\b/
  );
  if (leadingMatch) {
    const raw = leadingMatch[1];
    const num = /^\d+$/.test(raw) ? Number(raw) : WORD_SUBJECTS[raw];
    if (num >= 2 && num <= 11) return num;
  }

  const rolePrefixes: Array<[string, string[]]> = [
    ['ponta esquerda', ['PE']],
    ['meia esquerda', ['ME', 'PE']],
    ['ponta direita', ['PD']],
    ['meia direita', ['MD', 'PD']],
    ['centroavante', ['CA']],
    ['atacante', ['CA', 'SA']],
    ['armador', ['MEI']],
    ['volante', ['VOL']],
    ['lateral esquerdo', ['LE', 'ALE']],
    ['lateral direito', ['LD', 'ALD']],
    ['zagueiro', ['ZAG']],
  ];
  for (const [phrase, roles] of rolePrefixes) {
    if (norm.startsWith(phrase) || norm.includes(`ei ${phrase}`)) {
      const found = players.find((p) => p.side === 'HOME' && roles.includes(p.role));
      if (found && found.number !== 1) return found.number;
    }
  }

  return null;
}

export type LiveVoiceDispatchResult =
  | { kind: 'TEAM_ORDER'; orderId: TeamOrderId; label: string }
  | { kind: 'CLEAR_TEAM_ORDERS' }
  | { kind: 'PLAYER_RULE'; playerNumber: number; preview: ParsedRulePreview }
  | { kind: 'UNRECOGNIZED'; rawText: string };

/**
 * Roteia uma frase falada no microfone contínuo global para:
 * - Ordem individual (quando começa/dirige-se a um jogador #2..#11)
 * - Ordem coletiva do time todo
 */
export function parseLiveVoiceCommand(
  rawText: string,
  state: SandboxMatchState
): LiveVoiceDispatchResult {
  const norm = normalizeText(rawText);
  if (norm.length < 3) return { kind: 'UNRECOGNIZED', rawText };

  const subjectNum = findLeadingPlayerSubject(norm, state.players);
  if (subjectNum !== null) {
    const preview = parseSituationalInstruction(rawText, subjectNum, state);
    if (preview) {
      return { kind: 'PLAYER_RULE', playerNumber: subjectNum, preview };
    }
  }

  const teamCmd = parseTeamOrderFromText(rawText);
  if (teamCmd) {
    if (teamCmd.type === 'CLEAR_ALL') return { kind: 'CLEAR_TEAM_ORDERS' };
    return {
      kind: 'TEAM_ORDER',
      orderId: teamCmd.orderId,
      label: TEAM_ORDER_CATALOG[teamCmd.orderId].label,
    };
  }

  return { kind: 'UNRECOGNIZED', rawText };
}

export function applyTeamOrder(
  state: SandboxMatchState,
  orderId: TeamOrderId
): SandboxMatchState {
  const def = TEAM_ORDER_CATALOG[orderId];
  const existing = state.activeTeamOrders.find((o) => o.id === orderId);

  let nextOrders: ActiveTeamOrder[];
  let newReps = 1;
  if (existing) {
    newReps = existing.repetitions + 1;
    nextOrders = state.activeTeamOrders.map((o) =>
      o.id === orderId
        ? { ...o, repetitions: newReps, activatedAtSec: state.elapsedSec }
        : o
    );
  } else {
    const filtered = state.activeTeamOrders.filter((o) => o.group !== def.group);
    nextOrders = [
      ...filtered,
      {
        id: def.id,
        label: def.label,
        shortLabel: def.shortLabel,
        group: def.group,
        repetitions: 1,
        activatedAtSec: state.elapsedSec,
      },
    ];
  }

  const players = state.players.map((p) => {
    if (p.side !== 'HOME' || p.number === 1) return p;
    const obeysFully = p.attributes.tacticalIQ >= 50 || newReps >= 2;
    return {
      ...p,
      feedbackBadge: {
        symbol: (obeysFully ? '✓' : '~') as '✓' | '~',
        status: (obeysFully ? 'LEARNED' : 'PARTIAL') as 'LEARNED' | 'PARTIAL',
        comprehension: obeysFully ? 100 : 70,
        timer: 1.4,
      },
    };
  });

  return {
    ...state,
    activeTeamOrders: nextOrders,
    players,
    stats: {
      ...state.stats,
      commandsGiven: state.stats.commandsGiven + 1,
    },
  };
}

export function removeTeamOrder(
  state: SandboxMatchState,
  orderId: TeamOrderId
): SandboxMatchState {
  return {
    ...state,
    activeTeamOrders: state.activeTeamOrders.filter((o) => o.id !== orderId),
  };
}

export function clearAllTeamOrders(state: SandboxMatchState): SandboxMatchState {
  return {
    ...state,
    activeTeamOrders: [],
  };
}
