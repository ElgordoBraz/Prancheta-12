import { parseSituationalInstruction } from './situationalParser';
import { extractRoleDirectivesFromText } from './tacticalVoiceParser';
import {
  ActiveTeamOrder,
  ParsedRulePreview,
  RoleDirectiveDraft,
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
    label: 'Jogar por Dentro',
    shortLabel: 'Por dentro',
    group: 'WIDTH',
    description: 'Compacta o time e prioriza tabelas pelo corredor central.',
    voiceExample: '"Joga por dentro!"',
  },
  WIDE_PLAY: {
    id: 'WIDE_PLAY',
    label: 'Jogar por Fora',
    shortLabel: 'Por fora',
    group: 'WIDTH',
    description: 'Abre pontas/alas, busca viradas e cruza da linha de fundo.',
    voiceExample: '"Joga por fora!"',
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

export type ParsedMultiTeamOrderResult =
  | { type: 'SET'; orderIds: TeamOrderId[] }
  | { type: 'CLEAR_ALL' }
  | null;

export function parseMultiTeamOrdersFromText(rawText: string): ParsedMultiTeamOrderResult {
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

  const found: TeamOrderId[] = [];
  const pushOrder = (id: TeamOrderId) => {
    const group = TEAM_ORDER_CATALOG[id].group;
    // Remove ordem anterior do mesmo grupo se houver conflito na mesma frase
    const existingIdx = found.findIndex((f) => TEAM_ORDER_CATALOG[f].group === group);
    if (existingIdx >= 0) found.splice(existingIdx, 1);
    found.push(id);
  };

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
    pushOrder('HIGH_PRESS');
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
    pushOrder('LOW_BLOCK');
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
    pushOrder('ALL_OUT_ATTACK');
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
    pushOrder('PROTECT_BOX');
  }

  if (
    has(
      'fecha o meio',
      'compacta',
      'compactar',
      'fecha por dentro',
      'trava o meio',
      'afunila',
      'joga por dentro',
      'jogar por dentro',
      'por dentro',
      'pelo meio'
    )
  ) {
    pushOrder('COMPACT_CENTER');
  }

  if (
    has(
      'joga aberto',
      'jogar aberto',
      'joga por fora',
      'jogar por fora',
      'por fora',
      'abre o jogo',
      'pelas pontas',
      'pelas laterais',
      'pelos lados',
      'usa os lados',
      'alarga o campo',
      'abre o time',
      'estica o campo'
    )
  ) {
    pushOrder('WIDE_PLAY');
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
    pushOrder('POSSESSION_SHORT');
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
    pushOrder('FAST_COUNTER');
  }

  if (found.length === 0) return null;
  return { type: 'SET', orderIds: found };
}

export type ParsedTeamOrderResult =
  | { type: 'SET'; orderId: TeamOrderId }
  | { type: 'CLEAR_ALL' }
  | null;

export function parseTeamOrderFromText(rawText: string): ParsedTeamOrderResult {
  const multi = parseMultiTeamOrdersFromText(rawText);
  if (!multi) return null;
  if (multi.type === 'CLEAR_ALL') return multi;
  return { type: 'SET', orderId: multi.orderIds[0] };
}

