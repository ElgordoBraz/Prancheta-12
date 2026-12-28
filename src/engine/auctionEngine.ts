import { createAcademyPlayer, createInitialPlayerPool } from '../data/players';
import {
  AuctionState,
  Club,
  ContractIncentive,
  NegotiationMood,
  NegotiationState,
  Player,
  Position,
  SquadRole,
} from '../types/game';

export const MAX_SQUAD_SIZE = 14;
export const STARTING_BUDGET = 100;
export const LOT_BASE_TIME = 10;
export const ANTI_SNIPE_THRESHOLD = 4;
export const ANTI_SNIPE_EXTENSION = 3;

export const ROLE_LABELS: Record<SquadRole, string> = {
  TITULAR_ABSOLUTO: 'Titular Absoluto',
  PECA_CHAVE: 'Peça-Chave',
  RODIZIO: 'Rodízio',
  RESERVA: 'Reserva',
};

export const ROLE_SCORE: Record<SquadRole, number> = {
  TITULAR_ABSOLUTO: 4,
  PECA_CHAVE: 3,
  RODIZIO: 2,
  RESERVA: 1,
};

export const INCENTIVE_META: Record<
  ContractIncentive,
  { label: string; cost: number; score: number; detail: string }
> = {
  NENHUM: { label: 'Sem Bônus Extra', cost: 0, score: 0, detail: 'Apenas valor do leilão' },
  PROMESSA_OFENSIVA: {
    label: 'Promessa: Jogo Ofensivo',
    cost: 0,
    score: 1,
    detail: 'Compromisso tático sem custo extra',
  },
  PROMESSA_PROTAGONISMO: {
    label: 'Promessa: Protagonismo em Campo',
    cost: 0,
    score: 2,
    detail: 'Promete protagonismo nas jogadas decisivas',
  },
  LUVAS_2: {
    label: 'Luvas de Assinatura (+R$ 2)',
    cost: 2,
    score: 2,
    detail: 'Desconta R$ 2 adicionais do caixa',
  },
  LUVAS_4: {
    label: 'Pacote VIP + Luvas (+R$ 4)',
    cost: 4,
    score: 3,
    detail: 'Desconta R$ 4 adicionais do caixa',
  },
};

export function getEmptySlots(club: Club): number {
  return Math.max(0, MAX_SQUAD_SIZE - club.roster.length);
}

/**
 * Anti-bankruptcy lock: club MUST keep R$ 1 reserved for every OTHER empty slot
 * so it can always complete 14 players.
 */
export function getMaxAllowedBid(club: Club): number {
  const empty = getEmptySlots(club);
  if (empty <= 0) return 0;
  return Math.max(0, club.budget - (empty - 1));
}

export function getMinimumNextBid(currentBid: number, highestBidderId: string | null): number {
  return highestBidderId === null ? 1 : currentBid + 1;
}

export function canClubBid(club: Club, amount: number, currentBid: number, highestBidderId: string | null): boolean {
  if (getEmptySlots(club) <= 0) return false;
  if (highestBidderId === club.id) return false;
  const minBid = getMinimumNextBid(currentBid, highestBidderId);
  if (amount < minBid) return false;
  return amount <= getMaxAllowedBid(club);
}

/**
 * Positional targets for a balanced 14-player squad:
 * 2 GK (min 1), 4-5 DEF, 4-5 MID, 3-4 ATT
 */
const POSITIONAL_TARGET: Record<Position, number> = {
  GK: 1,
  DEF: 5,
  MID: 5,
  ATT: 3,
};

export function countPosition(roster: Player[], position: Position): number {
  return roster.filter((p) => p.position === position).length;
}

/**
 * Fair value formula from GDD: c_i = (v_i / V) * B
 * Adjusted for positional need and club archetype behavior.
 */
