import { createInitialClubs } from '../data/players';
import {
  Club,
  CupCampaign,
  CupFixture,
  MatchState,
  PostMatchReport,
  StandingRow,
} from '../types/game';
import {
  createInitialAuctionState,
  simulateRemainingAuction,
} from './auctionEngine';
import { simulateFullMatchHeadless } from './matchEngine';

const STORAGE_KEY = 'prancheta12_campaign_v1';

/**
 * Generates a 3-round round-robin schedule for 4 clubs (6 matches total, 2 per round).
 */
export function createMiniCupFixtures(clubs: Club[]): CupFixture[] {
  if (clubs.length !== 4) return [];
  const [c0, c1, c2, c3] = clubs; // c0 is human club
  return [
    // Round 1
    { id: 'fix_r1_1', round: 1, homeClubId: c0.id, awayClubId: c1.id, played: false, homeGoals: 0, awayGoals: 0, isHumanMatch: true },
    { id: 'fix_r1_2', round: 1, homeClubId: c2.id, awayClubId: c3.id, played: false, homeGoals: 0, awayGoals: 0, isHumanMatch: false },
    // Round 2
    { id: 'fix_r2_1', round: 2, homeClubId: c0.id, awayClubId: c2.id, played: false, homeGoals: 0, awayGoals: 0, isHumanMatch: true },
    { id: 'fix_r2_2', round: 2, homeClubId: c1.id, awayClubId: c3.id, played: false, homeGoals: 0, awayGoals: 0, isHumanMatch: false },
    // Round 3
    { id: 'fix_r3_1', round: 3, homeClubId: c0.id, awayClubId: c3.id, played: false, homeGoals: 0, awayGoals: 0, isHumanMatch: true },
    { id: 'fix_r3_2', round: 3, homeClubId: c1.id, awayClubId: c2.id, played: false, homeGoals: 0, awayGoals: 0, isHumanMatch: false },
  ];
}

export function computeStandings(clubs: Club[], fixtures: CupFixture[]): StandingRow[] {
  const map = new Map<string, StandingRow>();
  for (const c of clubs) {
    map.set(c.id, {
      clubId: c.id,
      clubName: c.name,
      shortName: c.shortName,
      color: c.primaryColor,
      isHuman: c.isHuman,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDiff: 0,
      points: 0,
    });
  }

  for (const f of fixtures) {
    if (!f.played) continue;
    const home = map.get(f.homeClubId);
    const away = map.get(f.awayClubId);
    if (!home || !away) continue;

    home.played += 1;
    away.played += 1;
    home.goalsFor += f.homeGoals;
    home.goalsAgainst += f.awayGoals;
    away.goalsFor += f.awayGoals;
    away.goalsAgainst += f.homeGoals;

    if (f.homeGoals > f.awayGoals) {
      home.won += 1;
      home.points += 3;
      away.lost += 1;
    } else if (f.awayGoals > f.homeGoals) {
      away.won += 1;
      away.points += 3;
      home.lost += 1;
    } else {
      home.drawn += 1;
      away.drawn += 1;
      home.points += 1;
      away.points += 1;
    }

    home.goalDiff = home.goalsFor - home.goalsAgainst;
    away.goalDiff = away.goalsFor - away.goalsAgainst;
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.won !== a.won) return b.won - a.won;
    if (b.goalDiff !== a.goalDiff) return b.goalDiff - a.goalDiff;
    if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
    return a.clubName.localeCompare(b.clubName);
  });
}

/**
 * Applies post-match accumulated fatigue back onto club rosters,
 * giving bench players recovery (+28%) and starters partial recovery (+20% on end stamina)
 * so rotating the 3 reserves matters across the 3-round Mini-Copa!
 */
