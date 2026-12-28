import { computePlayerOverall } from './teams';
import { FormationId, PITCH_MID_Y, SandboxMatchState, Vec2 } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const FORMATION_LIST: FormationId[] = [
  '4-2-3-1',
  '4-4-2',
  '4-3-3',
  '3-5-2',
  '5-3-2',
  '4-1-4-1',
];

const SLOT_ORDER = [1, 2, 3, 4, 6, 5, 8, 10, 7, 9, 11];

export const FORMATION_PRESETS: Record<
  FormationId,
  Record<number, { pos: Vec2; role: string }>
> = {
  '4-2-3-1': {
    1: { pos: { x: 4.5, y: PITCH_MID_Y }, role: 'GK' },
    2: { pos: { x: 27, y: 57 }, role: 'LD' },
    3: { pos: { x: 22, y: 42 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 26 }, role: 'ZAG' },
    6: { pos: { x: 27, y: 11 }, role: 'LE' },
    5: { pos: { x: 38, y: 42 }, role: 'VOL' },
    8: { pos: { x: 40, y: 26 }, role: 'MC' },
    10: { pos: { x: 49.5, y: PITCH_MID_Y }, role: 'MEI' },
    7: { pos: { x: 54, y: 58 }, role: 'PD' },
    9: { pos: { x: 66, y: 34.5 }, role: 'CA' },
    11: { pos: { x: 53, y: 9 }, role: 'PE' },
  },
  '4-4-2': {
    1: { pos: { x: 4.5, y: PITCH_MID_Y }, role: 'GK' },
    2: { pos: { x: 27, y: 57 }, role: 'LD' },
    3: { pos: { x: 22, y: 42 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 26 }, role: 'ZAG' },
    6: { pos: { x: 27, y: 11 }, role: 'LE' },
    7: { pos: { x: 48, y: 57 }, role: 'MD' },
    5: { pos: { x: 40, y: 42 }, role: 'VOL' },
    8: { pos: { x: 40, y: 26 }, role: 'MC' },
    11: { pos: { x: 48, y: 11 }, role: 'ME' },
    10: { pos: { x: 60.5, y: 44 }, role: 'SA' },
    9: { pos: { x: 67, y: 26 }, role: 'CA' },
  },
  '4-3-3': {
    1: { pos: { x: 4.5, y: PITCH_MID_Y }, role: 'GK' },
    2: { pos: { x: 27, y: 57 }, role: 'LD' },
    3: { pos: { x: 22, y: 42 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 26 }, role: 'ZAG' },
    6: { pos: { x: 27, y: 11 }, role: 'LE' },
    5: { pos: { x: 37, y: PITCH_MID_Y }, role: 'VOL' },
    8: { pos: { x: 48, y: 21 }, role: 'MC' },
    10: { pos: { x: 48, y: 47 }, role: 'MC' },
    7: { pos: { x: 68, y: 55 }, role: 'PD' },
    9: { pos: { x: 70, y: PITCH_MID_Y }, role: 'CA' },
    11: { pos: { x: 68, y: 13 }, role: 'PE' },
  },
  '3-5-2': {
    1: { pos: { x: 4.5, y: PITCH_MID_Y }, role: 'GK' },
    3: { pos: { x: 22, y: 46 }, role: 'ZAG' },
    5: { pos: { x: 20, y: PITCH_MID_Y }, role: 'ZAG' },
    4: { pos: { x: 22, y: 22 }, role: 'ZAG' },
    2: { pos: { x: 42, y: 59 }, role: 'ALD' },
    6: { pos: { x: 42, y: 9 }, role: 'ALE' },
    8: { pos: { x: 39, y: 25 }, role: 'VOL' },
    7: { pos: { x: 44, y: 43 }, role: 'MC' },
    10: { pos: { x: 52, y: PITCH_MID_Y }, role: 'MEI' },
    11: { pos: { x: 66, y: 24 }, role: 'SA' },
    9: { pos: { x: 68, y: 44 }, role: 'CA' },
  },
  '5-3-2': {
    1: { pos: { x: 4.5, y: PITCH_MID_Y }, role: 'GK' },
    2: { pos: { x: 29, y: 58 }, role: 'ALD' },
    3: { pos: { x: 21, y: 45 }, role: 'ZAG' },
    5: { pos: { x: 19, y: PITCH_MID_Y }, role: 'ZAG' },
    4: { pos: { x: 21, y: 23 }, role: 'ZAG' },
    6: { pos: { x: 29, y: 10 }, role: 'ALE' },
    7: { pos: { x: 42, y: 47 }, role: 'MC' },
    8: { pos: { x: 39, y: PITCH_MID_Y }, role: 'VOL' },
    10: { pos: { x: 46, y: 21 }, role: 'MEI' },
    11: { pos: { x: 64, y: 25 }, role: 'SA' },
    9: { pos: { x: 68, y: 43 }, role: 'CA' },
  },
  '4-1-4-1': {
    1: { pos: { x: 4.5, y: PITCH_MID_Y }, role: 'GK' },
    2: { pos: { x: 27, y: 57 }, role: 'LD' },
    3: { pos: { x: 22, y: 42 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 26 }, role: 'ZAG' },
    6: { pos: { x: 27, y: 11 }, role: 'LE' },
    5: { pos: { x: 35, y: PITCH_MID_Y }, role: 'VOL' },
    7: { pos: { x: 50, y: 58 }, role: 'MD' },
    8: { pos: { x: 47, y: 24 }, role: 'MC' },
    10: { pos: { x: 50, y: 43 }, role: 'MEI' },
    11: { pos: { x: 50, y: 10 }, role: 'ME' },
    9: { pos: { x: 70, y: PITCH_MID_Y }, role: 'CA' },
  },
};

