export const PITCH_WIDTH = 105;
export const PITCH_HEIGHT = 68;
export const PITCH_MID_X = PITCH_WIDTH / 2; // 52.5
export const PITCH_MID_Y = PITCH_HEIGHT / 2; // 34
export const SANDBOX_MATCH_DURATION_SEC = 120; // 2 minutos reais
export const GOAL_TOP_Y = 30.34; // 34 - 3.66 (largura FIFA exata: 7.32m)
export const GOAL_BOTTOM_Y = 37.66; // 34 + 3.66
export const PLAYER_RADIUS = 0.95;
export const BALL_RADIUS = 0.45;

export type TeamSide = 'HOME' | 'AWAY';
export type TacticalPhase = 'ATTACK' | 'DEFENSE';

export type FormationId =
  | '4-2-3-1'
  | '4-4-2'
  | '4-3-3'
  | '3-5-2'
  | '5-3-2'
  | '4-1-4-1';

export type InteractionMode = 'FORMATION' | 'TACTICS';

export type TeamOrderId =
  | 'HIGH_PRESS'
  | 'LOW_BLOCK'
  | 'COMPACT_CENTER'
  | 'WIDE_PLAY'
  | 'POSSESSION_SHORT'
  | 'FAST_COUNTER'
  | 'ALL_OUT_ATTACK'
  | 'PROTECT_BOX'
  | 'NO_LONG_SHOTS'
  | 'SHOOT_FROM_DISTANCE';

export type TeamOrderGroup = 'HEIGHT' | 'WIDTH' | 'TEMPO' | 'FINISHING';

export interface ActiveTeamOrder {
  id: TeamOrderId;
  label: string;
  shortLabel: string;
  group: TeamOrderGroup;
  repetitions: number;
  activatedAtSec: number;
}

export type BallZoneBucket =
  | 'OWN_THIRD'
  | 'MID_LEFT'
  | 'MID_CENTER'
  | 'MID_RIGHT'
  | 'FINAL_LEFT'
  | 'FINAL_CENTER'
  | 'FINAL_RIGHT';

export type TacticalIntentKind =
  | 'RUN_CHANNEL'    // Facão / infiltração diagonal nas costas da zaga
  | 'HOLD_POSITION'  // Ocupar / sustentar região
  | 'DROP_SHORT'     // Aproximar para receber no pé
  | 'PRESS_TARGET'   // Pressionar / fechar espaço sem a bola
  | 'COVER_GK';      // Cobrir o goleiro exposto no 1x1

export type TacticalSituationTag =
  | 'GK_EXPOSED_1V1'
  | 'BOX_EMERGENCY_DEFENSE'
  | 'HIGH_PRESS_BUILDUP'
  | 'TRANSITION_COUNTER_RUN'
  | 'ATTACK_CHANNEL_BEHIND_LINE'
  | 'SUPPORT_CARRIER_SHORT'
  | 'STRUCTURAL_POSITION_SHIFT';

export type OrderTargetMode =
  | 'BLENDED_TARGET'
  | 'DYNAMIC_COVER_CARRIER'
  | 'RELATIVE_TO_BALL';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TacticalSituationSnapshot {
  tag: TacticalSituationTag;
  phase: TacticalPhase;
  ballPos: Vec2;
  ballBucket: BallZoneBucket;
  defendersBehindBall: number;
  carrierNumber: number | null;
  targetMode: OrderTargetMode;
  summaryLabel: string;
}

export interface TacticalCommand {
  id: string;
  playerNumber: number; // 1..19
  phase: TacticalPhase;
  ballContext: BallZoneBucket;
  intent: TacticalIntentKind;
  originSnapshot: Vec2;
  targetPoint: Vec2;
  relativeOffset: Vec2;
  situation: TacticalSituationSnapshot;
  source: 'DRAG' | 'VOICE';
  createdAtSec: number;
}

export type ComprehensionStatus = 'CONFUSED' | 'PARTIAL' | 'LEARNED';

export interface LearnedInstruction {
  id: string;
  phase: TacticalPhase;
  ballContext: BallZoneBucket;
  intent: TacticalIntentKind;
  targetPoint: Vec2;
  relativeOffset: Vec2;
  situation: TacticalSituationSnapshot;
  comprehension: number; // 0..100
  repetitions: number;
  status: ComprehensionStatus;
  lastReinforcedSec: number;
}

export type SituationalTrigger =
  | 'TEAMMATE_MAKING_RUN'
  | 'TEAMMATE_HAS_BALL'
  | 'SELF_HAS_BALL'
  | 'SELF_UNDER_PRESSURE'
  | 'GK_EXPOSED_1V1'
  | 'SPACE_NEAR_BOX'
  | 'OUTSIDE_BOX'
  | 'TEAM_PRESSING'
  | 'DEFENDING';

