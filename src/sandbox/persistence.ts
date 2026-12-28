import { FORMATION_PRESETS } from './formations';
import { OPPONENT_PROFILES, getOpponentProfile } from './opponents';
import { createSandboxMatch } from './matchSimulation';
import {
  ActiveTeamOrder,
  FormationId,
  LearnedInstruction,
  MatchHistoryEntry,
  RoleDirective,
  SandboxMatchState,
  SandboxPlayer,
  SituationalRule,
  Vec2,
} from './types';

export const CLUB_MEMORY_STORAGE_KEY = 'prancheta12_tactical_memory_v1';

export interface PlayerMemoryEntry {
  role: string;
  tacticalHomePos: Vec2;
  customPositioned: boolean;
  learnedInstructions: LearnedInstruction[];
  situationalRules: SituationalRule[];
}

export interface PersistedClubMemory {
  version: 1;
  matchNumber: number;
  opponentIndex: number;
  homeFormation: FormationId;
  starterNumbers: number[];
  benchNumbers: number[];
  freeKickTakerNumber: number;
  activeTeamOrders: ActiveTeamOrder[];
  roleDirectives: RoleDirective[];
  playerMemory: Record<number, PlayerMemoryEntry>;
  matchHistory: MatchHistoryEntry[];
}

export interface BaseLineupSnapshot {
  starterNumbers: number[];
  benchNumbers: number[];
}

export function extractBaseLineup(state: SandboxMatchState): BaseLineupSnapshot {
  return {
    starterNumbers: state.players.filter((p) => p.side === 'HOME').map((p) => p.number),
    benchNumbers: state.bench.map((p) => p.number),
  };
}

export function extractClubMemory(
  state: SandboxMatchState,
  baseLineup?: BaseLineupSnapshot | null
): PersistedClubMemory {
  const allHomePlayers: SandboxPlayer[] = [
    ...state.players.filter((p) => p.side === 'HOME'),
    ...state.bench,
  ];
  const byNumber = new Map<number, SandboxPlayer>();
  for (const p of allHomePlayers) {
    byNumber.set(p.number, p);
  }

  const playerMemory: Record<number, PlayerMemoryEntry> = {};
  for (const [num, p] of byNumber.entries()) {
    playerMemory[num] = {
      role: p.role,
      tacticalHomePos: { ...p.tacticalHomePos },
      customPositioned: p.customPositioned,
      learnedInstructions: p.learnedInstructions.map((li) => ({
        ...li,
        targetPoint: { ...li.targetPoint },
        relativeOffset: { ...li.relativeOffset },
        situation: {
          ...li.situation,
          ballPos: { ...li.situation.ballPos },
        },
        lastReinforcedSec: -10,
      })),
      situationalRules: p.situationalRules.map((r) => ({
        ...r,
        lastReinforcedSec: -10,
      })),
    };
  }

  const starterNumbers =
    baseLineup && baseLineup.starterNumbers.length === 11
      ? [...baseLineup.starterNumbers]
      : state.players.filter((p) => p.side === 'HOME').map((p) => p.number);

  const benchNumbers =
    baseLineup && baseLineup.benchNumbers.length >= 0 && baseLineup.starterNumbers.length === 11
      ? [...baseLineup.benchNumbers]
      : state.bench.map((p) => p.number);

  return {
    version: 1,
    matchNumber: state.matchNumber,
    opponentIndex: state.opponentIndex,
    homeFormation: state.homeFormation,
    starterNumbers,
    benchNumbers,
    freeKickTakerNumber: state.freeKickTakerNumber,
    activeTeamOrders: state.activeTeamOrders.map((o) => ({ ...o, activatedAtSec: 0 })),
    roleDirectives: state.roleDirectives.map((d) => ({ ...d, activatedAtSec: 0 })),
    playerMemory,
    matchHistory: state.matchHistory.map((h) => ({ ...h })),
  };
}

export function saveClubMemory(memory: PersistedClubMemory): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CLUB_MEMORY_STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // ignore storage quota / privacy errors
  }
}