export function evaluateBotValuation(
  club: Club,
  player: Player,
  auctionProgress: number // 0..1 how far through the auction pool
): { maxWillingBid: number; isBaiting: boolean } {
  const empty = getEmptySlots(club);
  if (empty <= 0) return { maxWillingBid: 0, isBaiting: false };

  const maxLegal = getMaxAllowedBid(club);
  if (maxLegal <= 0) return { maxWillingBid: 0, isBaiting: false };

  const currentCount = countPosition(club.roster, player.position);
  const target = POSITIONAL_TARGET[player.position];

  // Positional urgency multiplier & strict anti-hoarding guard
  let needMultiplier = 1.0;
  if (player.position === 'GK') {
    if (currentCount === 0) needMultiplier = empty <= 4 ? 1.55 : 1.15;
    else if (currentCount === 1) needMultiplier = 0.35;
    else return { maxWillingBid: 0, isBaiting: false };
  } else {
    if (currentCount >= target + 1) {
      return { maxWillingBid: 0, isBaiting: false };
    }
    if (currentCount < target) {
      needMultiplier = 1.15;
    } else {
      needMultiplier = 0.48;
    }
  }

  // Quality score v_i (centered around OVR & special ability premium)
  const abilityBonus = player.ability ? 14 : 0;
  const v_i = Math.max(8, (player.overall - 48) * 1.45 + abilityBonus);

  // Expected remaining total value V across all empty slots
  const avgExpectedSlotQuality = 30;
  const V = Math.max(v_i, avgExpectedSlotQuality * empty);

  // Spendable budget B (excluding mandatory R$1 reserve for remaining slots)
  const B = club.budget;
  const fairPrice = (v_i / V) * B * needMultiplier;

  // Apply archetype policy
  let archetypeFactor = 1.0;
  let isBaiting = false;
  const isStar = player.overall >= 81 || player.ability !== null;
  const isMidTier = player.overall >= 72 && player.overall < 81;
  const existingStars = club.roster.filter((p) => p.overall >= 81 || p.ability !== null).length;

  switch (club.archetype) {
    case 'STUDS_AND_DUDS': {
      // Concentrates >40% of budget on 1-2 stars, then fills cheaply (R$1-R$5)
      if (isStar && existingStars < 2) {
        archetypeFactor = 1.65;
      } else if (isStar && existingStars >= 2) {
        archetypeFactor = 0.55;
      } else if (existingStars >= 1) {
        // Operário mode: strictly cheap fillers
        const cap = Math.min(maxLegal, Math.max(1, Math.min(5, Math.round(fairPrice * 0.65))));
        return { maxWillingBid: cap, isBaiting: false };
      } else {
        archetypeFactor = 0.72;
      }
      break;
    }
    case 'BALANCED': {
      // Avoids inflated star wars; dominates mid-tier
      if (isStar) {
        archetypeFactor = 0.88;
      } else if (isMidTier) {
        archetypeFactor = 1.28;
      } else {
        archetypeFactor = 0.92;
      }
      break;
    }
    case 'VALUE_HUNTER': {
      // Early auction: baits stars/high targets up to ~80% of market value to drain rivals,
      // Late auction: snaps up quality players aggressively with preserved cash
      if (auctionProgress < 0.42) {
        if (isStar) {
          // Bait up to ~75% of player's baseValue to make rivals overpay
          const baitCeiling = Math.min(maxLegal, Math.max(2, Math.round(player.baseValue * 0.82)));
          return { maxWillingBid: baitCeiling, isBaiting: true };
        }
        archetypeFactor = 0.78;
      } else {
        // Late auction feast with preserved budget!
        archetypeFactor = isStar ? 1.35 : 1.25;
      }
      break;
    }
    default:
      archetypeFactor = 1.0;
  }

  // Never overpay absurdly beyond 1.6x base value unless star for Studs & Duds
  const marketSanityCap =
    club.archetype === 'STUDS_AND_DUDS' && isStar && existingStars < 2
      ? Math.round(player.baseValue * 1.95)
      : Math.round(player.baseValue * 1.4 + 3);

  const rawMax = Math.round(Math.min(fairPrice * archetypeFactor, marketSanityCap));
  const clamped = Math.max(needMultiplier > 0.3 ? 1 : 0, Math.min(maxLegal, rawMax));
  return { maxWillingBid: clamped, isBaiting };
}

/**
 * Decides if any eligible bot wants to place the next bid on the current lot.
 */
