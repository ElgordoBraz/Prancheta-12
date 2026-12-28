import {
  ParsedRulePreview,
  SandboxMatchState,
  SandboxPlayer,
  SituationalAction,
  SituationalTrigger,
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

const WORD_NUMBERS: Record<string, number> = {
  um: 1,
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

function findRoleNumber(players: SandboxPlayer[], roles: string[], fallback: number): number {
  const match = players.find((p) => p.side === 'HOME' && roles.includes(p.role));
  return match?.number ?? fallback;
}

function extractMentionedNumbers(
  normalized: string,
  subjectNumber: number,
  players: SandboxPlayer[]
): number | null {
  const found: number[] = [];

  // Padrões explícitos: "#10", "camisa 10", "o 10", "pro 10", "no 10", "10"
  const explicitDigitRegex = /(?:camisa|#|numero|o|a|pro|pra|no|na|com o|do|da)?\s*\b(10|11|[1-9])\b/g;
  let m: RegExpExecArray | null;
  while ((m = explicitDigitRegex.exec(normalized)) !== null) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 11 && !found.includes(n)) found.push(n);
  }

  // Números por extenso ("camisa dez", "o nove", "o onze")
  const tokens = normalized.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : '';
    const mapped = WORD_NUMBERS[tok];
    if (
      mapped &&
      (tok !== 'um' || ['camisa', 'numero', 'goleiro'].includes(prev)) &&
      !found.includes(mapped)
    ) {
      found.push(mapped);
    }
  }

  // Menções por função
  const roleChecks: Array<[string, number]> = [
    ['goleiro', 1],
    ['ponta esquerda', findRoleNumber(players, ['PE'], 11)],
    ['meia esquerda', findRoleNumber(players, ['ME', 'PE'], 11)],
    ['ponta direita', findRoleNumber(players, ['PD'], 7)],
    ['meia direita', findRoleNumber(players, ['MD', 'PD'], 7)],
    ['centroavante', findRoleNumber(players, ['CA'], 9)],
    ['atacante', findRoleNumber(players, ['CA', 'SA'], 9)],
    ['armador', findRoleNumber(players, ['MEI'], 10)],
    ['meia', findRoleNumber(players, ['MEI', 'MC'], 10)],
    ['volante', findRoleNumber(players, ['VOL'], 5)],
    ['lateral esquerdo', findRoleNumber(players, ['LE', 'ALE'], 6)],
    ['lateral direito', findRoleNumber(players, ['LD', 'ALD'], 2)],
    ['zagueiro', findRoleNumber(players, ['ZAG'], 3)],
  ];
  for (const [phrase, num] of roleChecks) {
    if (normalized.includes(phrase) && !found.includes(num)) {
      found.push(num);
    }
  }

  // Prioriza companheiro diferente do jogador que está recebendo a ordem
  const teammate = found.find((n) => n !== subjectNumber && n !== 1);
  return teammate ?? null;
}

export function formatRuleSummary(
  trigger: SituationalTrigger,
  action: SituationalAction,
  targetPlayerNumber: number | null
): string {
  const mate = targetPlayerNumber ? `#${targetPlayerNumber}` : 'colega';
  const triggerLabel: Record<SituationalTrigger, string> = {
    TEAMMATE_MAKING_RUN: `SE ${mate} estiver passando`,
    TEAMMATE_HAS_BALL: `SE ${mate} pegar a bola`,
    SELF_HAS_BALL: 'COM a bola',
    SELF_UNDER_PRESSURE: 'SE pressionado',
    GK_EXPOSED_1V1: 'SE goleiro ficar 1×1',
    SPACE_NEAR_BOX: 'PERTO da área',
    DEFENDING: 'SEM a bola',
  };
  const actionLabel: Record<SituationalAction, string> = {
    HOLD_AND_PASS_ON_OPENING: `Segurar bola e tocar p/ ${mate} quando abrir`,
    PASS_FIRST_TIME: `Tocar de primeira p/ ${mate}`,
    SHOOT_AGGRESSIVE: 'Chutar assim que abrir espaço',
    DRIBBLE_TAKE_ON: 'Partir pro drible 1×1',
    RUN_IN_BEHIND: 'Fazer facão nas costas',
    DROP_TO_RECEIVE: 'Aproximar para receber no pé',
    COVER_GK: 'Voltar para cobrir o goleiro',
    HOLD_DEFENSIVE_LINE: 'Segurar atrás (não subir)',
    PRESS_BALL_CARRIER: 'Apertar quem tem a bola',
  };
  return `${triggerLabel[trigger]} → ${actionLabel[action]}`;
}