export function parseVoiceConfirmation(rawText: string): 'CONFIRM' | 'CANCEL' | null {
  const norm = normalizeText(rawText);
  if (!norm) return null;
  const words = norm.split(' ');
  if (words.length > 5) return null;

  const cancelTerms = ['nao', 'cancela', 'cancelar', 'errado', 'errou', 'deixa', 'esquece', 'negativo'];
  if (cancelTerms.some((t) => norm === t || words.includes(t))) {
    return 'CANCEL';
  }

  const confirmTerms = ['sim', 'isso', 'confirma', 'confirmar', 'manda', 'pode', 'beleza', 'exato', 'fechado', 'ok', 'bora', 'vai'];
  if (confirmTerms.some((t) => norm === t || words.includes(t))) {
    return 'CONFIRM';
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
  doze: 12,
  catorze: 14,
  quatorze: 14,
  quinze: 15,
  dezessete: 17,
  dezenove: 19,
};

function findLeadingPlayerSubject(
  norm: string,
  players: SandboxPlayer[]
): number | null {
  if (
    norm.includes('todo mundo') ||
    norm.includes('time todo') ||
    norm.includes('equipe toda') ||
    /\b(?:os\s+)?(?:dois\s+|ambos\s+)?(?:laterais|alas|pontas|extremos|zagueiros|volantes|meias|atacantes)\b/.test(
      norm
    )
  ) {
    return null;
  }

  const leadingMatch = norm.match(
    /^(?:ei |eh |oi |fala |vai )?(?:camisa |numero |#|o |a )?(\d{1,2}|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|catorze|quatorze|quinze|dezessete|dezenove)\b/
  );
  if (leadingMatch) {
    const raw = leadingMatch[1];
    const num = /^\d+$/.test(raw) ? Number(raw) : WORD_SUBJECTS[raw];
    const activePlayer = players.find((p) => p.side === 'HOME' && p.number === num && p.role !== 'GK' && !p.sentOff);
    if (activePlayer) return activePlayer.number;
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
      const found = players.find((p) => p.side === 'HOME' && roles.includes(p.role) && p.role !== 'GK' && !p.sentOff);
      if (found) return found.number;
    }
  }

  return null;
}

export type LiveVoiceDispatchResult =
  | {
      kind: 'COMPOSITE_TACTIC';
      teamOrders: TeamOrderId[];
      roleDirectives: RoleDirectiveDraft[];
      labels: string[];
    }
  | { kind: 'TEAM_ORDERS'; orderIds: TeamOrderId[]; labels: string[] }
  | { kind: 'CLEAR_TEAM_ORDERS' }
  | { kind: 'PLAYER_RULE'; playerNumber: number; preview: ParsedRulePreview }
  | { kind: 'UNRECOGNIZED'; rawText: string };

export function parseLiveVoiceCommand(
  rawText: string,
  state: SandboxMatchState
): LiveVoiceDispatchResult {
  const norm = normalizeText(rawText);
  if (norm.length < 3) return { kind: 'UNRECOGNIZED', rawText };

  // 1) Comandos de reset/limpeza explícitos
  const quickClear = parseMultiTeamOrdersFromText(rawText);
  if (quickClear?.type === 'CLEAR_ALL') {
    return { kind: 'CLEAR_TEAM_ORDERS' };
  }

  // 2) Instrução individual dirigida a um jogador específico (#11, camisa 9, etc.)
  const subjectNum = findLeadingPlayerSubject(norm, state.players);
  if (subjectNum !== null) {
    const preview = parseSituationalInstruction(rawText, subjectNum, state);
    if (preview) {
      return { kind: 'PLAYER_RULE', playerNumber: subjectNum, preview };
    }
  }

  // 3) Instruções compostas por setor/função (ex.: "laterais subam como pontas e pontas cortem para dentro")
  const extracted = extractRoleDirectivesFromText(rawText, state.players);
  if (extracted.directives.length > 0) {
    const extraTeamParsed = extracted.remainingText
      ? parseMultiTeamOrdersFromText(extracted.remainingText)
      : null;
    const teamOrders =
      extraTeamParsed?.type === 'SET' ? extraTeamParsed.orderIds : [];
    const labels = [
      ...extracted.directives.map((d) => d.summary),
      ...teamOrders.map((id) => `Time todo: ${TEAM_ORDER_CATALOG[id].label}`),
    ];
    return {
      kind: 'COMPOSITE_TACTIC',
      teamOrders,
      roleDirectives: extracted.directives,
      labels,
    };
  }

  // Anti-alucinação: se citou um setor mas não entendemos a ação, NÃO inventa TeamOrder aleatória!
  if (extracted.mentionedGroupWithoutMatch) {
    return { kind: 'UNRECOGNIZED', rawText };
  }

  // 4) Ordens coletivas gerais (ex.: "sobe a marcação e joga por fora")
  if (quickClear?.type === 'SET') {
    return {
      kind: 'TEAM_ORDERS',
      orderIds: quickClear.orderIds,
      labels: quickClear.orderIds.map((id) => TEAM_ORDER_CATALOG[id].label),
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
    if (p.side !== 'HOME' || p.role === 'GK' || p.sentOff) return p;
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
