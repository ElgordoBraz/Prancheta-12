export const PITCH_WIDTH = 100;
export const PITCH_HEIGHT = 65;
export const SANDBOX_MATCH_DURATION_SEC = 120; // 2 minutos reais
export const GOAL_TOP_Y = 27.5;
export const GOAL_BOTTOM_Y = 37.5;
export const PLAYER_RADIUS = 1.85;
export const BALL_RADIUS = 0.85;

export type TeamSide = 'HOME' | 'AWAY';
export type TacticalPhase = 'ATTACK' | 'DEFENSE';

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
  | 'PRESS_TARGET';  // Pressionar / fechar espaço sem a bola

export interface Vec2 {
  x: number;
  y: number;
}

export interface TacticalCommand {
  id: string;
  playerNumber: number; // 1..11
  phase: TacticalPhase;
  ballContext: BallZoneBucket;
  intent: TacticalIntentKind;
  originSnapshot: Vec2;
  targetPoint: Vec2;
  relativeOffset: Vec2;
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
  comprehension: number; // 0..100
  repetitions: number;
  status: ComprehensionStatus;
  lastReinforcedSec: number;
}

export interface ActiveOrder {
  instructionId: string;
  intent: TacticalIntentKind;
  origin: Vec2;
  target: Vec2;
  delayRemaining: number;
  durationRemaining: number;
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
  tacticalIQ: number; // 0..100 — controla compreensão e repetição
}

export interface SandboxPlayer {
  id: string;
  side: TeamSide;
  number: number; // 1..11
  role: string;
  pos: Vec2;
  vel: Vec2;
  facing: number; // radianos
  attributes: SandboxPlayerAttributes;
  learnedInstructions: LearnedInstruction[];
  activeOrder: ActiveOrder | null;
  queuedCommand: TacticalCommand | null;
  feedbackBadge: PlayerFeedbackBadge | null;
  lastCommandDeliveredSec: number;
  memoryCooldown: number;
}

export interface BallState {
  pos: Vec2;
  vel: Vec2;
  mode: 'CARRIED' | 'IN_FLIGHT' | 'LOOSE';
  carrierId: string | null;
  passTargetId: string | null;
  lastTouchSide: TeamSide;
  isShot: boolean;
  trail: Vec2[];
}

export interface MatchEventPulse {
  type: 'GOAL' | 'SAVE' | 'SHOT' | 'STEAL' | 'PASS';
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
}

export interface SandboxMatchState {
  elapsedSec: number;
  remainingSec: number;
  paused: boolean;
  hasStarted: boolean;
  finished: boolean;
  speedMultiplier: 0.5 | 1 | 2;
  possession: TeamSide;
  homeScore: number;
  awayScore: number;
  players: SandboxPlayer[];
  ball: BallState;
  decisionTimer: number;
  tackleCooldown: number;
  restartTimer: number;
  goalBanner: { side: TeamSide; timer: number } | null;
  lastEvent: MatchEventPulse | null;
  stats: SandboxStats;
}

// Contrato reservado para plugar Web Speech API + parser gratuito na V1
export interface VoiceCommandAdapter {
  parseTranscript(transcript: string, state: SandboxMatchState): TacticalCommand | null;
}
