import { DEFENSIVE_FORMATIONS, OFFENSIVE_FORMATIONS, SPECIAL_ABILITIES } from '../data/players';
import {
  ClearChanceEvent,
  Club,
  MatchLogEntry,
  MatchPiece,
  MatchState,
  Player,
  ShoutId,
  ShoutState,
  Side,
  TacticalBlockId,
  ZoneCoord,
  ZoneState,
} from '../types/game';

export const MATCH_DURATION_REAL_SECONDS = 150; // 2.5 minutes for 90 match minutes (0.6 min/s)
export const MATCH_MINUTES_PER_REAL_SECOND = 90 / MATCH_DURATION_REAL_SECONDS;

export const LINE_LABELS = ['Área Própria', 'Defesa', 'Meio-Campo', 'Ataque / Área Rival'] as const;
export const LANE_LABELS = ['Esquerda', 'Centro', 'Direita'] as const;

export function zoneKey(z: ZoneCoord): string {
  return `${z.line}-${z.lane}`;
}

function prependEvent(events: MatchLogEntry[], entry: MatchLogEntry): MatchLogEntry[] {
  return [entry, ...events].slice(0, 24);
}

export function zonesEqual(a: ZoneCoord, b: ZoneCoord): boolean {
  return a.line === b.line && a.lane === b.lane;
}

export function manhattanDistance(a: ZoneCoord, b: ZoneCoord): number {
  return Math.abs(a.line - b.line) + Math.abs(a.lane - b.lane);
}

export function isAdjacentZone(a: ZoneCoord, b: ZoneCoord): boolean {
  return manhattanDistance(a, b) === 1;
}

/**
 * Mirrors a team-relative zone (0=own box -> 3=rival box) into pitch coordinates
 * where HOME attacks 0 -> 3 and AWAY attacks 3 -> 0.
 */
export function toPitchZone(relative: ZoneCoord, side: Side): ZoneCoord {
  if (side === 'HOME') return relative;
  return {
    line: (3 - relative.line) as 0 | 1 | 2 | 3,
    lane: (2 - relative.lane) as 0 | 1 | 2,
  };
}

/**
 * Computes travel time in real seconds when moving between zones.
 * Faster `velocidade` reduces travel time; low stamina slows movement noticeably.
 */
export function computeTravelDuration(player: Player, stamina: number, distance: number, pressingBoost: boolean): number {
  if (distance <= 0) return 0;
  const fatigueFactor = stamina >= 60 ? 1.0 : 0.62 + (stamina / 60) * 0.38;
  const effectiveSpeed = player.attributes.velocidade * fatigueFactor * (pressingBoost ? 1.25 : 1.0);
  // 90 speed => ~1.55s per zone; 50 speed => ~2.75s per zone
  const secondsPerZone = Math.max(1.15, 3.85 - (effectiveSpeed / 100) * 2.4);
  return Number((secondsPerZone * distance).toFixed(2));
}

/**
 * Computes stamina drained on initiating a zone transition.
 * High `fisico` resists fatigue loss across transitions.
 */
export function computeTransitionStaminaCost(player: Player, distance: number, pressingBoost: boolean): number {
  if (distance <= 0) return 0;
  const resilience = 1.25 - (player.attributes.fisico / 100) * 0.65; // 90 fisico -> 0.665x; 50 fisico -> 0.925x
  const base = distance * 2.6 * resilience * (pressingBoost ? 1.65 : 1.0);
  return Number(base.toFixed(2));
}

/**
 * Assigns each starter to a tactical block based on position/roleLabel.
 */
export function assignBlockForPlayer(player: Player): TacticalBlockId | 'GOLEIRO' {
  if (player.position === 'GK') return 'GOLEIRO';
  if (player.position === 'DEF') {
    if (player.roleLabel.toLowerCase().includes('lateral')) return 'ALAS';
    return 'DEFESA';
  }
  if (player.position === 'MID') return 'MEIO';
  return 'ATAQUE';
}

export function createInitialShouts(): Record<ShoutId, ShoutState> {
  return {
    INVERSAO: {
      id: 'INVERSAO',
      name: 'Inversão de Bola',
      description: 'Transfere imediatamente a posse para o flanco oposto livre.',
      cooldownRemaining: 0,
      maxCooldown: 20,
      activeRemaining: 0,
    },
    PRESSAO_POS_PERDA: {
      id: 'PRESSAO_POS_PERDA',
      name: 'Pressão Pós-Perda',
      description: '+55% velocidade de cerco e deslocamento por 8s (alto custo de fôlego).',
      cooldownRemaining: 0,
      maxCooldown: 26,
      activeRemaining: 0,
    },
    LINHA_IMPEDIMENTO: {
      id: 'LINHA_IMPEDIMENTO',
      name: 'Linha de Impedimento',
      description: 'Avança a zaga para travar ataques rivais (alto risco se falhar).',
      cooldownRemaining: 0,
      maxCooldown: 24,
      activeRemaining: 0,
    },
  };
}

function getFormationTargetsForSide(
  side: Side,
  possession: Side,
  defId: Club['defensiveFormation'],
  offId: Club['offensiveFormation']
): {
  blockAnchors: Record<TacticalBlockId, ZoneCoord>;
  slotTargets: Record<TacticalBlockId, ZoneCoord[]>;
} {
  const isAttacking = possession === side;
  const template = isAttacking ? OFFENSIVE_FORMATIONS[offId] : DEFENSIVE_FORMATIONS[defId];

  const blockAnchors: Record<TacticalBlockId, ZoneCoord> = {
    DEFESA: toPitchZone(template.blockAnchors.DEFESA, side),
    ALAS: toPitchZone(template.blockAnchors.ALAS, side),
    MEIO: toPitchZone(template.blockAnchors.MEIO, side),
    ATAQUE: toPitchZone(template.blockAnchors.ATAQUE, side),
  };

  const slotTargets: Record<TacticalBlockId, ZoneCoord[]> = {
    DEFESA: [],
    ALAS: [],
    MEIO: [],
    ATAQUE: [],
  };

  for (const w of template.zoneWeights) {
    slotTargets[w.block].push(toPitchZone({ line: w.line, lane: w.lane }, side));
  }

  return { blockAnchors, slotTargets };
}