export function loadClubMemory(): PersistedClubMemory | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(CLUB_MEMORY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedClubMemory>;
    if (
      parsed.version !== 1 ||
      !parsed.homeFormation ||
      !(parsed.homeFormation in FORMATION_PRESETS) ||
      !Array.isArray(parsed.starterNumbers) ||
      parsed.starterNumbers.length !== 11 ||
      !Array.isArray(parsed.benchNumbers)
    ) {
      return null;
    }
    return {
      version: 1,
      matchNumber: typeof parsed.matchNumber === 'number' && parsed.matchNumber >= 1 ? parsed.matchNumber : 1,
      opponentIndex: typeof parsed.opponentIndex === 'number' ? parsed.opponentIndex : 0,
      homeFormation: parsed.homeFormation,
      starterNumbers: parsed.starterNumbers,
      benchNumbers: parsed.benchNumbers,
      freeKickTakerNumber: typeof parsed.freeKickTakerNumber === 'number' ? parsed.freeKickTakerNumber : 10,
      activeTeamOrders: Array.isArray(parsed.activeTeamOrders) ? parsed.activeTeamOrders : [],
      roleDirectives: Array.isArray(parsed.roleDirectives) ? parsed.roleDirectives : [],
      playerMemory: parsed.playerMemory && typeof parsed.playerMemory === 'object' ? parsed.playerMemory : {},
      matchHistory: Array.isArray(parsed.matchHistory) ? parsed.matchHistory : [],
    };
  } catch {
    return null;
  }
}