export function parseSituationalInstruction(
  rawText: string,
  playerNumber: number,
  state: SandboxMatchState
): ParsedRulePreview | null {
  const trimmed = rawText.trim();
  if (trimmed.length < 3) return null;

  const norm = normalizeText(trimmed);
  const targetPlayerNumber = extractMentionedNumbers(norm, playerNumber, state.players);

  const has = (...terms: string[]) => terms.some((t) => norm.includes(t));

  let trigger: SituationalTrigger | null = null;
  let action: SituationalAction | null = null;
  let finalTarget = targetPlayerNumber;

  // 1) Cobertura do goleiro no 1x1
  if (
    has('goleiro') &&
    has('sozinho', 'apoio', 'cobrir', 'cobre', 'ajuda', 'mano a mano', '1x1', '1 x 1', 'cara a cara')
  ) {
    trigger = 'GK_EXPOSED_1V1';
    action = 'COVER_GK';
    finalTarget = null;
  } else if (has('cobrir o gol', 'protege o gol', 'cobre atras')) {
    trigger = 'GK_EXPOSED_1V1';
    action = 'COVER_GK';
    finalTarget = null;
  }
  // 2) Segurar a bola e tocar quando abrir oportunidade (ex: #9 com #10 passando)
  else if (
    (has('segura', 'segure', 'segurar') &&
      has('toca', 'tocar', 'passa', 'passe', 'enfia', 'enfiar', 'oportunidade', 'abrir', 'abre', 'passando')) ||
    (has('espera', 'espere', 'esperar') && has('passando', 'infiltr', 'toca', 'abrir'))
  ) {
    action = 'HOLD_AND_PASS_ON_OPENING';
    trigger = has('passando', 'infiltr', 'correndo', 'facao', 'ultrapass')
      ? 'TEAMMATE_MAKING_RUN'
      : 'SELF_HAS_BALL';
  }
  // 3) Não subir / segurar linha defensiva
  else if (has('nao sobe', 'nao suba', 'segura atras', 'fica atras', 'guarda posicao', 'sobra', 'nao avanca')) {
    trigger = 'DEFENDING';
    action = 'HOLD_DEFENSIVE_LINE';
    finalTarget = null;
  }
  // 4) Tocar de primeira / buscar companheiro específico
  else if (
    has('de primeira', 'toca rapido', 'toca logo', 'solta rapido', 'busca o', 'toca no', 'toca pro', 'passa pro', 'passa no', 'aciona o')
  ) {
    trigger = has('pression') ? 'SELF_UNDER_PRESSURE' : 'SELF_HAS_BALL';
    action = 'PASS_FIRST_TIME';
  }
  // 5) Finalizar agressivo
  else if (has('chuta', 'chutar', 'chute', 'finaliza', 'finalizar', 'arrisca', 'bate pro gol', 'manda pro gol')) {
    trigger = 'SPACE_NEAR_BOX';
    action = 'SHOOT_AGGRESSIVE';
    finalTarget = null;
  }
  // 6) Drible / encarar 1x1
  else if (has('dribl', 'parte pra cima', 'vai pra cima', 'encara', 'individual', '1x1')) {
    trigger = 'SELF_HAS_BALL';
    action = 'DRIBBLE_TAKE_ON';
    finalTarget = null;
  }
  // 7) Facão / infiltração nas costas
  else if (has('facao', 'infiltr', 'costas', 'profundidade', 'correr na frente', 'ataca espaco')) {
    trigger = finalTarget ? 'TEAMMATE_HAS_BALL' : 'TEAMMATE_HAS_BALL';
    action = 'RUN_IN_BEHIND';
  }
  // 8) Aproximar para receber no pé
  else if (has('aproxim', 'receber no pe', 'vem buscar', 'encosta', 'pede curto', 'curto')) {
    trigger = 'TEAMMATE_HAS_BALL';
    action = 'DROP_TO_RECEIVE';
  }
  // 9) Pressionar / marcar em cima
  else if (has('aperta', 'pressiona', 'combate', 'marca em cima', 'da bote', 'rouba')) {
    trigger = 'DEFENDING';
    action = 'PRESS_BALL_CARRIER';
    finalTarget = null;
  }

  if (!trigger || !action) return null;

  return {
    trigger,
    action,
    targetPlayerNumber: finalTarget,
    rawText: trimmed,
    summaryLabel: formatRuleSummary(trigger, action, finalTarget),
  };
}

export function getSuggestedPromptsForRole(role: string, playerNumber: number): string[] {
  if (role === 'ZAG' || role === 'LD' || role === 'LE' || role === 'ALD' || role === 'ALE') {
    return [
      'Se o goleiro ficar sozinho, volta pra cobrir',
      'Não sobe pro ataque, segura atrás',
      'Aperta quem estiver com a bola',
    ];
  }
  if (role === 'VOL' || role === 'MC') {
    return [
      'Se o goleiro ficar sozinho, volta pra cobrir',
      'Aproxima para receber no pé',
      'Aperta quem estiver com a bola',
    ];
  }
  if (role === 'CA' || role === 'SA' || playerNumber === 9) {
    return [
      'Se o camisa 10 tá passando, segura e toca quando tiver oportunidade',
      'Chuta assim que tiver espaço perto da área',
      'Toca de primeira no 11',
    ];
  }
  return [
    'Quando o 10 pegar a bola, faz o facão nas costas',
    'Aproxima para receber no pé',
    'Parte pra cima no 1×1',
  ];
}
