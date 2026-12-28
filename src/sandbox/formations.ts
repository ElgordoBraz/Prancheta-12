import { FormationId, SandboxMatchState, Vec2 } from './types';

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

export const FORMATION_PRESETS: Record<
  FormationId,
  Record<number, { pos: Vec2; role: string }>
> = {
  '4-2-3-1': {
    1: { pos: { x: 4.5, y: 32.5 }, role: 'GK' },
    2: { pos: { x: 28, y: 54 }, role: 'LD' },
    3: { pos: { x: 23, y: 40 }, role: 'ZAG' },
    4: { pos: { x: 23, y: 25 }, role: 'ZAG' },
    6: { pos: { x: 28, y: 11 }, role: 'LE' },
    5: { pos: { x: 37, y: 39 }, role: 'VOL' },
    8: { pos: { x: 40, y: 24 }, role: 'MC' },
    10: { pos: { x: 48, y: 32.5 }, role: 'MEI' },
    7: { pos: { x: 52.5, y: 56 }, role: 'PD' },
    9: { pos: { x: 64, y: 33 }, role: 'CA' },
    11: { pos: { x: 51, y: 8.5 }, role: 'PE' },
  },
  '4-4-2': {
    1: { pos: { x: 4.5, y: 32.5 }, role: 'GK' },
    2: { pos: { x: 27, y: 54 }, role: 'LD' },
    3: { pos: { x: 22, y: 40 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 25 }, role: 'ZAG' },
    6: { pos: { x: 27, y: 11 }, role: 'LE' },
    7: { pos: { x: 47, y: 55 }, role: 'MD' },
    5: { pos: { x: 40, y: 39 }, role: 'VOL' },
    8: { pos: { x: 40, y: 26 }, role: 'MC' },
    11: { pos: { x: 47, y: 10 }, role: 'ME' },
    10: { pos: { x: 60, y: 39 }, role: 'SA' },
    9: { pos: { x: 65, y: 26 }, role: 'CA' },
  },
  '4-3-3': {
    1: { pos: { x: 4.5, y: 32.5 }, role: 'GK' },
    2: { pos: { x: 27, y: 54 }, role: 'LD' },
    3: { pos: { x: 22, y: 40 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 25 }, role: 'ZAG' },
    6: { pos: { x: 27, y: 11 }, role: 'LE' },
    5: { pos: { x: 37, y: 32.5 }, role: 'VOL' },
    8: { pos: { x: 47, y: 21 }, role: 'MC' },
    10: { pos: { x: 47, y: 44 }, role: 'MC' },
    7: { pos: { x: 65, y: 53 }, role: 'PD' },
    9: { pos: { x: 68, y: 32.5 }, role: 'CA' },
    11: { pos: { x: 65, y: 12 }, role: 'PE' },
  },
  '3-5-2': {
    1: { pos: { x: 4.5, y: 32.5 }, role: 'GK' },
    3: { pos: { x: 22, y: 44 }, role: 'ZAG' },
    5: { pos: { x: 20, y: 32.5 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 21 }, role: 'ZAG' },
    2: { pos: { x: 40, y: 56 }, role: 'ALD' },
    6: { pos: { x: 40, y: 9 }, role: 'ALE' },
    8: { pos: { x: 39, y: 25 }, role: 'VOL' },
    7: { pos: { x: 43, y: 40 }, role: 'MC' },
    10: { pos: { x: 54, y: 32.5 }, role: 'MEI' },
    11: { pos: { x: 64, y: 23 }, role: 'SA' },
    9: { pos: { x: 66, y: 41 }, role: 'CA' },
  },
  '5-3-2': {
    1: { pos: { x: 4.5, y: 32.5 }, role: 'GK' },
    2: { pos: { x: 29, y: 55 }, role: 'ALD' },
    3: { pos: { x: 21, y: 43 }, role: 'ZAG' },
    5: { pos: { x: 19, y: 32.5 }, role: 'ZAG' },
    4: { pos: { x: 21, y: 22 }, role: 'ZAG' },
    6: { pos: { x: 29, y: 10 }, role: 'ALE' },
    7: { pos: { x: 41, y: 45 }, role: 'MC' },
    8: { pos: { x: 39, y: 32.5 }, role: 'VOL' },
    10: { pos: { x: 44, y: 20 }, role: 'MEI' },
    11: { pos: { x: 62, y: 24 }, role: 'SA' },
    9: { pos: { x: 65, y: 40 }, role: 'CA' },
  },
  '4-1-4-1': {
    1: { pos: { x: 4.5, y: 32.5 }, role: 'GK' },
    2: { pos: { x: 27, y: 54 }, role: 'LD' },
    3: { pos: { x: 22, y: 40 }, role: 'ZAG' },
    4: { pos: { x: 22, y: 25 }, role: 'ZAG' },
    6: { pos: { x: 27, y: 11 }, role: 'LE' },
    5: { pos: { x: 35, y: 32.5 }, role: 'VOL' },
    7: { pos: { x: 49, y: 55 }, role: 'MD' },
    8: { pos: { x: 48, y: 24 }, role: 'MC' },
    10: { pos: { x: 50, y: 40 }, role: 'MEI' },
    11: { pos: { x: 49, y: 10 }, role: 'ME' },
    9: { pos: { x: 67, y: 32.5 }, role: 'CA' },
  },
};

export function inferRoleFromPosition(pos: Vec2): string {
  const { x, y } = pos;
  if (x < 28) {
    if (y < 18) return 'LE';
    if (y > 47) return 'LD';
    return 'ZAG';
  }
  if (x < 42) {
    if (y < 18) return 'ALE';
    if (y > 47) return 'ALD';
    return 'VOL';
  }
  if (x < 56) {
    if (y < 18) return 'ME';
    if (y > 47) return 'MD';
    return 'MC';
  }
  if (x < 64) {
    if (y < 18) return 'PE';
    if (y > 47) return 'PD';
    if (x >= 60 && y >= 18 && y <= 47) return 'SA';
    return 'MEI';
  }
  if (y < 18) return 'PE';
  if (y > 47) return 'PD';
  if (y < 27 || y > 38) return 'SA';
  return 'CA';
}

export function applyFormationPreset(
  state: SandboxMatchState,
  formationId: FormationId
): SandboxMatchState {
  const preset = FORMATION_PRESETS[formationId];
  const players = state.players.map((p) => {
    if (p.side !== 'HOME') return p;
    const slot = preset[p.number];
    if (!slot) return p;
    const nextHomePos = { ...slot.pos };
    return {
      ...p,
      role: slot.role,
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
      players.find((p) => p.side === 'HOME' && p.number === 10) ??
      players.find((p) => p.side === 'HOME' && p.number === 9)!;
    ball = {
      ...ball,
      carrierId: carrier.id,
      pos: { x: carrier.pos.x + 1.8, y: carrier.pos.y },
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
  if (playerNumber === 1) return state;

  const clamped: Vec2 = {
    x: clamp(rawPos.x, 14, 78),
    y: clamp(rawPos.y, 6, 59),
  };
  const nextRole = inferRoleFromPosition(clamped);

  let ball = state.ball;
  const players = state.players.map((p) => {
    if (p.side !== 'HOME' || p.number !== playerNumber) return p;
    const moveLive = !state.hasStarted;
    if (moveLive && state.ball.carrierId === p.id) {
      ball = {
        ...state.ball,
        pos: { x: clamped.x + 1.8, y: clamped.y },
      };
    }
    return {
      ...p,
      tacticalHomePos: clamped,
      role: nextRole,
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