export function applyPostMatchFatigue(clubs: Club[], finishedMatch: MatchState): Club[] {
  const staminaMap = new Map<string, number>();
  for (const piece of finishedMatch.pieces) {
    staminaMap.set(piece.playerId, piece.stamina);
  }

  return clubs.map((club) => {
    if (club.id !== finishedMatch.homeClubId && club.id !== finishedMatch.awayClubId) {
      // Clubs in the other match lose moderate stamina on starters too
      return {
        ...club,
        roster: club.roster.map((p) => {
          const isStarter = club.starterIds.includes(p.id);
          const nextStam = isStarter ? Math.max(58, p.stamina - 18) : Math.min(100, p.stamina + 25);
          return { ...p, stamina: Math.round(nextStam) };
        }),
      };
    }

    return {
      ...club,
      roster: club.roster.map((p) => {
        const endMatchStamina = staminaMap.get(p.id);
        if (endMatchStamina !== undefined) {
          // Played in match: recovers 22% before next round, capped at 96%
          return { ...p, stamina: Math.min(96, Math.max(42, Math.round(endMatchStamina + 22))) };
        }
        // Rested on bench: recovers +32% up to 100%
        return { ...p, stamina: Math.min(100, Math.round(p.stamina + 32)) };
      }),
    };
  });
}

export function completeCupRound(
  campaign: CupCampaign,
  finishedHumanMatch: MatchState,
  rng: () => number = Math.random
): CupCampaign {
  const round = campaign.currentRound;
  const otherFixture = campaign.fixtures.find((f) => f.round === round && !f.isHumanMatch);

  let otherHomeGoals = 0;
  let otherAwayGoals = 0;

  if (otherFixture) {
    const hClub = campaign.clubs.find((c) => c.id === otherFixture.homeClubId);
    const aClub = campaign.clubs.find((c) => c.id === otherFixture.awayClubId);
    if (hClub && aClub) {
      const simOther = simulateFullMatchHeadless(otherFixture.id, hClub, aClub, rng);
      otherHomeGoals = simOther.homeScore;
      otherAwayGoals = simOther.awayScore;
    }
  }

  const updatedFixtures = campaign.fixtures.map((f) => {
    if (f.id === finishedHumanMatch.fixtureId) {
      return {
        ...f,
        played: true,
        homeGoals: finishedHumanMatch.homeScore,
        awayGoals: finishedHumanMatch.awayScore,
      };
    }
    if (otherFixture && f.id === otherFixture.id) {
      return {
        ...f,
        played: true,
        homeGoals: otherHomeGoals,
        awayGoals: otherAwayGoals,
      };
    }
    return f;
  });

  const updatedClubs = applyPostMatchFatigue(campaign.clubs, finishedHumanMatch);

  const humanPieces = finishedHumanMatch.pieces.filter((p) => p.side === 'HOME');
  const avgStaminaEnd =
    humanPieces.length > 0
      ? Math.round(humanPieces.reduce((s, p) => s + p.stamina, 0) / humanPieces.length)
      : 70;

  const playedHumanFixture = updatedFixtures.find((f) => f.id === finishedHumanMatch.fixtureId)!;
  const playedOtherFixture = updatedFixtures.find((f) => otherFixture && f.id === otherFixture.id) ?? playedHumanFixture;

  const report: PostMatchReport = {
    round,
    humanFixture: playedHumanFixture,
    otherFixture: playedOtherFixture,
    stats: finishedHumanMatch.stats,
    avgStaminaEnd,
    goalsSummary: finishedHumanMatch.events.filter((e) => e.type === 'GOAL'),
  };

  return {
    ...campaign,
    clubs: updatedClubs,
    fixtures: updatedFixtures,
    lastReport: report,
    phase: 'POST_MATCH',
  };
}

export function createNewCampaign(humanClubName?: string): CupCampaign {
  const clubs = createInitialClubs(humanClubName);
  const auction = createInitialAuctionState();
  const fixtures = createMiniCupFixtures(clubs);

  return {
    phase: 'AUCTION',
    clubs,
    humanClubId: clubs[0].id,
    auction,
    fixtures,
    currentRound: 1,
    lastReport: null,
  };
}

/**
 * Creates a ready-to-play Quick Match campaign by auto-running the full offline auction
 * so players who want to jump straight into the 12-zone pitch have balanced squads with special-trait craques!
 */
export function createQuickMatchCampaign(humanClubName?: string): CupCampaign {
  const base = createNewCampaign(humanClubName);
  const { clubs, auction } = simulateRemainingAuction(base.clubs, base.auction, true);
  return {
    ...base,
    clubs,
    auction,
    phase: 'MATCH',
    isQuickMatch: true,
  };
}

export function saveCampaignToStorage(campaign: CupCampaign): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(campaign));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function loadCampaignFromStorage(): CupCampaign | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CupCampaign;
    if (!parsed || !Array.isArray(parsed.clubs) || parsed.clubs.length !== 4) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearCampaignStorage(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