export function clearClubMemory(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(CLUB_MEMORY_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function createMatchFromMemory(
  memory: PersistedClubMemory,
  opts?: { opponentIndex?: number; matchNumber?: number }
): SandboxMatchState {
  const nextOppIdx = opts?.opponentIndex ?? memory.opponentIndex;
  const fresh = createSandboxMatch(nextOppIdx);

  const pool = new Map<number, SandboxPlayer>();
  for (const p of fresh.players) {
    if (p.side === 'HOME') pool.set(p.number, p);
  }
  for (const b of fresh.bench) {
    pool.set(b.number, b);
  }

  // Fallback seguro caso a lista salva esteja incompleta
  const validStarters = memory.starterNumbers.filter((n) => pool.has(n));
  const useSavedLineup = validStarters.length === 11;

  const hydrateHomePlayer = (basePlayer: SandboxPlayer): SandboxPlayer => {
    const saved = memory.playerMemory[basePlayer.number];
    if (!saved) return basePlayer;
    const pos = saved.tacticalHomePos ? { ...saved.tacticalHomePos } : { ...basePlayer.tacticalHomePos };
    return {
      ...basePlayer,
      role: saved.role || basePlayer.role,
      tacticalHomePos: pos,
      pos: { ...pos },
      customPositioned: Boolean(saved.customPositioned),
      learnedInstructions: (saved.learnedInstructions ?? []).map((li) => ({
        ...li,
        targetPoint: { ...li.targetPoint },
        relativeOffset: { ...li.relativeOffset },
        situation: { ...li.situation, ballPos: { ...li.situation.ballPos } },
        lastReinforcedSec: -10,
      })),
      situationalRules: (saved.situationalRules ?? []).map((r) => ({
        ...r,
        lastReinforcedSec: -10,
      })),
      yellowCards: 0,
      sentOff: false,
      activeOrder: null,
      queuedCommand: null,
      feedbackBadge: null,
      lastCommandDeliveredSec: -10,
      memoryCooldown: 0,
      holdForTargetTimer: 0,
      activeRuleHint: null,
    };
  };

  let homeStarters: SandboxPlayer[];
  let bench: SandboxPlayer[];
  if (useSavedLineup) {
    const starterSet = new Set(memory.starterNumbers);
    homeStarters = memory.starterNumbers.map((num) => hydrateHomePlayer(pool.get(num)!));
    const savedBench = memory.benchNumbers
      .filter((n) => pool.has(n) && !starterSet.has(n))
      .map((num) => hydrateHomePlayer(pool.get(num)!));
    // Garante que qualquer jogador restante da base esteja no banco
    const included = new Set([...starterSet, ...savedBench.map((b) => b.number)]);
    for (const [num, p] of pool.entries()) {
      if (!included.has(num)) savedBench.push(hydrateHomePlayer(p));
    }
    bench = savedBench;
  } else {
    homeStarters = fresh.players.filter((p) => p.side === 'HOME').map(hydrateHomePlayer);
    bench = fresh.bench.map(hydrateHomePlayer);
  }

  const awayPlayers = fresh.players.filter((p) => p.side === 'AWAY');
  const players = [...homeStarters, ...awayPlayers];

  const patternsLearned = homeStarters.reduce((acc, p) => {
    const learnedDrag = p.learnedInstructions.filter((li) => li.status === 'LEARNED').length;
    const learnedRules = p.situationalRules.filter((r) => r.status === 'LEARNED').length;
    return acc + learnedDrag + learnedRules;
  }, 0);

  const carrier =
    homeStarters.find((p) => ['MEI', 'MC', 'SA'].includes(p.role)) ??
    homeStarters.find((p) => p.role !== 'GK') ??
    homeStarters[0];

  const takerExists = homeStarters.some((p) => p.number === memory.freeKickTakerNumber);
  const freeKickTakerNumber = takerExists
    ? memory.freeKickTakerNumber
    : homeStarters
        .filter((p) => p.role !== 'GK')
        .sort((a, b) => b.attributes.freeKick - a.attributes.freeKick)[0]?.number ?? 10;

  return {
    ...fresh,
    matchNumber: opts?.matchNumber ?? memory.matchNumber,
    opponentIndex: ((Math.floor(nextOppIdx) % OPPONENT_PROFILES.length) + OPPONENT_PROFILES.length) % OPPONENT_PROFILES.length,
    opponent: fresh.opponent,
    homeFormation: memory.homeFormation,
    activeTeamOrders: memory.activeTeamOrders.map((o) => ({ ...o, activatedAtSec: 0 })),
    roleDirectives: memory.roleDirectives.map((d) => ({ ...d, activatedAtSec: 0 })),
    matchHistory: memory.matchHistory.map((h) => ({ ...h })),
    freeKickTakerNumber,
    players,
    bench,
    subsUsed: 0,
    ball: {
      ...fresh.ball,
      carrierId: carrier.id,
      pos: { x: carrier.pos.x + 1.25, y: carrier.pos.y },
    },
    stats: {
      ...fresh.stats,
      patternsLearned,
    },
  };
}

export function advanceToNextMatch(
  finishedState: SandboxMatchState,
  baseLineup?: BaseLineupSnapshot | null,
  sameOpponent = false
): SandboxMatchState {
  const memory = extractClubMemory(finishedState, baseLineup);
  const currentOpp = getOpponentProfile(finishedState.opponentIndex);
  const nextHistory: MatchHistoryEntry[] = [
    ...memory.matchHistory,
    {
      matchNumber: finishedState.matchNumber,
      opponentId: currentOpp.id,
      opponentName: currentOpp.name,
      opponentFormation: currentOpp.formation,
      homeScore: finishedState.homeScore,
      awayScore: finishedState.awayScore,
    },
  ];
  const nextOpponentIndex = sameOpponent
    ? finishedState.opponentIndex
    : (finishedState.opponentIndex + 1) % OPPONENT_PROFILES.length;
  const nextMatchNumber = finishedState.matchNumber + 1;

  const updatedMemory: PersistedClubMemory = {
    ...memory,
    matchNumber: nextMatchNumber,
    opponentIndex: nextOpponentIndex,
    matchHistory: nextHistory,
  };
  saveClubMemory(updatedMemory);
  return createMatchFromMemory(updatedMemory, {
    opponentIndex: nextOpponentIndex,
    matchNumber: nextMatchNumber,
  });
}

export function countSavedMemoryItems(state: SandboxMatchState): number {
  const playerPatterns = state.players
    .filter((p) => p.side === 'HOME')
    .reduce((acc, p) => acc + p.learnedInstructions.length + p.situationalRules.length, 0);
  const benchPatterns = state.bench.reduce(
    (acc, p) => acc + p.learnedInstructions.length + p.situationalRules.length,
    0
  );
  return state.activeTeamOrders.length + state.roleDirectives.length + playerPatterns + benchPatterns;
}