export function decideNextBotBid(
  clubs: Club[],
  auction: AuctionState,
  rng: () => number = Math.random
): { clubId: string; amount: number; note?: string } | null {
  const player = auction.pool[auction.currentIndex];
  if (!player) return null;

  const progress = auction.pool.length > 0 ? auction.currentIndex / auction.pool.length : 0;
  const minBid = getMinimumNextBid(auction.currentBid, auction.highestBidderId);

  const candidates: { club: Club; maxBid: number; isBaiting: boolean; margin: number }[] = [];

  for (const club of clubs) {
    if (club.isHuman) continue;
    if (club.id === auction.highestBidderId) continue;
    if (auction.passedClubIds.includes(club.id)) continue;
    if (getEmptySlots(club) <= 0) continue;

    const { maxWillingBid, isBaiting } = evaluateBotValuation(club, player, progress);
    if (maxWillingBid >= minBid && canClubBid(club, minBid, auction.currentBid, auction.highestBidderId)) {
      candidates.push({
        club,
        maxBid: maxWillingBid,
        isBaiting,
        margin: maxWillingBid - minBid,
      });
    }
  }

  if (candidates.length === 0) return null;

  // Sort by highest margin, with a slight randomness so bots feel organic
  candidates.sort((a, b) => b.margin + rng() * 3 - (a.margin + rng() * 3));
  const chosen = candidates[0];

  // Jump bid (+2 or +3) occasionally when margin is large (especially Studs & Duds on stars)
  let bidAmount = minBid;
  if (chosen.margin >= 8 && chosen.club.archetype === 'STUDS_AND_DUDS' && rng() < 0.45) {
    bidAmount = Math.min(chosen.maxBid, minBid + 2);
  } else if (chosen.margin >= 6 && rng() < 0.25) {
    bidAmount = Math.min(chosen.maxBid, minBid + 1);
  }

  return {
    clubId: chosen.club.id,
    amount: bidAmount,
    note: chosen.isBaiting ? 'Pressionando preço' : undefined,
  };
}

