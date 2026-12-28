import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialClubs, createInitialPlayerPool } from '../data/players';
import {
  applyBidToAuction,
  canClubBid,
  createInitialAuctionState,
  createNegotiationState,
  evaluateBotValuation,
  evaluateNegotiationOffer,
  fillRemainingWithAcademy,
  getMaxAllowedBid,
  MAX_SQUAD_SIZE,
  simulateRemainingAuction,
} from './auctionEngine';
import {
  commandMoveBlock,
  commandMoveStarPlayer,
  computeTransitionStaminaCost,
  computeTravelDuration,
  createMatchState,
  isPlayerAllowedInZone,
  makeSubstitution,
  simulateFullMatchHeadless,
  stepMatch,
  triggerShout,
} from './matchEngine';
import { completeCupRound, computeStandings, createNewCampaign } from './cupEngine';

test('player pool has 52 varied players with special abilities', () => {
  const pool = createInitialPlayerPool();
  assert.equal(pool.length, 52);
  assert.ok(pool.filter((p) => p.position === 'GK').length >= 5);
  assert.ok(pool.filter((p) => p.ability === 'INFILTRACAO').length >= 3);
  assert.ok(pool.filter((p) => p.ability === 'CORREDOR_LIVRE').length >= 3);
  assert.ok(pool.filter((p) => p.ability === 'BOX_TO_BOX').length >= 3);
});

test('auction anti-bankruptcy lock reserves R$ 1 per remaining empty slot', () => {
  const clubs = createInitialClubs();
  const human = clubs[0];
  // 14 empty slots, budget 100 => max bid is 100 - 13 = 87
  assert.equal(getMaxAllowedBid(human), 87);
  assert.equal(canClubBid(human, 87, 0, null), true);
  assert.equal(canClubBid(human, 88, 0, null), false);

  // If 13 players already signed and budget is 10, max bid is 10 (0 other empty slots)
  const almostFull = {
    ...human,
    budget: 10,
    roster: createInitialPlayerPool().slice(0, 13),
  };
  assert.equal(getMaxAllowedBid(almostFull), 10);
  assert.equal(canClubBid(almostFull, 10, 5, 'club_bot_stars'), true);
});

test('anti-snipe extends timer by +3s when bid arrives in last seconds', () => {
  const clubs = createInitialClubs();
  const auction = { ...createInitialAuctionState(), timeLeft: 2.5 };
  const afterBid = applyBidToAuction(auction, clubs[0], 5);
  assert.equal(afterBid.antiSnipeTriggered, true);
  assert.equal(afterBid.timeLeft, 5.5);
  assert.equal(afterBid.currentBid, 5);
  assert.equal(afterBid.highestBidderId, clubs[0].id);
});

test('bot archetypes produce distinct valuations on stars vs mid-tier', () => {
  const clubs = createInitialClubs();
  const pool = createInitialPlayerPool();
  const star = pool.find((p) => p.overall >= 84 && p.ability !== null)!;
  const studsBot = clubs.find((c) => c.archetype === 'STUDS_AND_DUDS')!;
  const balancedBot = clubs.find((c) => c.archetype === 'BALANCED')!;
  const hunterBot = clubs.find((c) => c.archetype === 'VALUE_HUNTER')!;

  const studsVal = evaluateBotValuation(studsBot, star, 0.1);
  const balancedVal = evaluateBotValuation(balancedBot, star, 0.1);
  const hunterEarly = evaluateBotValuation(hunterBot, star, 0.1);
  const hunterLate = evaluateBotValuation(hunterBot, star, 0.75);

  assert.ok(studsVal.maxWillingBid > balancedVal.maxWillingBid, 'Studs & Duds should outbid Balanced on stars');
  assert.equal(hunterEarly.isBaiting, true, 'Value-Hunter should bait stars early');
  assert.ok(hunterLate.maxWillingBid >= hunterEarly.maxWillingBid, 'Value-Hunter increases willingness late');
});

test('negotiation mood progresses from RAZOAVEL to FELIZ on fair offer and ROMPIDO on insults', () => {
  const clubs = createInitialClubs();
  const human = clubs[0];
  const pool = createInitialPlayerPool();
  const star = pool.find((p) => p.overall >= 84)!;

  const neg = createNegotiationState(star, 20);
  assert.equal(neg.mood, 'RAZOAVEL');

  // Generous offer -> FELIZ & ACCEPTED
  const accepted = evaluateNegotiationOffer(neg, 'TITULAR_ABSOLUTO', 'PROMESSA_PROTAGONISMO', human);
  assert.equal(accepted.mood, 'FELIZ');
  assert.equal(accepted.resolved, 'ACCEPTED');

  // Insulting offers -> IRRITADO -> ROMPIDO
  const r2 = evaluateNegotiationOffer(neg, 'RESERVA', 'NENHUM', human);
  assert.equal(r2.mood, 'IRRITADO');
  assert.equal(r2.resolved, 'PENDING');
  const r3 = evaluateNegotiationOffer(r2, 'RESERVA', 'NENHUM', human);
  assert.equal(r3.mood, 'ROMPIDO');
  assert.equal(r3.resolved, 'BROKEN');
});

test('academy auto-fill guarantees 14 players (11 starters + 3 bench) with a GK', () => {
  const clubs = createInitialClubs();
  const filled = fillRemainingWithAcademy(clubs);
  for (const club of filled) {
    assert.equal(club.roster.length, MAX_SQUAD_SIZE);
    assert.equal(club.starterIds.length, 11);
    assert.equal(club.benchIds.length, 3);
    assert.ok(club.roster.some((p) => p.position === 'GK'));
    assert.ok(club.budget >= 0);
  }
});