function buildPiecesForClub(
  club: Club,
  side: Side,
  initialPossession: Side
): { pieces: MatchPiece[]; bench: Player[]; blockAnchors: Record<TacticalBlockId, ZoneCoord> } {
  const starters = club.starterIds
    .map((id) => club.roster.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  const bench = club.benchIds
    .map((id) => club.roster.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  const { blockAnchors, slotTargets } = getFormationTargetsForSide(
    side,
    initialPossession,
    club.defensiveFormation,
    club.offensiveFormation
  );

  // Separate goalkeeper and 10 outfielders, matching each outfielder to a distinct formation slot
  const gkPlayer = starters.find((p) => p.position === 'GK') ?? starters[0];
  const outfielders = starters.filter((p) => p.id !== gkPlayer?.id);

  // Build list of available formation slots from the template
  const allSlots: { block: TacticalBlockId; zone: ZoneCoord; assigned: boolean }[] = [];
  for (const block of ['DEFESA', 'ALAS', 'MEIO', 'ATAQUE'] as TacticalBlockId[]) {
    for (const z of slotTargets[block]) {
      allSlots.push({ block, zone: z, assigned: false });
    }
  }

  const pieces: MatchPiece[] = [];
  if (gkPlayer) {
    const gkZone = toPitchZone({ line: 0, lane: 1 }, side);
    pieces.push({
      playerId: gkPlayer.id,
      player: gkPlayer,
      side,
      block: 'GOLEIRO',
      currentZone: { ...gkZone },
      originZone: { ...gkZone },
      targetZone: { ...gkZone },
      transitProgress: 1,
      transitDuration: 0,
      transitRemaining: 0,
      stamina: Math.max(35, gkPlayer.stamina),
      manualOverride: false,
    });
  }

  // First pass: assign outfielders whose natural block matches an open slot
  const unassignedOutfielders: Player[] = [];
  for (const player of outfielders) {
    const naturalBlock = assignBlockForPlayer(player);
    const matchingSlot =
      naturalBlock !== 'GOLEIRO'
        ? allSlots.find((s) => !s.assigned && s.block === naturalBlock)
        : undefined;

    if (matchingSlot) {
      matchingSlot.assigned = true;
      pieces.push({
        playerId: player.id,
        player,
        side,
        block: matchingSlot.block,
        currentZone: { ...matchingSlot.zone },
        originZone: { ...matchingSlot.zone },
        targetZone: { ...matchingSlot.zone },
        transitProgress: 1,
        transitDuration: 0,
        transitRemaining: 0,
        stamina: Math.max(35, player.stamina),
        manualOverride: false,
      });
    } else {
      unassignedOutfielders.push(player);
    }
  }

  // Second pass: assign any remaining outfielders to remaining open formation slots
  for (const player of unassignedOutfielders) {
    const fallbackSlot = allSlots.find((s) => !s.assigned);
    const block: TacticalBlockId = fallbackSlot ? fallbackSlot.block : 'MEIO';
    const zone: ZoneCoord = fallbackSlot ? fallbackSlot.zone : blockAnchors.MEIO;
    if (fallbackSlot) fallbackSlot.assigned = true;

    pieces.push({
      playerId: player.id,
      player,
      side,
      block,
      currentZone: { ...zone },
      originZone: { ...zone },
      targetZone: { ...zone },
      transitProgress: 1,
      transitDuration: 0,
      transitRemaining: 0,
      stamina: Math.max(35, player.stamina),
      manualOverride: false,
    });
  }

  return { pieces, bench, blockAnchors };
}

export function createMatchState(fixtureId: string, homeClub: Club, awayClub: Club): MatchState {
  const initialPossession: Side = 'HOME';
  const homeBuilt = buildPiecesForClub(homeClub, 'HOME', initialPossession);
  const awayBuilt = buildPiecesForClub(awayClub, 'AWAY', initialPossession);

  const initial: MatchState = {
    fixtureId,
    homeClubId: homeClub.id,
    awayClubId: awayClub.id,
    homeClubName: homeClub.name,
    awayClubName: awayClub.name,
    homeColor: homeClub.primaryColor,
    awayColor: awayClub.primaryColor,
    homeDefFormation: homeClub.defensiveFormation,
    homeOffFormation: homeClub.offensiveFormation,
    awayDefFormation: awayClub.defensiveFormation,
    awayOffFormation: awayClub.offensiveFormation,
    clockMinutes: 0,
    elapsedRealSeconds: 0,
    paused: false,
    speedMultiplier: 1,
    finished: false,
    possession: initialPossession,
    ballZone: { line: 2, lane: 1 },
    ballProgress: 25,
    encirclementMeter: 0,
    homeScore: 0,
    awayScore: 0,
    pieces: [...homeBuilt.pieces, ...awayBuilt.pieces],
    homeBench: homeBuilt.bench,
    awayBench: awayBuilt.bench,
    homeSubsUsed: 0,
    awaySubsUsed: 0,
    maxSubs: 3,
    homeBlockTargets: homeBuilt.blockAnchors,
    awayBlockTargets: awayBuilt.blockAnchors,
    homeBlockManual: { DEFESA: false, ALAS: false, MEIO: false, ATAQUE: false },
    shouts: createInitialShouts(),
    awayShoutCooldown: 14,
    zones: [],
    activeChance: null,
    chanceCooldown: 0,
    stats: {
      homePossessionTicks: 1,
      awayPossessionTicks: 1,
      homeChances: 0,
      awayChances: 0,
      homeSteals: 0,
      awaySteals: 0,
      homeGoals: 0,
      awayGoals: 0,
    },
    events: [
      {
        id: 'ev_kickoff',
        minute: 0,
        text: `Apito inicial! ${homeClub.shortName} inicia com a bola em ${homeClub.offensiveFormation}.`,
        type: 'INFO',
      },
    ],
  };

  initial.zones = computeZoneStates(initial);
  return initial;
}

export function isPlayerAllowedInZone(player: Player, target: ZoneCoord): boolean {
  if (!player.ability) return false;
  const info = SPECIAL_ABILITIES[player.ability];
  return info.allowedLines.includes(target.line) && info.allowedLanes.includes(target.lane);
}

/**
 * Commands a single piece to move to a new target zone, applying travel time and stamina drain.
 */
function redirectPiece(piece: MatchPiece, newTarget: ZoneCoord, pressingBoost: boolean, manual: boolean): MatchPiece {
  if (zonesEqual(piece.targetZone, newTarget)) {
    return { ...piece, manualOverride: manual ? true : piece.manualOverride };
  }
  const effectiveOrigin = piece.transitProgress >= 0.5 ? piece.targetZone : piece.currentZone;
  const dist = manhattanDistance(effectiveOrigin, newTarget);
  if (dist === 0) {
    return {
      ...piece,
      currentZone: { ...newTarget },
      targetZone: { ...newTarget },
      transitProgress: 1,
      transitDuration: 0,
      transitRemaining: 0,
      manualOverride: manual,
    };
  }

  const duration = computeTravelDuration(piece.player, piece.stamina, dist, pressingBoost);
  const drain = computeTransitionStaminaCost(piece.player, dist, pressingBoost);

  return {
    ...piece,
    originZone: { ...effectiveOrigin },
    currentZone: { ...effectiveOrigin },
    targetZone: { ...newTarget },
    transitProgress: 0,
    transitDuration: duration,
    transitRemaining: duration,
    stamina: Math.max(12, Number((piece.stamina - drain).toFixed(1))),
    manualOverride: manual,
  };
}

/**
 * Transitions all non-pinned pieces of a side to match the new possession formation.
 */
function applyFormationTransition(state: MatchState, side: Side, resetManual = true): MatchState {
  const defId = side === 'HOME' ? state.homeDefFormation : state.awayDefFormation;
  const offId = side === 'HOME' ? state.homeOffFormation : state.awayOffFormation;
  const pressing = side === 'HOME' && state.shouts.PRESSAO_POS_PERDA.activeRemaining > 0;

  const { blockAnchors, slotTargets } = getFormationTargetsForSide(side, state.possession, defId, offId);
  const counters: Record<TacticalBlockId, number> = { DEFESA: 0, ALAS: 0, MEIO: 0, ATAQUE: 0 };

  const pieces = state.pieces.map((p) => {
    if (p.side !== side || p.block === 'GOLEIRO') return p;
    if (!resetManual && p.manualOverride) return p;

    const slots = slotTargets[p.block];
    const idx = counters[p.block]++;
    const target = slots.length > 0 ? slots[idx % slots.length] : blockAnchors[p.block];
    return redirectPiece(p, target, pressing, false);
  });

  return {
    ...state,
    pieces,
    homeBlockTargets: side === 'HOME' ? blockAnchors : state.homeBlockTargets,
    awayBlockTargets: side === 'AWAY' ? blockAnchors : state.awayBlockTargets,
    homeBlockManual:
      side === 'HOME' && resetManual
        ? { DEFESA: false, ALAS: false, MEIO: false, ATAQUE: false }
        : state.homeBlockManual,
  };
}

/**
 * Human command: drag an entire tactical block (DEFESA, ALAS, MEIO, ATAQUE) to a target zone.
 * Works both live and while tactically paused!
 */
export function commandMoveBlock(state: MatchState, block: TacticalBlockId, destination: ZoneCoord): MatchState {
  const pressing = state.shouts.PRESSAO_POS_PERDA.activeRemaining > 0;
  // Prevent dragging outfield block into GK's own box except DEFESA
  const clampedLine = (block === 'DEFESA' ? destination.line : Math.max(1, destination.line)) as 0 | 1 | 2 | 3;
  const anchor: ZoneCoord = { line: clampedLine, lane: destination.lane };

  const blockPieces = state.pieces.filter((p) => p.side === 'HOME' && p.block === block);
  let idx = 0;

  const pieces = state.pieces.map((p) => {
    if (p.side !== 'HOME' || p.block !== block) return p;
    // Spread ALAS nicely or compact around anchor lane so block feels cohesive
    let target: ZoneCoord = { ...anchor };
    if (block === 'ALAS' && blockPieces.length >= 2) {
      target = {
        line: anchor.line,
        lane: idx === 0 ? anchor.lane : ((anchor.lane === 0 ? 2 : anchor.lane === 2 ? 0 : 2) as 0 | 1 | 2),
      };
    } else if (blockPieces.length >= 3 && idx === 2) {
      // One support piece stays slightly adjacent if dragging a big midfield block
      const adjLane = (anchor.lane === 1 ? 0 : 1) as 0 | 1 | 2;
      target = { line: anchor.line, lane: adjLane };
    }
    idx++;
    return redirectPiece(p, target, pressing, true);
  });

  const nextState: MatchState = {
    ...state,
    pieces,
    homeBlockTargets: { ...state.homeBlockTargets, [block]: anchor },
    homeBlockManual: { ...state.homeBlockManual, [block]: true },
    events: prependEvent(state.events, {
      id: `ev_blk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      minute: Math.floor(state.clockMinutes),
      text: `Bloco ${block} deslocado para ${LINE_LABELS[anchor.line]} (${LANE_LABELS[anchor.lane]}).`,
      type: 'INFO',
    }),
  };

  nextState.zones = computeZoneStates(nextState);
  return nextState;
}

/**
 * Human command: drag a special-ability star player individually to a specific zone.
 */
export function commandMoveStarPlayer(state: MatchState, playerId: string, destination: ZoneCoord): MatchState {
  const piece = state.pieces.find((p) => p.side === 'HOME' && p.playerId === playerId);
  if (!piece || !piece.player.ability) return state;
  if (!isPlayerAllowedInZone(piece.player, destination)) return state;

  const pressing = state.shouts.PRESSAO_POS_PERDA.activeRemaining > 0;
  const pieces = state.pieces.map((p) =>
    p.playerId === playerId && p.side === 'HOME' ? redirectPiece(p, destination, pressing, true) : p
  );

  const abilityName = SPECIAL_ABILITIES[piece.player.ability].shortLabel;
  const nextState: MatchState = {
    ...state,
    pieces,
    events: prependEvent(state.events, {
      id: `ev_star_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      minute: Math.floor(state.clockMinutes),
      text: `${piece.player.shortName} (${abilityName}) destacado para ${LINE_LABELS[destination.line]} · ${LANE_LABELS[destination.lane]}.`,
      type: 'INFO',
    }),
  };
  nextState.zones = computeZoneStates(nextState);
  return nextState;
}

/**
 * Triggers one of the 3 Sideline Shouts on cooldown.
 */
export function triggerShout(state: MatchState, shoutId: ShoutId, rng: () => number = Math.random): MatchState {
  const shout = state.shouts[shoutId];
  if (!shout || shout.cooldownRemaining > 0 || state.finished) return state;

  const minute = Math.floor(state.clockMinutes);
  let next: MatchState = {
    ...state,
    shouts: {
      ...state.shouts,
      [shoutId]: {
        ...shout,
        cooldownRemaining: shout.maxCooldown,
        activeRemaining: shoutId === 'PRESSAO_POS_PERDA' ? 8 : shoutId === 'LINHA_IMPEDIMENTO' ? 6 : 2,
      },
    },
  };

  if (shoutId === 'INVERSAO') {
    if (next.possession !== 'HOME') {
      // Refund cooldown if clicked without ball
      return state;
    }
    const oppositeLane = (next.ballZone.lane === 0 ? 2 : next.ballZone.lane === 2 ? 0 : rng() < 0.5 ? 0 : 2) as 0 | 1 | 2;
    const targetLine = Math.min(3, Math.max(1, next.ballZone.line + (next.ballZone.line < 3 ? 1 : 0))) as 0 | 1 | 2 | 3;
    const newBallZone: ZoneCoord = { line: targetLine, lane: oppositeLane };

    // Ensure at least one home outfielder sprints into the target flank
    const hasTeammate = next.pieces.some(
      (p) => p.side === 'HOME' && zonesEqual(p.targetZone, newBallZone)
    );
    let updatedPieces = next.pieces;
    if (!hasTeammate) {
      const candidate = next.pieces.find((p) => p.side === 'HOME' && (p.block === 'ALAS' || p.block === 'ATAQUE'));
      if (candidate) {
        updatedPieces = next.pieces.map((p) =>
          p.playerId === candidate.playerId ? redirectPiece(p, newBallZone, true, true) : p
        );
      }
    }

    next = {
      ...next,
      pieces: updatedPieces,
      ballZone: newBallZone,
      ballProgress: Math.min(85, next.ballProgress + 28),
      encirclementMeter: 0,
      events: prependEvent(next.events, {
        id: `ev_sh_${Date.now()}`,
        minute,
        text: `GRITO: Inversão de Bola! Jogo virado para ${LINE_LABELS[newBallZone.line]} (${LANE_LABELS[oppositeLane]}).`,
        type: 'SHOUT',
      }),
    };
  } else if (shoutId === 'PRESSAO_POS_PERDA') {
    // Boosts active encirclement & speeds up in-transit pieces at high stamina cost
    const pieces = next.pieces.map((p) => {
      if (p.side !== 'HOME' || p.block === 'GOLEIRO') return p;
      return {
        ...p,
        stamina: Math.max(15, Number((p.stamina - 7.5).toFixed(1))),
        transitRemaining: Number((p.transitRemaining * 0.72).toFixed(2)),
      };
    });
    next = {
      ...next,
      pieces,
      encirclementMeter: next.possession === 'AWAY' ? Math.min(95, next.encirclementMeter + 26) : next.encirclementMeter,
      events: prependEvent(next.events, {
        id: `ev_sh_${Date.now()}`,
        minute,
        text: 'GRITO: Pressão Pós-Perda! Time avança o cerco em alta intensidade (-fôlego).',
        type: 'SHOUT',
      }),
    };
  } else if (shoutId === 'LINHA_IMPEDIMENTO') {
    if (next.possession === 'HOME') return state;
    // Push home defense forward 1 line
    const pieces = next.pieces.map((p) => {
      if (p.side !== 'HOME' || p.block !== 'DEFESA') return p;
      const pushLine = Math.min(2, p.currentZone.line + 1) as 0 | 1 | 2 | 3;
      return redirectPiece(p, { line: pushLine, lane: p.currentZone.lane }, true, true);
    });

    // High-risk/high-reward resolution when rival is attacking in lines 0-1
    const inDangerZone = next.ballZone.line <= 1;
    if (inDangerZone) {
      const homeDefAvg = averageAttr(
        pieces.filter((p) => p.side === 'HOME' && p.block === 'DEFESA'),
        'defesa'
      );
      const awayAttAvg = averageAttr(
        pieces.filter((p) => p.side === 'AWAY' && p.block === 'ATAQUE'),
        'velocidade'
      );
      const trapSuccessProb = Math.min(0.78, Math.max(0.45, 0.62 + (homeDefAvg - awayAttAvg) * 0.008));

      if (rng() < trapSuccessProb) {
        // Offside trap succeeds! Immediate turnover!
        next = {
          ...next,
          pieces,
          possession: 'HOME',
          ballProgress: 20,
          encirclementMeter: 0,
          stats: { ...next.stats, homeSteals: next.stats.homeSteals + 1 },
          events: prependEvent(next.events, {
            id: `ev_sh_${Date.now()}`,
            minute,
            text: 'GRITO: Linha de Impedimento perfeita! Ataque rival travado e posse recuperada!',
            type: 'STEAL',
          }),
        };
        next = applyFormationTransition(next, 'HOME', true);
        next = applyFormationTransition(next, 'AWAY', true);
      } else {
        // Trap fails -> instant Clear Chance 1x1 against GK!
        next = {
          ...next,
          pieces,
          events: prependEvent(next.events, {
            id: `ev_sh_${Date.now()}`,
            minute,
            text: 'GRITO: Linha de Impedimento falhou! Atacante rival sai nas costas em 1×1!',
            type: 'SHOUT',
          }),
        };
        next = resolveClearChance(next, 'AWAY', 'FALHA_IMPEDIMENTO', rng);
      }
    } else {
      next = {
        ...next,
        pieces,
        events: prependEvent(next.events, {
          id: `ev_sh_${Date.now()}`,
          minute,
          text: 'GRITO: Linha de Impedimento armada — defesa sobe para encurtar o campo.',
          type: 'SHOUT',
        }),
      };
    }
  }

  next.zones = computeZoneStates(next);
  return next;
}

/**
 * Performs one of up to 3 substitutions for the human team.
 */
export function makeSubstitution(state: MatchState, outPlayerId: string, inPlayerId: string): MatchState {
  if (state.homeSubsUsed >= state.maxSubs || state.finished) return state;
  const outPiece = state.pieces.find((p) => p.side === 'HOME' && p.playerId === outPlayerId);
  const inPlayer = state.homeBench.find((p) => p.id === inPlayerId);
  if (!outPiece || !inPlayer) return state;

  const newPiece: MatchPiece = {
    ...outPiece,
    playerId: inPlayer.id,
    player: inPlayer,
    block: outPiece.block === 'GOLEIRO' ? 'GOLEIRO' : assignBlockForPlayer(inPlayer) === 'GOLEIRO' ? outPiece.block : assignBlockForPlayer(inPlayer),
    stamina: Math.max(60, inPlayer.stamina),
    transitProgress: 1,
    transitDuration: 0,
    transitRemaining: 0,
    manualOverride: false,
  };

  const pieces = state.pieces.map((p) => (p.side === 'HOME' && p.playerId === outPlayerId ? newPiece : p));
  const homeBench = state.homeBench.filter((p) => p.id !== inPlayerId);

  const next: MatchState = {
    ...state,
    pieces,
    homeBench,
    homeSubsUsed: state.homeSubsUsed + 1,
    events: prependEvent(state.events, {
      id: `ev_sub_${Date.now()}`,
      minute: Math.floor(state.clockMinutes),
      text: `Substituição (${state.homeSubsUsed + 1}/3): Sai ${outPiece.player.shortName}, entra ${inPlayer.shortName} (Fôlego ${Math.round(newPiece.stamina)}%).`,
      type: 'SUB',
    }),
  };

  next.zones = computeZoneStates(next);
  return next;
}

function averageAttr(pieces: MatchPiece[], attr: keyof Player['attributes']): number {
  if (pieces.length === 0) return 55;
  const sum = pieces.reduce((acc, p) => {
    const fatigueMult = p.stamina >= 50 ? 1 : 0.72 + (p.stamina / 50) * 0.28;
    return acc + p.player.attributes[attr] * fatigueMult;
  }, 0);
  return sum / pieces.length;
}

function pieceEffectivePower(piece: MatchPiece, attacking: boolean): number {
  const a = piece.player.attributes;
  const fatigueMult = piece.stamina >= 50 ? 1.0 : 0.68 + (piece.stamina / 50) * 0.32;
  const transitPenalty = piece.transitProgress < 1 ? 0.45 : 1.0; // Pieces still traveling contribute less
  const core = attacking
    ? a.tecnica * 0.42 + a.visao * 0.28 + a.velocidade * 0.18 + a.fisico * 0.12
    : a.defesa * 0.45 + a.fisico * 0.25 + a.velocidade * 0.2 + a.visao * 0.1;
  return core * fatigueMult * transitPenalty;
}

/**
 * Calculates tactical state of all 12 zones (pressure, encirclement, open space, heavy zones).
 */
export function computeZoneStates(state: MatchState): ZoneState[] {
  const zones: ZoneState[] = [];

  for (let line = 0; line < 4; line++) {
    for (let lane = 0; lane < 3; lane++) {
      const coord: ZoneCoord = { line: line as 0 | 1 | 2 | 3, lane: lane as 0 | 1 | 2 };
      const homeHere = state.pieces.filter(
        (p) => p.side === 'HOME' && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, coord)
      );
      const awayHere = state.pieces.filter(
        (p) => p.side === 'AWAY' && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, coord)
      );

      const homePower = homeHere.reduce((s, p) => s + pieceEffectivePower(p, state.possession === 'HOME'), 0);
      const awayPower = awayHere.reduce((s, p) => s + pieceEffectivePower(p, state.possession === 'AWAY'), 0);

      const rawDiff = homePower - awayPower;
      const pressure = Math.max(-100, Math.min(100, Math.round(rawDiff * 0.55)));

      const isBallHere = zonesEqual(state.ballZone, coord);
      const isAdj = isAdjacentZone(state.ballZone, coord);

      // Compute encirclement bonus if ball is in this zone
      let encirclementBonus = 0;
      if (isBallHere) {
        const defendingSide: Side = state.possession === 'HOME' ? 'AWAY' : 'HOME';
        const defendersInZone = defendingSide === 'HOME' ? homeHere.length : awayHere.length;
        const adjacentDefenders = state.pieces.filter(
          (p) =>
            p.side === defendingSide &&
            p.block !== 'GOLEIRO' &&
            p.transitProgress >= 0.8 &&
            isAdjacentZone(p.currentZone, coord)
        ).length;
        // 1 piece in ball zone contains + adjacent pieces close pass lanes!
        if (defendersInZone >= 1) {
          encirclementBonus = Math.min(100, defendersInZone * 26 + adjacentDefenders * 18);
        } else {
          encirclementBonus = Math.min(35, adjacentDefenders * 10);
        }
      }

      const humanHasBall = state.possession === 'HOME';
      const isOpenSpace = humanHasBall && awayHere.length === 0 && line >= 1;
      const isHeavyZone = humanHasBall && awayHere.length >= 2 && awayHere.length > homeHere.length;
      const isRedPressure = !humanHasBall && (isBallHere || (awayHere.length >= 2 && line <= 2));

      zones.push({
        line: coord.line,
        lane: coord.lane,
        homeCount: homeHere.length,
        awayCount: awayHere.length,
        pressure,
        encirclementBonus,
        isOpenSpace,
        isHeavyZone,
        isRedPressure,
        isAdjacentToBall: isAdj,
      });
    }
  }

  return zones;
}