export function applyBidToAuction(
  auction: AuctionState,
  club: Club,
  amount: number,
  note?: string
): AuctionState {
  if (!canClubBid(club, amount, auction.currentBid, auction.highestBidderId)) {
    return auction;
  }

  const triggeredAntiSnipe = auction.timeLeft <= ANTI_SNIPE_THRESHOLD;
  const nextTime = triggeredAntiSnipe
    ? Math.min(LOT_BASE_TIME, auction.timeLeft + ANTI_SNIPE_EXTENSION)
    : auction.timeLeft;

  const record = {
    id: `bid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    clubId: club.id,
    clubName: club.shortName,
    amount,
    timestamp: Date.now(),
    note,
  };

  return {
    ...auction,
    currentBid: amount,
    highestBidderId: club.id,
    timeLeft: nextTime,
    antiSnipeTriggered: triggeredAntiSnipe,
    bidHistory: [record, ...auction.bidHistory].slice(0, 10),
    // Other clubs that passed stay passed, bidder is obviously active
    passedClubIds: auction.passedClubIds.filter((id) => id !== club.id),
  };
}

export function createInitialAuctionState(): AuctionState {
  const pool = createInitialPlayerPool();
  return {
    pool,
    currentIndex: 0,
    currentBid: 0,
    highestBidderId: null,
    passedClubIds: [],
    timeLeft: LOT_BASE_TIME,
    antiSnipeTriggered: false,
    bidHistory: [],
    unsoldPool: [],
    negotiation: null,
    completed: false,
    log: ['Pregão aberto! Cada clube começa com R$ 100 para montar 14 vagas (trava mínima de R$ 1/vaga).'],
  };
}

// === POST-HAMMER CONTRACT NEGOTIATION ===

export function createNegotiationState(player: Player, hammerPrice: number): NegotiationState {
  let desiredRole: SquadRole = 'RODIZIO';
  let desiredIncentiveScore = 0;

  if (player.overall >= 82 || player.ability !== null) {
    desiredRole = 'TITULAR_ABSOLUTO';
    desiredIncentiveScore = player.overall >= 84 ? 2 : 1;
  } else if (player.overall >= 74) {
    desiredRole = 'PECA_CHAVE';
    desiredIncentiveScore = 1;
  } else if (player.overall >= 67) {
    desiredRole = 'RODIZIO';
    desiredIncentiveScore = 0;
  } else {
    desiredRole = 'RESERVA';
    desiredIncentiveScore = 0;
  }

  const openingLine =
    desiredRole === 'TITULAR_ABSOLUTO'
      ? `Meu cliente ${player.shortName} tem mercado de estrela. Queremos status de Titular Absoluto e garantias claras.`
      : desiredRole === 'PECA_CHAVE'
        ? `${player.shortName} está animado com o projeto, mas espera papel relevante no elenco.`
        : `${player.shortName} topa vestir a camisa. Qual papel e incentivo você oferece?`;

  return {
    player,
    hammerPrice,
    round: 1,
    maxRounds: 3,
    mood: 'RAZOAVEL',
    desiredRole,
    desiredIncentiveScore,
    lastAgentMessage: openingLine,
    selectedRole: desiredRole === 'TITULAR_ABSOLUTO' ? 'PECA_CHAVE' : desiredRole,
    selectedIncentive: 'NENHUM',
    resolved: 'PENDING',
  };
}

export function evaluateNegotiationOffer(
  neg: NegotiationState,
  role: SquadRole,
  incentive: ContractIncentive,
  club: Club
): NegotiationState {
  if (neg.resolved !== 'PENDING') return neg;

  const extraCost = INCENTIVE_META[incentive].cost;
  const maxTotalSpend = getMaxAllowedBid(club);
  if (neg.hammerPrice + extraCost > maxTotalSpend) {
    return {
      ...neg,
      lastAgentMessage: 'Seu caixa não permite pagar essas luvas mantendo a reserva obrigatória de R$ 1 por vaga.',
    };
  }

  const roleGap = ROLE_SCORE[neg.desiredRole] - ROLE_SCORE[role]; // <=0 means satisfied or exceeded
  const incScore = INCENTIVE_META[incentive].score;
  const incGap = neg.desiredIncentiveScore - incScore;

  // Total satisfaction gap: <= 0 accepts immediately!
  const totalGap = roleGap * 1.4 + incGap;

  if (totalGap <= 0) {
    return {
      ...neg,
      selectedRole: role,
      selectedIncentive: incentive,
      mood: 'FELIZ',
      resolved: 'ACCEPTED',
      lastAgentMessage: `Fechado! ${neg.player.shortName} aceitou ser ${ROLE_LABELS[role]} e assina agora mesmo.`,
    };
  }

  // Slight compromise accepted on round 2+ if gap is tiny (<= 0.6)
  if (totalGap <= 0.6 && neg.round >= 2) {
    return {
      ...neg,
      selectedRole: role,
      selectedIncentive: incentive,
      mood: 'FELIZ',
      resolved: 'ACCEPTED',
      lastAgentMessage: `Não era o ideal, mas valorizamos o esforço. ${neg.player.shortName} assina o contrato!`,
    };
  }

  // Determine next mood & whether negotiation breaks
  const nextRound = neg.round + 1;
  let nextMood: NegotiationMood = neg.mood;

  if (totalGap >= 2.6) {
    // Insulting offer drops mood drastically
    if (neg.mood === 'IRRITADO') nextMood = 'ROMPIDO';
    else nextMood = 'IRRITADO';
  } else if (totalGap >= 1.2) {
    if (neg.mood === 'FELIZ') nextMood = 'RAZOAVEL';
    else if (neg.mood === 'RAZOAVEL') nextMood = 'IRRITADO';
    else nextMood = 'ROMPIDO';
  } else {
    // Very close offer: keep RAZOAVEL or move to FELIZ-ish counter
    if (neg.mood === 'IRRITADO' && nextRound > neg.maxRounds) {
      nextMood = 'ROMPIDO';
    } else {
      nextMood = neg.mood === 'IRRITADO' ? 'IRRITADO' : 'RAZOAVEL';
    }
  }

  if (nextRound > neg.maxRounds || nextMood === 'ROMPIDO') {
    return {
      ...neg,
      selectedRole: role,
      selectedIncentive: incentive,
      round: neg.round,
      mood: 'ROMPIDO',
      resolved: 'BROKEN',
      lastAgentMessage: `Sem acordo! O empresário encerrou a reunião irritado. ${neg.player.shortName} recusou o contrato.`,
    };
  }

  // Craft clear counter-offer message
  const hints: string[] = [];
  if (roleGap > 0) hints.push(`papel de ${ROLE_LABELS[neg.desiredRole]}`);
  if (incGap > 0) hints.push('uma promessa tática ou luvas melhores');

  const msg =
    nextMood === 'IRRITADO'
      ? `Última chance! Estamos perdendo tempo. Precisamos de ${hints.join(' e ')} para fechar.`
      : `Estamos quase lá. Se você oferecer ${hints.join(' e ')}, assinamos na hora.`;

  return {
    ...neg,
    selectedRole: role,
    selectedIncentive: incentive,
    round: nextRound,
    mood: nextMood,
    lastAgentMessage: msg,
  };
}

/**
 * Assigns a player to a club, deducting price + bonus.
 */
export function signPlayerToClub(
  clubs: Club[],
  clubId: string,
  player: Player,
  totalCost: number,
  role: SquadRole
): Club[] {
  return clubs.map((club) => {
    if (club.id !== clubId) return club;
    const signed: Player = {
      ...player,
      paidPrice: totalCost,
      signedRole: role,
      stamina: 100,
    };
    return {
      ...club,
      budget: Math.max(0, club.budget - totalCost),
      roster: [...club.roster, signed],
    };
  });
}

/**
 * Picks optimal 11 starters (1 GK + 10 best outfielders balanced by pos) and 3 reserves.
 */
export function buildDefaultLineup(club: Club): Club {
  const roster = [...club.roster];
  if (roster.length === 0) return club;

  const gks = roster.filter((p) => p.position === 'GK').sort((a, b) => b.overall - a.overall);
  const defs = roster.filter((p) => p.position === 'DEF').sort((a, b) => b.overall - a.overall);
  const mids = roster.filter((p) => p.position === 'MID').sort((a, b) => b.overall - a.overall);
  const atts = roster.filter((p) => p.position === 'ATT').sort((a, b) => b.overall - a.overall);

  const starters: Player[] = [];
  const used = new Set<string>();

  const pick = (list: Player[], count: number) => {
    for (const p of list) {
      if (starters.length >= 11 || count <= 0) break;
      if (!used.has(p.id)) {
        starters.push(p);
        used.add(p.id);
        count--;
      }
    }
  };

  pick(gks, 1);
  pick(defs, 4);
  pick(mids, 4);
  pick(atts, 2);

  // Fill remaining starter slots with highest overall outfielders
  const remaining = roster
    .filter((p) => !used.has(p.id))
    .sort((a, b) => {
      // Prefer outfielders over a second GK
      if (a.position === 'GK' && b.position !== 'GK') return 1;
      if (b.position === 'GK' && a.position !== 'GK') return -1;
      return b.overall - a.overall;
    });

  for (const p of remaining) {
    if (starters.length >= 11) break;
    starters.push(p);
    used.add(p.id);
  }

  const bench = roster.filter((p) => !used.has(p.id));
  return {
    ...club,
    starterIds: starters.map((p) => p.id),
    benchIds: bench.map((p) => p.id),
  };
}

/**
 * Fills any unfilled slots (< 14) for all clubs with Academy Base players (R$ 1 each),
 * prioritizing missing GK first, then DEF/MID/ATT balance.
 */
export function fillRemainingWithAcademy(clubs: Club[]): Club[] {
  let serial = 1;
  return clubs.map((club) => {
    let updated = { ...club, roster: [...club.roster] };
    while (updated.roster.length < MAX_SQUAD_SIZE) {
      const gkCount = countPosition(updated.roster, 'GK');
      const defCount = countPosition(updated.roster, 'DEF');
      const midCount = countPosition(updated.roster, 'MID');
      const attCount = countPosition(updated.roster, 'ATT');

      let pos: Position = 'MID';
      if (gkCount < 1) pos = 'GK';
      else if (defCount < 4) pos = 'DEF';
      else if (midCount < 4) pos = 'MID';
      else if (attCount < 2) pos = 'ATT';
      else if (defCount <= midCount && defCount <= attCount) pos = 'DEF';
      else if (midCount <= attCount) pos = 'MID';
      else pos = 'ATT';

      const kid = createAcademyPlayer(pos, serial++);
      updated.roster.push(kid);
      updated.budget = Math.max(0, updated.budget - 1);
    }
    return buildDefaultLineup(updated);
  });
}

/**
 * When a negotiation breaks down, either the next interested bot buys the player at a slight discount,
 * or the player goes back to unsoldPool.
 */
export function handleBrokenNegotiationFallback(
  clubs: Club[],
  player: Player,
  hammerPrice: number
): { clubs: Club[]; signedByClub: Club | null; price: number } {
  const discountPrice = Math.max(1, hammerPrice - 1);
  let bestBot: { club: Club; val: number } | null = null;

  for (const club of clubs) {
    if (club.isHuman) continue;
    const { maxWillingBid } = evaluateBotValuation(club, player, 0.5);
    if (maxWillingBid >= discountPrice && getMaxAllowedBid(club) >= discountPrice) {
      if (!bestBot || maxWillingBid > bestBot.val) {
        bestBot = { club, val: maxWillingBid };
      }
    }
  }

  if (bestBot) {
    const nextClubs = signPlayerToClub(clubs, bestBot.club.id, player, discountPrice, 'TITULAR_ABSOLUTO');
    return { clubs: nextClubs, signedByClub: bestBot.club, price: discountPrice };
  }

  return { clubs, signedByClub: null, price: 0 };
}

/**
 * Advances to the next lot or finishes the auction once all clubs have 14 players or pool ends.
 */
export function advanceAuctionLot(clubs: Club[], auction: AuctionState): { clubs: Club[]; auction: AuctionState } {
  const allFull = clubs.every((c) => getEmptySlots(c) === 0);
  const nextIndex = auction.currentIndex + 1;

  if (allFull || nextIndex >= auction.pool.length) {
    const filledClubs = fillRemainingWithAcademy(clubs);
    return {
      clubs: filledClubs,
      auction: {
        ...auction,
        currentIndex: nextIndex,
        currentBid: 0,
        highestBidderId: null,
        passedClubIds: [],
        negotiation: null,
        completed: true,
        log: [
          'Leilão encerrado! Vagas restantes preenchidas automaticamente com atletas da base (R$ 1).',
          ...auction.log,
        ].slice(0, 30),
      },
    };
  }

  return {
    clubs,
    auction: {
      ...auction,
      currentIndex: nextIndex,
      currentBid: 0,
      highestBidderId: null,
      passedClubIds: [],
      timeLeft: LOT_BASE_TIME,
      antiSnipeTriggered: false,
      bidHistory: [],
      negotiation: null,
    },
  };
}

/**
 * Fast-forwards all remaining lots fairly using bot valuations (and auto-bidding smartly for human
 * on remaining slots if desired, or letting base fill remaining slots).
 */
export function simulateRemainingAuction(
  clubs: Club[],
  auction: AuctionState,
  includeHumanAutoBid = true
): { clubs: Club[]; auction: AuctionState } {
  let currClubs = clubs.map((c) => ({ ...c, roster: [...c.roster] }));
  const logs = [...auction.log];

  for (let idx = auction.currentIndex; idx < auction.pool.length; idx++) {
    if (currClubs.every((c) => getEmptySlots(c) === 0)) break;
    const player = auction.pool[idx];
    const progress = idx / auction.pool.length;

    // Evaluate willingness of every club with open slots
    const bids: { club: Club; maxBid: number }[] = [];
    for (const club of currClubs) {
      if (getEmptySlots(club) <= 0) continue;
      if (club.isHuman && !includeHumanAutoBid) continue;
      const proxyClub: Club = club.isHuman ? { ...club, archetype: 'BALANCED' } : club;
      const { maxWillingBid } = evaluateBotValuation(proxyClub, player, progress);
      if (maxWillingBid >= 1 && getMaxAllowedBid(club) >= 1) {
        bids.push({ club, maxBid: Math.min(maxWillingBid, getMaxAllowedBid(club)) });
      }
    }

    if (bids.length === 0) continue;
    bids.sort((a, b) => b.maxBid - a.maxBid);
    const winner = bids[0];
    const secondPrice = bids.length > 1 ? Math.min(winner.maxBid, bids[1].maxBid + 1) : Math.max(1, Math.round(winner.maxBid * 0.75));
    const finalPrice = Math.max(1, Math.min(getMaxAllowedBid(winner.club), secondPrice));

    currClubs = signPlayerToClub(currClubs, winner.club.id, player, finalPrice, 'PECA_CHAVE');
    logs.unshift(`${winner.club.shortName} arrematou ${player.shortName} por R$ ${finalPrice}.`);
  }

  const filledClubs = fillRemainingWithAcademy(currClubs);
  return {
    clubs: filledClubs,
    auction: {
      ...auction,
      currentIndex: auction.pool.length,
      currentBid: 0,
      highestBidderId: null,
      negotiation: null,
      completed: true,
      log: ['Pregão finalizado! Elencos completos com 14 jogadores.', ...logs].slice(0, 30),
    },
  };
}