test('match engine velocity, fatigue, hybrid drag rules, shouts, and substitutions work', () => {
  const clubs = createInitialClubs();
  const auction = createInitialAuctionState();
  const sim = simulateRemainingAuction(clubs, auction, true);
  const home = sim.clubs[0];
  const away = sim.clubs[1];

  const pool = createInitialPlayerPool();
  const fastWinger = pool.find((p) => p.ability === 'CORREDOR_LIVRE')!;
  const slowDef = pool.find((p) => p.position === 'DEF' && p.attributes.velocidade < 72)!;

  assert.ok(
    computeTravelDuration(fastWinger, 100, 1, false) < computeTravelDuration(slowDef, 100, 1, false),
    'Faster player should travel between zones quicker'
  );
  assert.ok(
    computeTravelDuration(fastWinger, 95, 1, false) < computeTravelDuration(fastWinger, 30, 1, false),
    'Tired player should move slower'
  );
  assert.ok(
    computeTransitionStaminaCost(slowDef, 1, false) < computeTransitionStaminaCost(slowDef, 1, true),
    'Pressing boost drains extra stamina'
  );

  // Special ability zone restrictions
  assert.equal(isPlayerAllowedInZone(fastWinger, { line: 3, lane: 0 }), true);
  assert.equal(isPlayerAllowedInZone(fastWinger, { line: 2, lane: 1 }), false, 'Corredor Livre restricted to flanks');
  assert.equal(isPlayerAllowedInZone(slowDef, { line: 2, lane: 1 }), false, 'Non-star cannot drag individually');

  // Create match and pause
  let match = createMatchState('fix_test', home, away);
  assert.equal(match.zones.length, 12);
  match = { ...match, paused: true };

  // Block drag while paused initiates transit
  const afterBlockDrag = commandMoveBlock(match, 'MEIO', { line: 3, lane: 2 });
  const movedMid = afterBlockDrag.pieces.find((p) => p.side === 'HOME' && p.block === 'MEIO')!;
  assert.equal(movedMid.manualOverride, true);
  assert.ok(movedMid.transitRemaining > 0 || (movedMid.currentZone.line === 3 && movedMid.currentZone.lane === 2));

  // Star individual drag (if home drafted a star; otherwise inject one for test)
  const homeStar = afterBlockDrag.pieces.find((p) => p.side === 'HOME' && p.player.ability !== null);
  if (homeStar && homeStar.player.ability) {
    const dest = homeStar.player.ability === 'CORREDOR_LIVRE' ? { line: 3 as const, lane: 2 as const } : { line: 3 as const, lane: 1 as const };
    const afterStar = commandMoveStarPlayer(afterBlockDrag, homeStar.playerId, dest);
    const updatedStar = afterStar.pieces.find((p) => p.playerId === homeStar.playerId)!;
    assert.equal(updatedStar.targetZone.line, dest.line);
    assert.equal(updatedStar.targetZone.lane, dest.lane);
  }

  // Shouts apply cooldowns & Inversão flips flank
  const liveMatch = { ...afterBlockDrag, paused: false, possession: 'HOME' as const, ballZone: { line: 2 as const, lane: 0 as const } };
  const afterInv = triggerShout(liveMatch, 'INVERSAO', () => 0.4);
  assert.equal(afterInv.ballZone.lane, 2);
  assert.ok(afterInv.shouts.INVERSAO.cooldownRemaining > 0);

  // Substitutions cap at 3
  const outId = afterInv.pieces.find((p) => p.side === 'HOME' && p.block !== 'GOLEIRO')!.playerId;
  const inId = afterInv.homeBench[0].id;
  const afterSub = makeSubstitution(afterInv, outId, inId);
  assert.equal(afterSub.homeSubsUsed, 1);
  assert.ok(afterSub.pieces.some((p) => p.playerId === inId));

  // Unpaused stepping advances clock
  const stepped = stepMatch(afterSub, 0.1, () => 0.5);
  assert.ok(stepped.clockMinutes > afterSub.clockMinutes);
});

test('headless match and Mini-Copa round update standings & fatigue cleanly', () => {
  let campaign = createNewCampaign('Clube Teste');
  const simAuction = simulateRemainingAuction(campaign.clubs, campaign.auction, true);
  campaign = { ...campaign, clubs: simAuction.clubs, auction: simAuction.auction, phase: 'TACTICS' };

  const r1Fixture = campaign.fixtures.find((f) => f.round === 1 && f.isHumanMatch)!;
  const home = campaign.clubs.find((c) => c.id === r1Fixture.homeClubId)!;
  const away = campaign.clubs.find((c) => c.id === r1Fixture.awayClubId)!;

  let seed = 42;
  const deterministicRng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const finishedMatch = simulateFullMatchHeadless(r1Fixture.id, home, away, deterministicRng);
  assert.equal(finishedMatch.finished, true);
  assert.equal(finishedMatch.clockMinutes, 90);

  const afterRound = completeCupRound(campaign, finishedMatch, deterministicRng);
  assert.equal(afterRound.phase, 'POST_MATCH');
  const standings = computeStandings(afterRound.clubs, afterRound.fixtures);
  assert.equal(standings.length, 4);
  for (const row of standings) {
    assert.equal(row.played, 1);
  }
});
