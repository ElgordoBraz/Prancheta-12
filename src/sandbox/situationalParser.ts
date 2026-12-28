import {
  CommandPolarity,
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

function hasNegationBefore(norm: string, terms: string[]): boolean {
  for (const term of terms) {
    const idx = norm.indexOf(term);
    if (idx < 0) continue;
    const before = norm.slice(Math.max(0, idx - 26), idx);
    if (
      /\b(?:nao|nunca|jamais|sem|evita|evitar|evite|evitem|para de|parar de|parem de|proibido|deixa de|deixar de)\b/.test(
        before
      )
    ) {
      return true;
    }
  }
  return false;
}

function extractMentionedNumbers(
  normalized: string,
  subjectNumber: number,
  players: SandboxPlayer[]
): number | null {
  const found: number[] = [];

  // Padrões explícitos: "#10", "camisa 10", "o 10", "pro 10", "no 10", "10"
  const explicitDigitRegex = /(?:camisa|#|numero|o|a|pro|pra|no|na|com o|do|da)?\s*\b(1[0-9]|[1-9])\b/g;
  let m: RegExpExecArray | null;
  while ((m = explicitDigitRegex.exec(normalized)) !== null) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 19 && !found.includes(n)) found.push(n);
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
    OUTSIDE_BOX: 'FORA da área',
    TEAM_PRESSING: 'QUANDO o time pressionar',
    DEFENDING: 'SEM a bola',
  };
  const actionLabel: Record<SituationalAction, string> = {
    HOLD_AND_PASS_ON_OPENING: `Segurar bola e tocar p/ ${mate} quando abrir`,
    PASS_FIRST_TIME: `Tocar de primeira p/ ${mate}`,
    SHOOT_AGGRESSIVE: 'Chutar assim que abrir espaço',
    NO_LONG_SHOTS: 'Não chutar de fora (buscar passe/infiltração)',
    DRIBBLE_TAKE_ON: 'Partir pro drible 1×1',
    RUN_IN_BEHIND: 'Fazer facão nas costas',
    DROP_TO_RECEIVE: 'Aproximar para receber no pé',
    COVER_GK: 'Voltar para cobrir o goleiro',
    HOLD_DEFENSIVE_LINE: 'Segurar atrás (não subir)',
    COVER_PASSING_LANES: 'Não dar bote junto; fechar linhas de passe',
    PRESS_BALL_CARRIER: 'Apertar quem tem a bola',
  };
  return `${triggerLabel[trigger]} → ${actionLabel[action]}`;
}

export interface DecomposedSituationalCommand {
  trigger: SituationalTrigger | null;
  action: SituationalAction | null;
  polarity: CommandPolarity;
  targetPlayerNumber: number | null;
}

/**
 * Decompõe uma instrução em PT-BR nos eixos: Gatilho + Polaridade (positiva/negativa) + Ação.
 */