export type SituationalAction =
  | 'HOLD_AND_PASS_ON_OPENING'
  | 'PASS_FIRST_TIME'
  | 'SHOOT_AGGRESSIVE'
  | 'NO_LONG_SHOTS'
  | 'DRIBBLE_TAKE_ON'
  | 'RUN_IN_BEHIND'
  | 'DROP_TO_RECEIVE'
  | 'COVER_GK'
  | 'HOLD_DEFENSIVE_LINE'
  | 'COVER_PASSING_LANES'
  | 'PRESS_BALL_CARRIER';

export type CommandPolarity = 'POSITIVE' | 'NEGATIVE';

export interface SituationalRule {
  id: string;
  playerNumber: number;
  trigger: SituationalTrigger;
  action: SituationalAction;
  polarity?: CommandPolarity;
  targetPlayerNumber: number | null;
  rawText: string;
  summaryLabel: string;
  comprehension: number; // 0..100
  repetitions: number;
  status: ComprehensionStatus;
  lastReinforcedSec: number;
}

export interface ParsedRulePreview {
  trigger: SituationalTrigger;
  action: SituationalAction;
  polarity?: CommandPolarity;
  targetPlayerNumber: number | null;
  rawText: string;
  summaryLabel: string;
}

export interface ActiveOrder {
  instructionId: string;
  intent: TacticalIntentKind;
  phase: TacticalPhase;
  targetMode: OrderTargetMode;
  situationTag?: TacticalSituationTag;
  origin: Vec2;
  target: Vec2;
  relativeOffset?: Vec2;
  delayRemaining: number;
  durationRemaining: number;
  arrowTimer?: number;
  fromMemory: boolean;
  status: ComprehensionStatus;
}

export interface PlayerFeedbackBadge {
  symbol: '✓' | '~' | '?';
  status: ComprehensionStatus;
  comprehension: number;
  timer: number;
}

export interface SandboxPlayerAttributes {
  speed: number;      // 0..100
  passing: number;    // 0..100
  shooting: number;   // 0..100
  defending: number;  // 0..100
  aggression: number; // 0..100 — chance de falta / cartão nas divididas
  freeKick: number;   // 0..100 — qualidade em faltas e pênaltis
  tacticalIQ: number; // 0..100 — compreensão, repetição e linha de impedimento
}

export interface SandboxPlayer {
  id: string;
  name: string;
  shortName: string;
  overall: number;
  side: TeamSide;
  number: number; // 1..19 (suporta reservas com camisa própria)
  role: string;
  pos: Vec2;
  tacticalHomePos: Vec2;
  customPositioned: boolean;
  vel: Vec2;
  facing: number; // radianos
  attributes: SandboxPlayerAttributes;
  yellowCards: number;
  sentOff: boolean;
  learnedInstructions: LearnedInstruction[];
  situationalRules: SituationalRule[];
  activeOrder: ActiveOrder | null;
  queuedCommand: TacticalCommand | null;
  feedbackBadge: PlayerFeedbackBadge | null;
  lastCommandDeliveredSec: number;
  memoryCooldown: number;
  holdForTargetTimer: number;
  activeRuleHint: string | null;
}

export type BallTrajectoryKind = 'GROUND' | 'LOFTED' | 'CROSS' | 'SHOT_LOW' | 'SHOT_HIGH';

export interface BallTrailPoint {
  x: number;
  y: number;
  z?: number;
}

export interface BallState {
  pos: Vec2;
  vel: Vec2;
  z: number; // altura acima do gramado (metros)
  vz: number; // velocidade vertical (m/s)
  trajectoryKind: BallTrajectoryKind;
  mode: 'CARRIED' | 'IN_FLIGHT' | 'LOOSE';
  carrierId: string | null;
  passTargetId: string | null;
  lastTouchSide: TeamSide;
  isShot: boolean;
  trail: BallTrailPoint[];
  offsideFlagged: boolean;
  offsideTargetId: string | null;
  offsideLineX: number | null;
  offsideSpot: Vec2 | null;
}

export type FreeKickDecision = 'DIRECT_SHOT' | 'CROSS' | 'SHORT_PASS';

export type PendingRestart =
  | { kind: 'KICKOFF'; side: TeamSide }
  | { kind: 'OFFSIDE_FK'; side: TeamSide; spot: Vec2 }
  | {
      kind: 'FREE_KICK';
      side: TeamSide;
      spot: Vec2;
      takerId: string;
      isDirectShot: boolean;
      decision?: FreeKickDecision;
      wallSpots: Vec2[];
    }
  | { kind: 'PENALTY'; side: TeamSide; spot: Vec2; takerId: string }
  | { kind: 'CORNER'; side: TeamSide; spot: Vec2; takerId: string; cornerTop: boolean }
  | { kind: 'THROW_IN'; side: TeamSide; spot: Vec2; takerId: string };

