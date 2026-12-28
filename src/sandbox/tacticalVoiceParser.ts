import {
  DirectivePhase,
  RoleDirective,
  RoleDirectiveBehavior,
  RoleDirectiveDraft,
  RoleTargetGroup,
  SandboxMatchState,
  SandboxPlayer,
} from './types';

function normalizePreservingPunctuation(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9#,;.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePlain(text: string): string {
  return normalizePreservingPunctuation(text)
    .replace(/[,;.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ROLE_GROUP_LABELS: Record<RoleTargetGroup, string> = {
  FULLBACKS: 'Laterais',
  LEFT_BACK: 'Lateral esquerdo',
  RIGHT_BACK: 'Lateral direito',
  WINGERS: 'Pontas',
  LEFT_WINGER: 'Ponta esquerda',
  RIGHT_WINGER: 'Ponta direita',
  CENTER_BACKS: 'Zagueiros',
  DEFENSIVE_MIDS: 'Volantes',
  MIDFIELDERS: 'Meias',
  STRIKERS: 'Atacantes',
};

const ROLE_GROUP_ROLES: Record<RoleTargetGroup, string[]> = {
  FULLBACKS: ['LD', 'LE', 'ALD', 'ALE'],
  LEFT_BACK: ['LE', 'ALE'],
  RIGHT_BACK: ['LD', 'ALD'],
  WINGERS: ['PE', 'PD', 'ME', 'MD'],
  LEFT_WINGER: ['PE', 'ME'],
  RIGHT_WINGER: ['PD', 'MD'],
  CENTER_BACKS: ['ZAG'],
  DEFENSIVE_MIDS: ['VOL'],
  MIDFIELDERS: ['MC', 'MEI', 'VOL'],
  STRIKERS: ['CA', 'SA'],
};

export function matchesRoleGroup(player: SandboxPlayer, group: RoleTargetGroup): boolean {
  return ROLE_GROUP_ROLES[group].includes(player.role);
}

const BEHAVIOR_SHORT: Record<RoleDirectiveBehavior, string> = {
  OVERLAP_AS_WINGER: '↗ Pontas',
  INVERT_INSIDE: '↙ Dentro',
  STAY_WIDE: '↔ Abertos',
  STAY_BACK: '🛡 Atrás',
  DROP_BETWEEN_CBS: '↓ 3º ZAG',
  JOIN_BOX_ATTACK: '↑ Área',
  DROP_TO_BUILDUP: '↓ Criar',
  RUN_IN_BEHIND_GROUP: '⚡ Costas',
  PRESS_HIGH_GROUP: '▲ Pressão',
  TRACK_BACK_DEFENSE: '▼ Recompor',
  COVER_PASSING_LANES: '⊘ Linhas de passe',
  NO_LONG_SHOTS: '✕ Sem chute de fora',
};

const BEHAVIOR_DESC: Record<RoleDirectiveBehavior, string> = {
  OVERLAP_AS_WINGER: 'subir abertos como pontas para apoiar',
  INVERT_INSIDE: 'cortar para dentro (criação e ataque central)',
  STAY_WIDE: 'ficar bem abertos dando amplitude pela linha lateral',
  STAY_BACK: 'segurar atrás e não subir',
  DROP_BETWEEN_CBS: 'afundar entre os zagueiros na saída de bola',
  JOIN_BOX_ATTACK: 'pisar na área como elemento surpresa',
  DROP_TO_BUILDUP: 'recuar para criar e aproximar na armação',
  RUN_IN_BEHIND_GROUP: 'atacar em profundidade nas costas da zaga',
  PRESS_HIGH_GROUP: 'pressionar alto a saída de bola rival',
  TRACK_BACK_DEFENSE: 'voltar para recompor e ajudar na marcação',
  COVER_PASSING_LANES: 'não dar bote junto e fechar as linhas de passe',
  NO_LONG_SHOTS: 'evitar chutes de fora da área e buscar melhor passe',
};

const PHASE_TAG: Record<DirectivePhase, string> = {
  ATTACK: 'Ataque',
  DEFENSE: 'Defesa',
  BOTH: 'Geral',
};

export function formatRoleDirectiveShortLabel(
  group: RoleTargetGroup,
  behavior: RoleDirectiveBehavior
): string {
  return `${ROLE_GROUP_LABELS[group]} ${BEHAVIOR_SHORT[behavior]}`;
}

export function formatRoleDirectiveSummary(
  group: RoleTargetGroup,
  behavior: RoleDirectiveBehavior,
  phase: DirectivePhase,
  players?: SandboxPlayer[]
): string {
  const nums = players
    ? players
        .filter((p) => p.side === 'HOME' && !p.sentOff && matchesRoleGroup(p, group))
        .map((p) => `#${p.number}`)
        .sort()
    : [];
  const numsText = nums.length > 0 ? ` (${nums.join(', ')})` : '';
  return `${ROLE_GROUP_LABELS[group]}${numsText} [${PHASE_TAG[phase]}]: ${BEHAVIOR_DESC[behavior]}`;
}

export function buildRoleDirectiveDraft(
  targetGroup: RoleTargetGroup,
  behavior: RoleDirectiveBehavior,
  phase: DirectivePhase,
  rawText: string,
  players?: SandboxPlayer[]
): RoleDirectiveDraft {
  return {
    id: `${targetGroup}__${phase}`,
    targetGroup,
    phase,
    behavior,
    summary: formatRoleDirectiveSummary(targetGroup, behavior, phase, players),
    shortLabel: formatRoleDirectiveShortLabel(targetGroup, behavior),
    rawText: rawText.trim(),
  };
}

interface SubjectMatch {
  group: RoleTargetGroup;
  index: number;
}

const SUBJECT_PATTERNS: Array<{ group: RoleTargetGroup; regex: RegExp }> = [
  { group: 'LEFT_BACK', regex: /\b(?:o\s+)?(?:lateral|ala)\s+esquerd[oa]\b/g },
  { group: 'RIGHT_BACK', regex: /\b(?:o\s+)?(?:lateral|ala)\s+direit[oa]\b/g },
  { group: 'LEFT_WINGER', regex: /\b(?:o\s+)?(?:ponta|extremo|meia)\s+esquerd[oa]\b/g },
  { group: 'RIGHT_WINGER', regex: /\b(?:o\s+)?(?:ponta|extremo|meia)\s+direit[oa]\b/g },
  { group: 'FULLBACKS', regex: /\b(?:os\s+)?(?:dois\s+|ambos\s+)?(?:laterais|alas)\b/g },
  { group: 'WINGERS', regex: /\b(?:os\s+)?(?:dois\s+|ambos\s+)?(?:pontas|extremos|beiradas)\b/g },
  { group: 'CENTER_BACKS', regex: /\b(?:os\s+)?(?:dois\s+|ambos\s+)?zagueiros\b|\ba\s+zaga\b/g },
  { group: 'DEFENSIVE_MIDS', regex: /\b(?:os?\s+)?(?:dois\s+|ambos\s+|primeiro\s+|segundo\s+)?volantes?\b/g },
  { group: 'MIDFIELDERS', regex: /\b(?:os?\s+)?(?:dois\s+|tres\s+|ambos\s+)?(?:meias|meio\s+campistas|meio\s+campo)\b/g },
  { group: 'STRIKERS', regex: /\b(?:os?\s+)?(?:dois\s+|ambos\s+)?(?:atacantes|centroavantes|homens\s+de\s+frente)\b/g },
];

const NON_SUBJECT_PREFIXES = [
  'como se fossem ',
  'como se fosse ',
  'como ',
  'tipo ',
  'igual aos ',
  'igual as ',
  'igual ao ',
  'igual a ',
  'igual ',
  'virar ',
  'virando ',
  'papel de ',
  'funcao de ',
  'entre os ',
  'entre as ',
  'entre a ',
  'atras dos ',
  'atras das ',
  'atras do ',
  'atras da ',
  'nas costas dos ',
  'nas costas das ',
  'nas costas do ',
  'nas costas da ',
];

function isComparativeOrPrepositionalRef(segment: string, matchIndex: number): boolean {
  const before = segment.slice(Math.max(0, matchIndex - 22), matchIndex);
  return NON_SUBJECT_PREFIXES.some((prefix) => before.endsWith(prefix));
}

function findLeadingSubjectInSegment(segment: string): SubjectMatch | null {
  let best: SubjectMatch | null = null;
  for (const pat of SUBJECT_PATTERNS) {
    pat.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pat.regex.exec(segment)) !== null) {
      if (isComparativeOrPrepositionalRef(segment, m.index)) continue;
      // Aceita sujeito apenas perto do início do segmento (evita objetos indiretos no fim)
      if (m.index > 34) continue;
      if (!best || m.index < best.index) {
        best = { group: pat.group, index: m.index };
      }
    }
  }
  return best;
}

function detectPhaseFromText(norm: string): DirectivePhase | null {
  if (
    /\b(?:no ataque|estiver no ataque|quando atacar|atacando|com a bola|na posse|na saida de bola|na construcao)\b/.test(
      norm
    )
  ) {
    return 'ATTACK';
  }
  if (
    /\b(?:na defesa|estiver na defesa|sem a bola|quando perder a bola|defendendo|marcando|na recomposicao)\b/.test(
      norm
    )
  ) {
    return 'DEFENSE';
  }
  return null;
}

function classifyBehavior(
  group: RoleTargetGroup,
  combinedNorm: string,
  explicitPhase: DirectivePhase | null
): { behavior: RoleDirectiveBehavior; phase: DirectivePhase } | null {
  const has = (...terms: string[]) => terms.some((t) => combinedNorm.includes(t));
  const isFullback = group === 'FULLBACKS' || group === 'LEFT_BACK' || group === 'RIGHT_BACK';
  const isWinger = group === 'WINGERS' || group === 'LEFT_WINGER' || group === 'RIGHT_WINGER';

  if (
    has(
      'entre os zagueiros',
      'entre a zaga',
      'saida de tres',
      'saida de 3',
      'terceiro zagueiro',
      '3 zagueiro',
      'afunda',
      'desce na zaga',
      'descer entre'
    )
  ) {
    return { behavior: 'DROP_BETWEEN_CBS', phase: explicitPhase ?? 'ATTACK' };
  }

  if (
    has(
      'nao chuta',
      'nao chutar',
      'nao chutem',
      'evita chutar',
      'evitem chutar',
      'evitar chute',
      'sem chute de fora',
      'nao arriscar de fora',
      'nao arrisquem de fora',
      'nao bater de fora',
      'nao batam de fora'
    )
  ) {
    return { behavior: 'NO_LONG_SHOTS', phase: explicitPhase ?? 'ATTACK' };
  }

  if (
    has(
      'linha de passe',
      'linhas de passe',
      'fechar passe',
      'fechem passe',
      'fechem o passe',
      'fecha o passe',
      'cortar linha',
      'cortem linha',
      'tapar linha',
      'nao vai junto',
      'nao vao junto',
      'nao va junto',
      'nao dar bote',
      'nao deem bote'
    )
  ) {
    return { behavior: 'COVER_PASSING_LANES', phase: explicitPhase ?? 'DEFENSE' };
  }

  if (
    has(
      'nao subam',
      'nao sobe',
      'nao suba',
      'fiquem atras',
      'fica atras',
      'segurem atras',
      'segura atras',
      'guarda posicao',
      'guardem posicao',
      'nao avanc',
      'segura a linha',
      'ficar atras',
      'nao passar'
    )
  ) {
    return { behavior: 'STAY_BACK', phase: explicitPhase ?? 'BOTH' };
  }

  if (
    has(
      'voltem pra marcar',
      'volta pra marcar',
      'voltam pra marcar',
      'voltar pra marcar',
      'voltem para marcar',
      'voltam para marcar',
      'voltar para marcar',
      'recompor',
      'recompoem',
      'recompoe',
      'recomponham',
      'ajudar na defesa',
      'ajudam na defesa',
      'ajudem na defesa',
      'acompanhar o lateral',
      'acompanhem o lateral',
      'acompanham o lateral',
      'fechar a lateral',
      'fechem a lateral',
      'fecham a lateral'
    )
  ) {
    return { behavior: 'TRACK_BACK_DEFENSE', phase: explicitPhase ?? 'DEFENSE' };
  }

  if (
    has(
      'pressionem',
      'pressionam',
      'pressiona',
      'pressionar',
      'apertem',
      'apertam',
      'aperta la em cima',
      'subir a marcacao',
      'marca pressao',
      'marquem pressao',
      'marcam pressao',
      'pressionando'
    )
  ) {
    return { behavior: 'PRESS_HIGH_GROUP', phase: explicitPhase ?? 'DEFENSE' };
  }

  const hasWingComparison = has(
    'como se fossem pontas',
    'como se fosse ponta',
    'como pontas',
    'como ponta',
    'como alas',
    'como ala',
    'ultrapass',
    'overlap',
    'passar por fora',
    'passem por fora',
    'linha de fundo'
  );
  const mentionsInside = has(
    'dentro',
    'central',
    'pelo meio',
    'pro meio',
    'meio espaco',
    'entrelinha',
    'criacao'
  );
  if (
    hasWingComparison ||
    (isFullback && has('subam', 'sobe', 'subir', 'apoiar no ataque', 'apoiar como', 'apoiam') && !mentionsInside)
  ) {
    return { behavior: 'OVERLAP_AS_WINGER', phase: explicitPhase ?? 'ATTACK' };
  }

  if (
    has(
      'cortem para dentro',
      'corta para dentro',
      'cortar para dentro',
      'corte para dentro',
      'cortem pra dentro',
      'corta pra dentro',
      'cortar pra dentro',
      'por dentro',
      'para dentro',
      'pra dentro',
      'parte central',
      'meio espaco',
      'entrelinha',
      'puxar pro meio',
      'puxa pro meio',
      'puxem pro meio',
      'jogar por dentro',
      'pelo meio',
      'criacao',
      'centraliz',
      'invertid',
      'inverte',
      'fechar por dentro'
    )
  ) {
    return { behavior: 'INVERT_INSIDE', phase: explicitPhase ?? 'ATTACK' };
  }

  if (
    has(
      'bem abertos',
      'bem aberto',
      'fiquem abertos',
      'fica aberto',
      'colados na linha',
      'colado na linha',
      'linha lateral',
      'dar amplitude',
      'deem amplitude',
      'abre na ponta',
      'abram o campo',
      'jogar aberto',
      'bem na lateral'
    ) ||
    (isWinger && has('abrem', 'abrir na ponta', 'joguem abertos', 'espacamento'))
  ) {
    return { behavior: 'STAY_WIDE', phase: explicitPhase ?? 'ATTACK' };
  }

  if (
    has(
      'entrem na area',
      'entra na area',
      'entrar na area',
      'pisar na area',
      'pisa na area',
      'pisem na area',
      'elemento surpresa',
      'chegar na area',
      'chegam na area',
      'cheguem na area',
      'atacar a area'
    )
  ) {
    return { behavior: 'JOIN_BOX_ATTACK', phase: explicitPhase ?? 'ATTACK' };
  }

  if (
    has(
      'falso 9',
      'falso nove',
      'recuar para criar',
      'recua pra criar',
      'recuem para criar',
      'voltar pra criar',
      'volta pra criar',
      'voltem pra criar',
      'vem buscar',
      'vir buscar',
      'aproximar pra armar',
      'sai da area'
    )
  ) {
    return { behavior: 'DROP_TO_BUILDUP', phase: explicitPhase ?? 'ATTACK' };
  }

  if (
    has(
      'facao',
      'nas costas',
      'atacar as costas',
      'atacam as costas',
      'ataquem as costas',
      'profundidade',
      'esticar a zaga',
      'estica a zaga'
    )
  ) {
    return { behavior: 'RUN_IN_BEHIND_GROUP', phase: explicitPhase ?? 'ATTACK' };
  }

  return null;
}

export interface ExtractRoleDirectivesResult {
  directives: RoleDirectiveDraft[];
  remainingText: string;
  mentionedGroupWithoutMatch: boolean;
}

export function extractRoleDirectivesFromText(
  rawText: string,
  players?: SandboxPlayer[]
): ExtractRoleDirectivesResult {
  const cleaned = normalizePreservingPunctuation(rawText);
  if (cleaned.length < 4) {
    return { directives: [], remainingText: rawText, mentionedGroupWithoutMatch: false };
  }

  const globalPhase = detectPhaseFromText(cleaned);

  // Remove orações explicativas que citam outro setor só como motivo (ex.: "para dar espaço para os laterais subirem")
  const withoutPurposeRefs = cleaned.replace(
    /\b(?:para|pra)\s+(?:dar|abrir|criar|gerar|deixar)\s+espaco\s+(?:para|pra|pro|pros|aos?)\s+(?:os?\s+)?(?:dois\s+|ambos\s+)?(?:laterais|alas|pontas|extremos|meias|volantes|atacantes|zagueiros)(?:\s+(?:subirem|subir|avancarem|entrarem|cortarem|passarem|atacarem|apoiarem))?/g,
    ' '
  );

  // Divide em segmentos por pontuação e conjunções táticas
  const rawSegments = withoutPurposeRefs
    .split(/[,;.]+|\b(?:ao mesmo tempo|por outro lado|enquanto|mas|ja)\b|\be\b/g)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  interface ClauseBlock {
    group: RoleTargetGroup;
    parts: string[];
  }

  const blocks: ClauseBlock[] = [];
  const unconsumed: string[] = [];
  let activeBlock: ClauseBlock | null = null;
  let anySubjectSeen = false;

  for (const seg of rawSegments) {
    const segNorm = normalizePlain(seg);
    if (!segNorm) continue;

    // Remove prefixo global de fase antes de buscar o sujeito (ex.: "eu quero que quando meu time estiver no ataque os dois laterais...")
    const strippedSeg = segNorm.replace(
      /^(?:eu quero que |quero que |queria que |manda que |manda |fala que |faz com que )?(?:quando (?:o |meu |nosso )?time (?:estiver )?(?:no ataque|na defesa|com a bola|sem a bola|atacando|defendendo|na posse)\s*)/,
      ''
    ).trim();

    const candidate = strippedSeg || segNorm;
    const subj = findLeadingSubjectInSegment(candidate);

    if (subj) {
      anySubjectSeen = true;
      if (activeBlock && activeBlock.group === subj.group) {
        activeBlock.parts.push(candidate);
      } else {
        activeBlock = { group: subj.group, parts: [candidate] };
        blocks.push(activeBlock);
      }
      continue;
    }

    if (activeBlock) {
      // Anexa predicados/orações subordinadas (ex.: "como se fossem pontas", "na parte central") ao sujeito ativo
      activeBlock.parts.push(candidate);
    } else {
      unconsumed.push(segNorm);
    }
  }

  const deduped = new Map<string, RoleDirectiveDraft>();
  for (const block of blocks) {
    const combined = block.parts.join(' ');
    const clausePhase = detectPhaseFromText(combined) ?? globalPhase;
    const classified = classifyBehavior(block.group, combined, clausePhase);
    if (!classified) continue;

    const draft = buildRoleDirectiveDraft(
      block.group,
      classified.behavior,
      classified.phase,
      rawText,
      players
    );
    deduped.set(draft.id, draft);
  }

  const directives = Array.from(deduped.values());
  return {
    directives,
    remainingText: unconsumed.join(' ').trim(),
    mentionedGroupWithoutMatch: anySubjectSeen && directives.length === 0,
  };
}

export function applyRoleDirective(
  state: SandboxMatchState,
  draft: RoleDirectiveDraft
): SandboxMatchState {
  const existing = state.roleDirectives.find((d) => d.id === draft.id);
  const newReps =
    existing && existing.behavior === draft.behavior ? existing.repetitions + 1 : 1;

  const nextDirective: RoleDirective = {
    ...draft,
    repetitions: newReps,
    activatedAtSec: state.elapsedSec,
  };

  const nextDirectives = [
    ...state.roleDirectives.filter((d) => d.id !== draft.id),
    nextDirective,
  ];

  const players = state.players.map((p) => {
    if (p.side !== 'HOME' || p.role === 'GK' || p.sentOff) return p;
    if (!matchesRoleGroup(p, draft.targetGroup)) return p;
    const obeysFully = p.attributes.tacticalIQ >= 55 || newReps >= 2;
    return {
      ...p,
      feedbackBadge: {
        symbol: (obeysFully ? '✓' : '~') as '✓' | '~',
        status: (obeysFully ? 'LEARNED' : 'PARTIAL') as 'LEARNED' | 'PARTIAL',
        comprehension: obeysFully ? 100 : 72,
        timer: 1.6,
      },
    };
  });

  return {
    ...state,
    roleDirectives: nextDirectives,
    players,
    stats: {
      ...state.stats,
      commandsGiven: state.stats.commandsGiven + 1,
    },
  };
}

export function removeRoleDirective(
  state: SandboxMatchState,
  directiveId: string
): SandboxMatchState {
  return {
    ...state,
    roleDirectives: state.roleDirectives.filter((d) => d.id !== directiveId),
  };
}

export function clearAllRoleDirectives(state: SandboxMatchState): SandboxMatchState {
  return {
    ...state,
    roleDirectives: [],
  };
}
