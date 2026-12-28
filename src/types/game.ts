export type Position = 'GK' | 'DEF' | 'MID' | 'ATT';

export type SpecialAbilityId = 'INFILTRACAO' | 'CORREDOR_LIVRE' | 'BOX_TO_BOX';

export interface SpecialAbilityInfo {
  id: SpecialAbilityId;
  name: string;
  shortLabel: string;
  description: string;
  allowedLines: number[]; // 0=OwnBox, 1=Defense, 2=Midfield, 3=Attack
  allowedLanes: number[]; // 0=Left, 1=Center, 2=Right
}

export interface PlayerAttributes {
  velocidade: number; // Travel speed between zones
  fisico: number; // Stamina resistance across transitions
  tecnica: number; // Keep possession & progress in red zones
  visao: number; // Long passes / switches skipping a zone
  finalizacao: number; // Goal conversion in Clear Chances
  defesa: number; // Tackling / blocking / GK shot-stopping
}

export type SquadRole = 'TITULAR_ABSOLUTO' | 'PECA_CHAVE' | 'RODIZIO' | 'RESERVA';

export type ContractIncentive =
  | 'NENHUM'
  | 'PROMESSA_OFENSIVA'
  | 'PROMESSA_PROTAGONISMO'
  | 'LUVAS_2'
  | 'LUVAS_4';

export interface Player {
  id: string;
  name: string;
  shortName: string;
  position: Position;
  roleLabel: string; // e.g., "Goleiro", "Zagueiro", "Lateral", "Volante", "Meia-Atacante", "Ponta", "Centroavante"
  attributes: PlayerAttributes;
  overall: number;
  baseValue: number; // Reference market price in R$
  ability: SpecialAbilityId | null;
  isAcademy?: boolean;
  // Runtime squad metadata
  paidPrice?: number;
  signedRole?: SquadRole;
  stamina: number; // 0-100, persists across cup matches
  goals: number;
  assists: number;
}

export type BotArchetype = 'STUDS_AND_DUDS' | 'BALANCED' | 'VALUE_HUNTER';

export type TacticalBlockId = 'DEFESA' | 'MEIO' | 'ALAS' | 'ATAQUE';

export type DefensiveFormationId = '4-4-2' | '4-4-1-1' | '5-3-2' | '4-5-1';
export type OffensiveFormationId = '3-4-3' | '4-2-3-1' | '4-3-3' | '3-5-2';

export interface ZoneCoord {
  line: 0 | 1 | 2 | 3; // 0: Área Própria, 1: Defesa, 2: Meio, 3: Ataque/Área Rival
  lane: 0 | 1 | 2; // 0: Esquerda, 1: Centro, 2: Direita
}

export interface FormationTemplate {
  id: DefensiveFormationId | OffensiveFormationId;
  phase: 'DEFENSE' | 'ATTACK';
  name: string;
  summary: string;
  // Target anchor zone for each tactical block (from own side 0 -> rival side 3)
  blockAnchors: Record<TacticalBlockId, ZoneCoord>;
  // Distribution of 10 outfielders across 12 zones (relative to team attacking 0 -> 3)
  zoneWeights: { line: 0 | 1 | 2 | 3; lane: 0 | 1 | 2; block: TacticalBlockId }[];
}

export interface Club {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  accentColor: string;
  isHuman: boolean;
  archetype?: BotArchetype;
  archetypeLabel: string;
  budget: number;
  roster: Player[];
  starterIds: string[]; // 11 IDs
  benchIds: string[]; // 3 IDs
  defensiveFormation: DefensiveFormationId;
  offensiveFormation: OffensiveFormationId;
}

// Auction Types
export interface BidRecord {
  id: string;
  clubId: string;
  clubName: string;
  amount: number;
  timestamp: number;
  note?: string;
}

export type NegotiationMood = 'FELIZ' | 'RAZOAVEL' | 'IRRITADO' | 'ROMPIDO';

export interface NegotiationState {
  player: Player;
  hammerPrice: number;
  round: number; // 1 to 3
  maxRounds: number;
  mood: NegotiationMood;
  desiredRole: SquadRole;
  desiredIncentiveScore: number; // 0..3
  lastAgentMessage: string;
  selectedRole: SquadRole;
  selectedIncentive: ContractIncentive;
  resolved: 'PENDING' | 'ACCEPTED' | 'BROKEN';
}

export interface AuctionState {
  pool: Player[];
  currentIndex: number;
  currentBid: number;
  highestBidderId: string | null;
  passedClubIds: string[];
  timeLeft: number; // seconds (10s base, +3s anti-snipe)
  antiSnipeTriggered: boolean;
  bidHistory: BidRecord[];
  unsoldPool: Player[];
  negotiation: NegotiationState | null;
  completed: boolean;
  log: string[];
}

// Match Engine Types
export type Side = 'HOME' | 'AWAY';

export type ShoutId = 'INVERSAO' | 'PRESSAO_POS_PERDA' | 'LINHA_IMPEDIMENTO';