export interface MatchEventBanner {
  kind: 'GOAL' | 'OFFSIDE' | 'FOUL' | 'PENALTY' | 'CARD' | 'CORNER' | 'THROW_IN';
  title: string;
  subtitle: string;
  side: TeamSide;
  timer: number;
}

export interface MatchEventPulse {
  type: 'GOAL' | 'SAVE' | 'SHOT' | 'STEAL' | 'PASS' | 'WHISTLE' | 'FOUL' | 'CARD';
  side: TeamSide;
  timer: number;
  label?: string;
}

export interface SandboxStats {
  homeShots: number;
  awayShots: number;
  homePossessionSec: number;
  awayPossessionSec: number;
  commandsGiven: number;
  patternsLearned: number;
  homeFouls: number;
  awayFouls: number;
  homeOffsides: number;
  awayOffsides: number;
  homeCards: number;
  awayCards: number;
  homeCorners: number;
  awayCorners: number;
  homeThrowIns: number;
  awayThrowIns: number;
}

export type RoleTargetGroup =
  | 'FULLBACKS'
  | 'LEFT_BACK'
  | 'RIGHT_BACK'
  | 'WINGERS'
  | 'LEFT_WINGER'
  | 'RIGHT_WINGER'
  | 'CENTER_BACKS'
  | 'DEFENSIVE_MIDS'
  | 'MIDFIELDERS'
  | 'STRIKERS';

export type RoleDirectiveBehavior =
  | 'OVERLAP_AS_WINGER'
  | 'INVERT_INSIDE'
  | 'STAY_WIDE'
  | 'STAY_BACK'
  | 'DROP_BETWEEN_CBS'
  | 'JOIN_BOX_ATTACK'
  | 'DROP_TO_BUILDUP'
  | 'RUN_IN_BEHIND_GROUP'
  | 'PRESS_HIGH_GROUP'
  | 'TRACK_BACK_DEFENSE'
  | 'COVER_PASSING_LANES'
  | 'NO_LONG_SHOTS';

export type DirectivePhase = 'ATTACK' | 'DEFENSE' | 'BOTH';

export interface RoleDirective {
  id: string;
  targetGroup: RoleTargetGroup;
  phase: DirectivePhase;
  behavior: RoleDirectiveBehavior;
  summary: string;
  shortLabel: string;
  rawText: string;
  repetitions: number;
  activatedAtSec: number;
}

export type RoleDirectiveDraft = Omit<RoleDirective, 'repetitions' | 'activatedAtSec'>;

export interface OpponentProfileSummary {
  id: string;
  name: string;
  shortName: string;
  formation: string;
  styleTitle: string;
  scoutingNote: string;
  jerseyPrimary: string;
  jerseyHighlight: string;
  jerseyRing: string;
}

export interface MatchHistoryEntry {
  matchNumber: number;
  opponentId: string;
  opponentName: string;
  opponentFormation: string;
  homeScore: number;
  awayScore: number;
}

export interface SandboxMatchState {
  elapsedSec: number;
  remainingSec: number;
  paused: boolean;
  hasStarted: boolean;
  finished: boolean;
  speedMultiplier: 0.5 | 1 | 2;
  homeFormation: FormationId;
  activeTeamOrders: ActiveTeamOrder[];
  roleDirectives: RoleDirective[];
  matchNumber: number;
  opponentIndex: number;
  opponent: OpponentProfileSummary;
  opponentTeamOrders: ActiveTeamOrder[];
  opponentRoleDirectives: RoleDirective[];
  matchHistory: MatchHistoryEntry[];
  possession: TeamSide;
  homeScore: number;
  awayScore: number;
  players: SandboxPlayer[];
  bench: SandboxPlayer[];
  subsUsed: number;
  maxSubs: number;
  freeKickTakerNumber: number;
  ball: BallState;
  decisionTimer: number;
  tackleCooldown: number;
  lastPasserId: string | null;
  lastPasserPos: Vec2 | null;
  lastPassTimeSec: number;
  stagnantPassCount: number;
  lastPassBallX: number | null;
  restartTimer: number;
  pendingRestart: PendingRestart | null;
  goalBanner: { side: TeamSide; timer: number } | null;
  eventBanner: MatchEventBanner | null;
  offsideLineVisual: { x: number; timer: number } | null;
  wallSpots: Vec2[];
  lastEvent: MatchEventPulse | null;
  stats: SandboxStats;
}

export interface VoiceCommandAdapter {
  parseTranscript(transcript: string, state: SandboxMatchState): TacticalCommand | null;
}