/**
 * Resolves a Clear Chance on the final line using attacker vs GK/defender attributes + territorial bonus.
 */
export function resolveClearChance(
  state: MatchState,
  attackingSide: Side,
  reason: ClearChanceEvent['triggerReason'],
  rng: () => number = Math.random
): MatchState {
  const defendingSide: Side = attackingSide === 'HOME' ? 'AWAY' : 'HOME';
  const boxZone = state.ballZone;

  const attackersInZone = state.pieces
    .filter((p) => p.side === attackingSide && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, boxZone))
    .sort((a, b) => b.player.attributes.finalizacao - a.player.attributes.finalizacao);

  const fallbackAttacker = state.pieces
    .filter((p) => p.side === attackingSide && p.block !== 'GOLEIRO')
    .sort((a, b) => b.player.attributes.finalizacao - a.player.attributes.finalizacao)[0];

  const shooter = attackersInZone[0] ?? fallbackAttacker;
  const goalkeeper = state.pieces.find((p) => p.side === defendingSide && p.block === 'GOLEIRO');
  const defendersInZone = state.pieces.filter(
    (p) => p.side === defendingSide && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, boxZone)
  );

  const shooterFatigue = shooter ? (shooter.stamina >= 50 ? 1 : 0.72 + (shooter.stamina / 50) * 0.28) : 1;
  const territorialBonus =
    reason === 'FALHA_IMPEDIMENTO'
      ? 22
      : reason === 'SUPERIORIDADE'
        ? Math.min(20, (attackersInZone.length - defendersInZone.length) * 11)
        : 10;

  const attackPower = Math.round(
    ((shooter?.player.attributes.finalizacao ?? 65) * 0.62 + (shooter?.player.attributes.tecnica ?? 65) * 0.38) *
      shooterFatigue +
      territorialBonus
  );

  const gkDefense = goalkeeper ? goalkeeper.player.attributes.defesa : 60;
  const defenderSupport =
    defendersInZone.length > 0 ? averageAttr(defendersInZone, 'defesa') * 0.35 * defendersInZone.length : 0;
  const defensePower = Math.round(gkDefense * 0.78 + defenderSupport);

  // Convert power delta to realistic football conversion rate (18% .. 68%)
  const diff = attackPower - defensePower;
  const goalProb = Math.min(0.68, Math.max(0.18, 0.34 + diff * 0.0085));
  const roll = rng();

  let outcome: ClearChanceEvent['outcome'] = 'DEFESA';
  if (roll < goalProb) outcome = 'GOL';
  else if (roll < goalProb + 0.14) outcome = 'TRAVE';
  else if (defendersInZone.length > 0 && roll < goalProb + 0.32) outcome = 'BLOQUEIO';
  else outcome = 'DEFESA';

  const minute = Math.floor(state.clockMinutes);
  const chanceEvent: ClearChanceEvent = {
    id: `ch_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    minute,
    attackingSide,
    zone: { ...boxZone },
    shooterName: shooter?.player.shortName ?? 'Atacante',
    goalkeeperName: goalkeeper?.player.shortName ?? 'Goleiro',
    triggerReason: reason,
    outcome,
    attackPower,
    defensePower,
    remainingDisplayTime: 3.4,
  };

  const isGoal = outcome === 'GOL';
  const nextHomeScore = state.homeScore + (isGoal && attackingSide === 'HOME' ? 1 : 0);
  const nextAwayScore = state.awayScore + (isGoal && attackingSide === 'AWAY' ? 1 : 0);

  const reasonText =
    reason === 'SUPERIORIDADE'
      ? 'superioridade numérica'
      : reason === 'FALHA_IMPEDIMENTO'
        ? 'infiltração nas costas da linha'
        : '1×1 limpo';

  const outcomeText =
    outcome === 'GOL'
      ? `GOL! ${chanceEvent.shooterName} converte após ${reasonText}!`
      : outcome === 'TRAVE'
        ? `NA TRAVE! ${chanceEvent.shooterName} carimba o poste em ${reasonText}!`
        : outcome === 'BLOQUEIO'
          ? `BLOQUEADO! Zaga corta finalização de ${chanceEvent.shooterName}.`
          : `DEFESAÇA! ${chanceEvent.goalkeeperName} salva chute de ${chanceEvent.shooterName}!`;

  // After chance, possession flips to defending side (kickoff if goal, goal-kick if saved)
  const nextPossession: Side = defendingSide;
  const restartZone: ZoneCoord = isGoal
    ? { line: 2, lane: 1 }
    : defendingSide === 'HOME'
      ? { line: 1, lane: 1 }
      : { line: 2, lane: 1 };

  let updated: MatchState = {
    ...state,
    homeScore: nextHomeScore,
    awayScore: nextAwayScore,
    possession: nextPossession,
    ballZone: restartZone,
    ballProgress: 15,
    encirclementMeter: 0,
    activeChance: chanceEvent,
    chanceCooldown: 5.5,
    stats: {
      ...state.stats,
      homeChances: state.stats.homeChances + (attackingSide === 'HOME' ? 1 : 0),
      awayChances: state.stats.awayChances + (attackingSide === 'AWAY' ? 1 : 0),
      homeGoals: nextHomeScore,
      awayGoals: nextAwayScore,
    },
    events: prependEvent(state.events, {
      id: chanceEvent.id,
      minute,
      text: outcomeText,
      type: isGoal ? 'GOAL' : 'CHANCE',
    }),
  };

  updated = applyFormationTransition(updated, 'HOME', true);
  updated = applyFormationTransition(updated, 'AWAY', true);
  updated.zones = computeZoneStates(updated);
  return updated;
}

/**
 * AI opponent tactical adjustments: shifts toward ball lane when defending,
 * or exploits open flank when attacking (short-blanket punishment!).
 */
function runAwayAiTactics(state: MatchState, dt: number, rng: () => number): MatchState {
  const nextCooldown = Math.max(0, state.awayShoutCooldown - dt);
  if (nextCooldown > 0) {
    return { ...state, awayShoutCooldown: nextCooldown };
  }

  let pieces = state.pieces;
  if (state.possession === 'AWAY') {
    // Look for an open flank ahead of the ball (short-blanket dilemma!)
    const targetLine = Math.max(0, state.ballZone.line - 1) as 0 | 1 | 2 | 3;
    const candidateLanes: (0 | 1 | 2)[] = [0, 1, 2];
    let bestLane = state.ballZone.lane;
    let lowestHome = 99;
    for (const lane of candidateLanes) {
      const homeCount = pieces.filter(
        (p) => p.side === 'HOME' && p.block !== 'GOLEIRO' && p.currentZone.line === targetLine && p.currentZone.lane === lane
      ).length;
      if (homeCount < lowestHome) {
        lowestHome = homeCount;
        bestLane = lane;
      }
    }

    // Move an AWAY attacker/wing into that exposed lane
    const runner = pieces.find((p) => p.side === 'AWAY' && (p.block === 'ATAQUE' || p.block === 'ALAS'));
    if (runner) {
      pieces = pieces.map((p) =>
        p.playerId === runner.playerId ? redirectPiece(p, { line: targetLine, lane: bestLane }, false, false) : p
      );
    }
  } else {
    // Defending: shift AWAY midfield block toward ball lane to build a trap
    const ballLane = state.ballZone.lane;
    const midLine = Math.min(3, Math.max(1, state.ballZone.line)) as 0 | 1 | 2 | 3;
    let moved = 0;
    pieces = pieces.map((p) => {
      if (p.side === 'AWAY' && p.block === 'MEIO' && moved < 2) {
        moved++;
        return redirectPiece(p, { line: midLine, lane: ballLane }, false, false);
      }
      return p;
    });
  }

  return {
    ...state,
    pieces,
    awayShoutCooldown: 4.5 + rng() * 3.5,
  };
}

/**
 * Advances the 12-zone territorial match by `rawDt` real seconds (clamped <= 0.1s).
 */
export function stepMatch(state: MatchState, rawDt: number, rng: () => number = Math.random): MatchState {
  if (state.paused || state.finished) return state;

  const clampedDt = Math.min(0.1, Math.max(0, rawDt));
  const simDt = clampedDt * state.speedMultiplier;

  let next: MatchState = {
    ...state,
    elapsedRealSeconds: state.elapsedRealSeconds + simDt,
    clockMinutes: Math.min(90, state.clockMinutes + simDt * MATCH_MINUTES_PER_REAL_SECOND),
    chanceCooldown: Math.max(0, state.chanceCooldown - simDt),
    activeChance:
      state.activeChance && state.activeChance.remainingDisplayTime - clampedDt > 0
        ? { ...state.activeChance, remainingDisplayTime: state.activeChance.remainingDisplayTime - clampedDt }
        : null,
  };

  // Tick shout cooldowns & active timers
  const nextShouts = { ...next.shouts };
  for (const key of Object.keys(nextShouts) as ShoutId[]) {
    const s = nextShouts[key];
    nextShouts[key] = {
      ...s,
      cooldownRemaining: Math.max(0, Number((s.cooldownRemaining - simDt).toFixed(2))),
      activeRemaining: Math.max(0, Number((s.activeRemaining - simDt).toFixed(2))),
    };
  }
  next.shouts = nextShouts;

  // Update piece transit progress and passive stamina drift/recovery
  const homePressActive = next.shouts.PRESSAO_POS_PERDA.activeRemaining > 0;
  next.pieces = next.pieces.map((p) => {
    let transitProgress = p.transitProgress;
    let transitRemaining = p.transitRemaining;
    let currentZone = p.currentZone;
    let stamina = p.stamina;

    if (transitProgress < 1 && p.transitDuration > 0) {
      transitRemaining = Math.max(0, transitRemaining - simDt);
      transitProgress = Math.min(1, 1 - transitRemaining / p.transitDuration);
      if (transitProgress >= 1) {
        currentZone = { ...p.targetZone };
        transitRemaining = 0;
      }
    } else if (p.block !== 'GOLEIRO') {
      // Gentle fatigue drain during active play (slower if high fisico)
      const idleDrain = (0.14 - (p.player.attributes.fisico / 100) * 0.08) * simDt * (homePressActive && p.side === 'HOME' ? 2.2 : 1);
      stamina = Math.max(12, stamina - idleDrain);
    }

    return {
      ...p,
      currentZone,
      transitProgress,
      transitRemaining: Number(transitRemaining.toFixed(2)),
      stamina: Number(stamina.toFixed(2)),
    };
  });

  // Update possession stats
  next.stats = {
    ...next.stats,
    homePossessionTicks: next.stats.homePossessionTicks + (next.possession === 'HOME' ? simDt : 0),
    awayPossessionTicks: next.stats.awayPossessionTicks + (next.possession === 'AWAY' ? simDt : 0),
  };

  // Run AI tactical shifts
  next = runAwayAiTactics(next, simDt, rng);

  // Recompute 12 zone states
  next.zones = computeZoneStates(next);

  // Resolve ball zone territorial duel
  const attackingSide = next.possession;
  const defendingSide: Side = attackingSide === 'HOME' ? 'AWAY' : 'HOME';
  const ballZoneState = next.zones.find((z) => z.line === next.ballZone.line && z.lane === next.ballZone.lane);

  const attackersInBallZone = next.pieces.filter(
    (p) => p.side === attackingSide && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, next.ballZone)
  );
  const defendersInBallZone = next.pieces.filter(
    (p) => p.side === defendingSide && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, next.ballZone)
  );

  const atkTech = averageAttr(attackersInBallZone, 'tecnica');
  const atkVision = averageAttr(attackersInBallZone, 'visao');
  const defRating = averageAttr(defendersInBallZone, 'defesa');

  const encirclementBonus = ballZoneState?.encirclementBonus ?? 0;
  const pressMultiplier = defendingSide === 'HOME' && homePressActive ? 1.55 : 1.0;

  // Defending pressure builds encirclementMeter -> steal!
  const defensePush =
    ((defendersInBallZone.length * 14 + encirclementBonus * 0.48 + (defRating - atkTech) * 0.18) *
      pressMultiplier -
      attackersInBallZone.length * 6.5) *
    simDt;

  const nextEncirclement = Math.max(0, Math.min(100, next.encirclementMeter + defensePush));
  next.encirclementMeter = Number(nextEncirclement.toFixed(1));

  // Attacking progression builds ballProgress -> advance zone or trigger Clear Chance
  const atkPresenceBonus = attackersInBallZone.length > 0 ? 15 + attackersInBallZone.length * 8 : 6;
  const defenderDrag = defendersInBallZone.length * 8.5 + encirclementBonus * 0.16;
  const progressDelta = (atkPresenceBonus + (atkTech - 60) * 0.25 - defenderDrag) * simDt;
  next.ballProgress = Math.max(0, Math.min(100, next.ballProgress + progressDelta));

  // Check for defensive STEAL (Desarme via Cerco)
  if (next.encirclementMeter >= 100) {
    const minute = Math.floor(next.clockMinutes);
    const stealerName = defendersInBallZone[0]?.player.shortName ?? (defendingSide === 'HOME' ? 'Seu time' : next.awayClubName);
    next = {
      ...next,
      possession: defendingSide,
      ballProgress: 22,
      encirclementMeter: 0,
      stats: {
        ...next.stats,
        homeSteals: next.stats.homeSteals + (defendingSide === 'HOME' ? 1 : 0),
        awaySteals: next.stats.awaySteals + (defendingSide === 'AWAY' ? 1 : 0),
      },
      events: prependEvent(next.events, {
        id: `ev_stl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        minute,
        text: `Desarme por cerco! ${stealerName} recupera a posse em ${LINE_LABELS[next.ballZone.line]} (${LANE_LABELS[next.ballZone.lane]}).`,
        type: 'STEAL',
      }),
    };
    next = applyFormationTransition(next, 'HOME', true);
    next = applyFormationTransition(next, 'AWAY', true);
    next.zones = computeZoneStates(next);
  } else if (next.ballProgress >= 100) {
    // Attacking progression succeeds! Check if on final line -> Clear Chance, else advance into best open space
    const isFinalLine = (attackingSide === 'HOME' && next.ballZone.line === 3) || (attackingSide === 'AWAY' && next.ballZone.line === 0);

    if (isFinalLine && next.chanceCooldown <= 0) {
      const atkCount = attackersInBallZone.length;
      const defCount = defendersInBallZone.length;

      if (atkCount > defCount) {
        next = resolveClearChance(next, attackingSide, 'SUPERIORIDADE', rng);
      } else if (atkCount >= 1 && defCount <= 1) {
        // 1x1 limpo!
        next = resolveClearChance(next, attackingSide, 'UM_CONTRA_UM', rng);
      } else {
        // Crowded box: recycle ball laterally to open space or lose possession under pressure
        const altLanes = ([0, 1, 2] as const).filter((l) => l !== next.ballZone.lane);
        const bestAlt = altLanes[Math.floor(rng() * altLanes.length)];
        next.ballZone = { line: next.ballZone.line, lane: bestAlt };
        next.ballProgress = 35;
        next.encirclementMeter = Math.max(0, next.encirclementMeter - 18);
      }
    } else {
      // Advance ball toward rival goal: evaluate adjacent zones + long switch if high Vision!
      const forwardDir = attackingSide === 'HOME' ? 1 : -1;
      const nextLine = Math.max(0, Math.min(3, next.ballZone.line + forwardDir)) as 0 | 1 | 2 | 3;

      const candidateZones: ZoneCoord[] = [
        { line: nextLine, lane: next.ballZone.lane },
      ];
      if (next.ballZone.lane > 0) candidateZones.push({ line: nextLine, lane: (next.ballZone.lane - 1) as 0 | 1 | 2 });
      if (next.ballZone.lane < 2) candidateZones.push({ line: nextLine, lane: (next.ballZone.lane + 1) as 0 | 1 | 2 });

      // High Vision (>= 78) unlocks long switch skipping a lane straight to an open flank!
      if (atkVision >= 78) {
        const farLane = next.ballZone.lane === 0 ? 2 : next.ballZone.lane === 2 ? 0 : null;
        if (farLane !== null) {
          candidateZones.push({ line: nextLine, lane: farLane as 0 | 1 | 2 });
        }
      }

      // Score each candidate: reward teammates + penalize rival markers (Caça ao Espaço!)
      let bestTarget = candidateZones[0];
      let bestScore = -999;

      for (const cz of candidateZones) {
        const mates = next.pieces.filter(
          (p) => p.side === attackingSide && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, cz)
        ).length;
        const rivals = next.pieces.filter(
          (p) => p.side === defendingSide && p.block !== 'GOLEIRO' && zonesEqual(p.currentZone, cz)
        ).length;
        const score = mates * 16 - rivals * 14 + (rivals === 0 ? 12 : 0) + rng() * 6;
        if (score > bestScore) {
          bestScore = score;
          bestTarget = cz;
        }
      }

      next.ballZone = bestTarget;
      next.ballProgress = 18;
      next.encirclementMeter = Math.max(0, next.encirclementMeter - 35);
      next.zones = computeZoneStates(next);
    }
  }

  // Full-time check
  if (next.clockMinutes >= 90) {
    next.clockMinutes = 90;
    next.finished = true;
    next.paused = true;
    next.events = prependEvent(next.events, {
      id: 'ev_fulltime',
      minute: 90,
      text: `Fim de jogo! ${next.homeClubName} ${next.homeScore} × ${next.awayScore} ${next.awayClubName}.`,
      type: 'INFO',
    });
  }

  return next;
}

/**
 * Fast-simulates an entire 90-minute match headlessly using the exact same 12-zone engine
 * (used for bot-vs-bot cup fixtures so standings reflect real squad strengths & formations!).
 */
export function simulateFullMatchHeadless(
  fixtureId: string,
  homeClub: Club,
  awayClub: Club,
  rng: () => number = Math.random
): MatchState {
  let state = createMatchState(fixtureId, homeClub, awayClub);
  const dt = 0.1;
  let guard = 0;
  while (!state.finished && guard < 2000) {
    state = stepMatch(state, dt, rng);
    guard++;
  }
  return state;
}