export function inferRoleFromPosition(pos: Vec2): string {
  const { x, y } = pos;
  if (x < 30) {
    if (y < 19) return 'LE';
    if (y > 49) return 'LD';
    return 'ZAG';
  }
  if (x < 44) {
    if (y < 19) return 'ALE';
    if (y > 49) return 'ALD';
    return 'VOL';
  }
  if (x < 58) {
    if (y < 19) return 'ME';
    if (y > 49) return 'MD';
    return 'MC';
  }
  if (x < 67) {
    if (y < 19) return 'PE';
    if (y > 49) return 'PD';
    if (x >= 60 && y >= 19 && y <= 49) return 'SA';
    return 'MEI';
  }
  if (y < 19) return 'PE';
  if (y > 49) return 'PD';
  if (y < 28 || y > 40) return 'SA';
  return 'CA';
}

export function applyFormationPreset(
  state: SandboxMatchState,
  formationId: FormationId
): SandboxMatchState {
  const preset = FORMATION_PRESETS[formationId];
  let homeIdx = 0;

  const players = state.players.map((p) => {
    if (p.side !== 'HOME') return p;
    const fallbackNum = SLOT_ORDER[homeIdx] ?? p.number;
    homeIdx += 1;
    const slot =
      p.role === 'GK' ? preset[1] : preset[p.number] ?? preset[fallbackNum];
    if (!slot) return p;
    const nextHomePos = { ...slot.pos };
    return {
      ...p,
      role: slot.role,
      overall: computePlayerOverall(slot.role, p.attributes),
      tacticalHomePos: nextHomePos,
      customPositioned: formationId !== '4-2-3-1',
      pos: !state.hasStarted ? { ...nextHomePos } : p.pos,
      vel: !state.hasStarted ? { x: 0, y: 0 } : p.vel,
      activeOrder: !state.hasStarted ? null : p.activeOrder,
      queuedCommand: !state.hasStarted ? null : p.queuedCommand,
    };
  });

  let ball = state.ball;
  if (!state.hasStarted) {
    const carrier =
      players.find((p) => p.side === 'HOME' && ['MEI', 'MC', 'SA'].includes(p.role)) ??
      players.find((p) => p.side === 'HOME' && p.role !== 'GK')!;
    ball = {
      ...ball,
      carrierId: carrier.id,
      pos: { x: carrier.pos.x + 1.25, y: carrier.pos.y },
    };
  }

  return {
    ...state,
    homeFormation: formationId,
    players,
    ball,
  };
}

export function movePlayerFormationPos(
  state: SandboxMatchState,
  playerNumber: number,
  rawPos: Vec2
): SandboxMatchState {
  const clamped: Vec2 = {
    x: clamp(rawPos.x, 14, 82),
    y: clamp(rawPos.y, 6, 62),
  };
  const nextRole = inferRoleFromPosition(clamped);

  let ball = state.ball;
  const players = state.players.map((p) => {
    if (p.side !== 'HOME' || p.number !== playerNumber || p.role === 'GK') return p;
    const moveLive = !state.hasStarted;
    if (moveLive && state.ball.carrierId === p.id) {
      ball = {
        ...state.ball,
        pos: { x: clamped.x + 1.25, y: clamped.y },
      };
    }
    return {
      ...p,
      tacticalHomePos: clamped,
      role: nextRole,
      overall: computePlayerOverall(nextRole, p.attributes),
      customPositioned: true,
      pos: moveLive ? { ...clamped } : p.pos,
      vel: moveLive ? { x: 0, y: 0 } : p.vel,
    };
  });

  return {
    ...state,
    players,
    ball,
  };
}