export function decomposeSituationalCommand(
  rawText: string,
  playerNumber: number,
  state: SandboxMatchState
): DecomposedSituationalCommand {
  const norm = normalizeText(rawText);
  const targetPlayerNumber = extractMentionedNumbers(norm, playerNumber, state.players);
  const has = (...terms: string[]) => terms.some((t) => norm.includes(t));

  const shootTerms = ['chuta', 'chutar', 'chute', 'chutem', 'finaliza', 'finalizar', 'finalizem', 'arrisca', 'arriscar', 'arrischem', 'bate pro gol', 'bater pro gol', 'manda pro gol', 'batendo de fora', 'bate de fora'];
  const longShotContext = has('de fora', 'fora da area', 'de longe', 'longa distancia', 'meia distancia');
  const pressTriggerContext = has(
    'quando for fazer a pressao',
    'quando fizer a pressao',
    'quando o time pressionar',
    'na hora da pressao',
    'ao pressionar',
    'quando pressionar',
    'quando for pressionar',
    'fazer a pressao',
    'na pressao',
    'quando subir a marcacao'
  );
  const laneCoverTerms = [
    'linha de passe',
    'linhas de passe',
    'fecha o passe',
    'fechem o passe',
    'fecham o passe',
    'fechar o passe',
    'fechar passe',
    'fecha passe',
    'fechem passe',
    'corta linha',
    'cortar linha',
    'cortem linha',
    'tapa linha',
    'tapar linha',
    'cobre o passe',
    'cubram o passe',
    'contencao',
    'nao vai junto',
    'nao vao junto',
    'nao va junto',
    'nao irem junto',
    'nao da bote',
    'nao deem bote',
    'nao sair cacando',
    'nao sai cacando',
    'nao dar bote',
    'sem dar bote',
    'nao acompanha o bote',
    'nao vai no mesmo',
    'nao vao no mesmo',
  ];

  let trigger: SituationalTrigger | null = null;
  let action: SituationalAction | null = null;
  let polarity: CommandPolarity = 'POSITIVE';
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
  // 2) Fechar linhas de passe / contenção na pressão (ex.: "não vai junto, fechem as linhas de passe")
  else if (has(...laneCoverTerms)) {
    trigger = pressTriggerContext ? 'TEAM_PRESSING' : 'DEFENDING';
    action = 'COVER_PASSING_LANES';
    polarity = has('nao vai', 'nao vao', 'nao va', 'nao ir', 'nao dar', 'nao da', 'nao deem', 'sem dar', 'nao sai', 'nao sair')
      ? 'NEGATIVE'
      : 'POSITIVE';
    finalTarget = null;
  }
  // 3) Proibição explícita de chute de fora / finalizar (DEVE vir antes do match positivo!)
  else if (
    has(...shootTerms) &&
    (hasNegationBefore(norm, shootTerms) ||
      has('nao chuta', 'nao chutar', 'nao chutem', 'nao chute', 'evita chutar', 'evitar chute', 'evitem chutar', 'para de chutar', 'parar de chutar', 'sem chute', 'sem chutar', 'nao arrisca', 'nao arriscar', 'nao arrisquem', 'nao finaliza', 'nao finalizar', 'nao bate de fora', 'nao bater de fora', 'nao mandar de longe'))
  ) {
    trigger = longShotContext ? 'OUTSIDE_BOX' : 'SELF_HAS_BALL';
    action = 'NO_LONG_SHOTS';
    polarity = 'NEGATIVE';
    finalTarget = null;
  }
  // 4) Segurar a bola e tocar quando abrir oportunidade (ex: #9 com #10 passando)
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
  // 5) Não subir / segurar linha defensiva
  else if (has('nao sobe', 'nao suba', 'nao subam', 'segura atras', 'fica atras', 'fiquem atras', 'guarda posicao', 'guardem posicao', 'sobra', 'nao avanca', 'nao avancem')) {
    trigger = 'DEFENDING';
    action = 'HOLD_DEFENSIVE_LINE';
    polarity = has('nao ') ? 'NEGATIVE' : 'POSITIVE';
    finalTarget = null;
  }
  // 6) Tocar de primeira / buscar companheiro específico
  else if (
    has('de primeira', 'toca rapido', 'toca logo', 'solta rapido', 'busca o', 'toca no', 'toca pro', 'passa pro', 'passa no', 'aciona o')
  ) {
    trigger = has('pression') ? 'SELF_UNDER_PRESSURE' : 'SELF_HAS_BALL';
    action = 'PASS_FIRST_TIME';
  }
  // 7) Finalizar agressivo (somente se NÃO for negado — já filtrado acima)
  else if (has(...shootTerms)) {
    trigger = longShotContext ? 'OUTSIDE_BOX' : 'SPACE_NEAR_BOX';
    action = 'SHOOT_AGGRESSIVE';
    finalTarget = null;
  }
  // 8) Drible / encarar 1x1
  else if (has('dribl', 'parte pra cima', 'vai pra cima', 'encara', 'individual', '1x1')) {
    trigger = 'SELF_HAS_BALL';
    action = 'DRIBBLE_TAKE_ON';
    finalTarget = null;
  }
  // 9) Facão / infiltração nas costas
  else if (has('facao', 'infiltr', 'costas', 'profundidade', 'correr na frente', 'ataca espaco')) {
    trigger = 'TEAMMATE_HAS_BALL';
    action = 'RUN_IN_BEHIND';
  }
  // 10) Aproximar para receber no pé
  else if (has('aproxim', 'receber no pe', 'vem buscar', 'encosta', 'pede curto', 'curto')) {
    trigger = 'TEAMMATE_HAS_BALL';
    action = 'DROP_TO_RECEIVE';
  }
  // 11) Pressionar / marcar em cima (apenas se não negado)
  else if (
    has('aperta', 'apertem', 'pressiona', 'pressionem', 'combate', 'marca em cima', 'da bote', 'rouba') &&
    !hasNegationBefore(norm, ['aperta', 'apertem', 'pressiona', 'pressionem', 'combate', 'da bote'])
  ) {
    trigger = pressTriggerContext ? 'TEAM_PRESSING' : 'DEFENDING';
    action = 'PRESS_BALL_CARRIER';
    finalTarget = null;
  } else if (
    hasNegationBefore(norm, ['aperta', 'pressiona', 'da bote']) &&
    has('aperta', 'pressiona', 'da bote')
  ) {
    trigger = pressTriggerContext ? 'TEAM_PRESSING' : 'DEFENDING';
    action = 'COVER_PASSING_LANES';
    polarity = 'NEGATIVE';
    finalTarget = null;
  }

  return { trigger, action, polarity, targetPlayerNumber: finalTarget };
}

export function parseSituationalInstruction(
  rawText: string,
  playerNumber: number,
  state: SandboxMatchState
): ParsedRulePreview | null {
  const trimmed = rawText.trim();
  if (trimmed.length < 3) return null;

  const { trigger, action, polarity, targetPlayerNumber } = decomposeSituationalCommand(
    trimmed,
    playerNumber,
    state
  );

  if (!trigger || !action) return null;

  return {
    trigger,
    action,
    polarity,
    targetPlayerNumber,
    rawText: trimmed,
    summaryLabel: formatRuleSummary(trigger, action, targetPlayerNumber),
  };
}

export function getSuggestedPromptsForRole(role: string, playerNumber: number): string[] {
  if (role === 'ZAG' || role === 'LD' || role === 'LE' || role === 'ALD' || role === 'ALE') {
    return [
      'Se o goleiro ficar sozinho, volta pra cobrir',
      'Não sobe pro ataque, segura atrás',
      'Feche as linhas de passe na pressão',
    ];
  }
  if (role === 'VOL' || role === 'MC') {
    return [
      'Quando for fazer a pressão, não vai junto, feche as linhas de passe',
      'Não chutar de fora da área',
      'Se o goleiro ficar sozinho, volta pra cobrir',
    ];
  }
  if (role === 'CA' || role === 'SA' || playerNumber === 9) {
    return [
      'Se o camisa 10 tá passando, segura e toca quando tiver oportunidade',
      'Não chutar de fora da área',
      'Toca de primeira no 11',
    ];
  }
  return [
    'Quando o 10 pegar a bola, faz o facão nas costas',
    'Quando for fazer a pressão, não vai junto, feche as linhas de passe',
    'Não chutar de fora da área',
  ];
}