export interface ShoutState {
  id: ShoutId;
  name: string;
  description: string;
  cooldownRemaining: number;
  maxCooldown: number;
  activeRemaining: number;
}

export interface MatchPiece {
  playerId: string;
  player: Player;
  side: Side;
  block: TacticalBlockId | 'GOLEIRO';
  currentZone: ZoneCoord;
  targetZone: ZoneCoord;
  originZone: ZoneCoord;
  transitProgress: number; // 0..1 (1 = arrived)
  transitDuration: number; // seconds total for current move
  transitRemaining: number; // seconds remaining
  stamina: number; // 0..100 live in match
  manualOverride: boolean; // true if manually dragged by player
}

export interface ZoneState {
  line: 0 | 1 | 2 | 3;
  lane: 0 | 1 | 2;
  homeCount: number;
  awayCount: number;
  pressure: number; // -100 (away dominates) to +100 (home dominates)
  encirclementBonus: number; // 0..100 for defending side when surrounding ball zone
  isOpenSpace: boolean; // highlighted when team with ball has free lane
  isHeavyZone: boolean; // rival-crowded zone when team has ball
  isRedPressure: boolean; // active rival possession zone when human defends
  isAdjacentToBall: boolean;
}

export interface ClearChanceEvent {
  id: string;
  minute: number;
  attackingSide: Side;
  zone: ZoneCoord;
  shooterName: string;
  goalkeeperName: string;
  triggerReason: 'SUPERIORIDADE' | 'UM_CONTRA_UM' | 'FALHA_IMPEDIMENTO';
  outcome: 'GOL' | 'DEFESA' | 'TRAVE' | 'BLOQUEIO';
  attackPower: number;
  defensePower: number;
  remainingDisplayTime: number; // seconds to display visual highlight
}

export interface MatchLogEntry {
  id: string;
  minute: number;
  text: string;
  type: 'GOAL' | 'CHANCE' | 'STEAL' | 'SHOUT' | 'SUB' | 'INFO';
}

export interface MatchStats {
  homePossessionTicks: number;
  awayPossessionTicks: number;
  homeChances: number;
  awayChances: number;
  homeSteals: number;
  awaySteals: number;
  homeGoals: number;
  awayGoals: number;
}

export interface MatchState {
  fixtureId: string;
  homeClubId: string;
  awayClubId: string;
  homeClubName: string;
  awayClubName: string;
  homeColor: string;
  awayColor: string;
  homeDefFormation: DefensiveFormationId;
  homeOffFormation: OffensiveFormationId;
  awayDefFormation: DefensiveFormationId;
  awayOffFormation: OffensiveFormationId;
  clockMinutes: number; // 0..90
  elapsedRealSeconds: number;
  paused: boolean;
  speedMultiplier: 1 | 2;
  finished: boolean;
  possession: Side;
  ballZone: ZoneCoord;
  ballProgress: number; // 0..100 momentum towards next zone or chance
  encirclementMeter: number; // 0..100 defensive pressure toward stealing the ball
  homeScore: number;
  awayScore: number;
  pieces: MatchPiece[];
  homeBench: Player[];
  awayBench: Player[];
  homeSubsUsed: number;
  awaySubsUsed: number;
  maxSubs: number;
  homeBlockTargets: Record<TacticalBlockId, ZoneCoord>;
  awayBlockTargets: Record<TacticalBlockId, ZoneCoord>;
  homeBlockManual: Record<TacticalBlockId, boolean>;
  shouts: Record<ShoutId, ShoutState>;
  awayShoutCooldown: number;
  zones: ZoneState[]; // 12 zones (4 lines x 3 lanes)
  activeChance: ClearChanceEvent | null;
  chanceCooldown: number;
  stats: MatchStats;
  events: MatchLogEntry[];
}

// Mini-Copa Tournament Types
export interface CupFixture {
  id: string;
  round: 1 | 2 | 3;
  homeClubId: string;
  awayClubId: string;
  played: boolean;
  homeGoals: number;
  awayGoals: number;
  isHumanMatch: boolean;
}

export interface StandingRow {
  clubId: string;
  clubName: string;
  shortName: string;
  color: string;
  isHuman: boolean;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
}

export type AppPhase =
  | 'TITLE'
  | 'AUCTION'
  | 'TACTICS'
  | 'MATCH'
  | 'POST_MATCH'
  | 'CUP_FINISHED';

export interface PostMatchReport {
  round: 1 | 2 | 3;
  humanFixture: CupFixture;
  otherFixture: CupFixture;
  stats: MatchStats;
  avgStaminaEnd: number;
  goalsSummary: MatchLogEntry[];
}

export interface CupCampaign {
  phase: AppPhase;
  clubs: Club[];
  humanClubId: string;
  auction: AuctionState;
  fixtures: CupFixture[];
  currentRound: 1 | 2 | 3;
  lastReport: PostMatchReport | null;
  isQuickMatch?: boolean;
}
