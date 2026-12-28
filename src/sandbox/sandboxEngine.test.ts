import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CALIBRATION_META,
  DECISION_CALIBRATION,
  OFFBALL_RUN_TRIGGERS,
  TRACKING_CALIBRATION,
} from './calibration';
import { applyFormationPreset, movePlayerFormationPos } from './formations';
import {
  computeOffsideLineX,
  createSandboxMatch,
  makeSandboxSubstitution,
  stepSandboxMatch,
} from './matchSimulation';
import { OPPONENT_PROFILES } from './opponents';
import {
  advanceToNextMatch,
  createMatchFromMemory,
  extractBaseLineup,
  extractClubMemory,
} from './persistence';
import { parseSituationalInstruction } from './situationalParser';
import {
  applySituationalRule,
  applyTacticalCommand,
  clearPlayerInstructions,
  findTriggeredInstruction,
  flushQueuedCommands,
  inferCommandFromDrag,
} from './tacticalCommands';
import { applyRoleDirective } from './tacticalVoiceParser';
import {
  applyTeamOrder,
  parseLiveVoiceCommand,
  parseMultiTeamOrdersFromText,
  parseTeamOrderFromText,
  parseVoiceConfirmation,
} from './teamOrders';
import { computeBaseAnchor, swapStarterAndBench } from './teams';
import {
  PITCH_HEIGHT,
  PITCH_MID_X,
  PITCH_MID_Y,
  PITCH_WIDTH,
  PLAYER_RADIUS,
  SANDBOX_MATCH_DURATION_SEC,
  SandboxMatchState,
} from './types';

function makeRng(seedStart = 1234) {
  let seed = seedStart;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

test('full 2-minute sandbox match runs cleanly to 00:00 with valid bounds', () => {
  const rng = makeRng(77);
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };
  assert.equal(state.remainingSec, SANDBOX_MATCH_DURATION_SEC);

  const dt = 1 / 30;
  let steps = 0;
  while (!state.finished && steps < 4200) {
    state = stepSandboxMatch(state, dt, rng);
    steps += 1;

    assert.ok(Number.isFinite(state.ball.pos.x) && Number.isFinite(state.ball.pos.y));
    for (const p of state.players) {
      assert.ok(Number.isFinite(p.pos.x) && Number.isFinite(p.pos.y), `NaN pos for ${p.id}`);
      assert.ok(
        p.pos.x >= 0 && p.pos.x <= PITCH_WIDTH && p.pos.y >= 0 && p.pos.y <= PITCH_HEIGHT,
        `Out of bounds for ${p.id}: ${p.pos.x},${p.pos.y}`
      );
    }
  }

  assert.equal(state.finished, true);
  assert.equal(state.remainingSec, 0);
  assert.ok(state.stats.homePossessionSec + state.stats.awayPossessionSec >= SANDBOX_MATCH_DURATION_SEC - 0.5);
});

test('dragging #11 diagonally between CBs infers RUN_CHANNEL attack drag command', () => {
  const state = createSandboxMatch();
  const cmd = inferCommandFromDrag(state, 11, { x: 80, y: 21 });

  assert.ok(cmd);
  assert.equal(cmd.playerNumber, 11);
  assert.equal(cmd.phase, 'ATTACK');
  assert.equal(cmd.intent, 'RUN_CHANNEL');
  assert.equal(cmd.source, 'DRAG');
  assert.equal(cmd.situation.tag, 'TRANSITION_COUNTER_RUN');
});

test('tacticalIQ comprehension curve matches #7 (1 drag), #9 (2 drags), and #11 (3 drags)', () => {
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };

  const cmd7 = inferCommandFromDrag(state, 7, { x: 80, y: 44 })!;
  const res7 = applyTacticalCommand(state, cmd7);
  assert.equal(res7.outcome, 'LEARNED');
  state = res7.state;

  const cmd9a = inferCommandFromDrag(state, 9, { x: 84, y: 28 })!;
  const res9a = applyTacticalCommand(state, cmd9a);
  assert.equal(res9a.outcome, 'PARTIAL');
  state = { ...res9a.state, elapsedSec: res9a.state.elapsedSec + 1.0 };

  const cmd9b = inferCommandFromDrag(state, 9, { x: 84, y: 28 })!;
  const res9b = applyTacticalCommand(state, cmd9b);
  assert.equal(res9b.outcome, 'LEARNED');
  state = res9b.state;

  const cmd11a = inferCommandFromDrag(state, 11, { x: 80, y: 21 })!;
  const res11a = applyTacticalCommand(state, cmd11a);
  assert.equal(res11a.outcome, 'CONFUSED');
  assert.equal(
    res11a.state.players.find((p) => p.side === 'HOME' && p.number === 11)!.activeOrder,
    null
  );
  state = { ...res11a.state, elapsedSec: res11a.state.elapsedSec + 1.0 };

  const cmd11b = inferCommandFromDrag(state, 11, { x: 80, y: 21 })!;
  const res11b = applyTacticalCommand(state, cmd11b);
  assert.equal(res11b.outcome, 'PARTIAL');
  assert.ok(
    res11b.state.players.find((p) => p.side === 'HOME' && p.number === 11)!.activeOrder !== null
  );
  state = { ...res11b.state, elapsedSec: res11b.state.elapsedSec + 1.0 };

  const cmd11c = inferCommandFromDrag(state, 11, { x: 80, y: 21 })!;
  const res11c = applyTacticalCommand(state, cmd11c);
  assert.equal(res11c.outcome, 'LEARNED');
  assert.equal(res11c.comprehension, 100);
  assert.equal(res11c.state.stats.patternsLearned, 3);

  const cleared = clearPlayerInstructions(res11c.state, 11);
  assert.equal(cleared.stats.patternsLearned, 2);
});

test('pause anti-cheese keeps only one queued command per player and delivers once on unpause', () => {
  let state = createSandboxMatch();
  assert.equal(state.paused, true);

  for (const target of [
    { x: 74, y: 19 },
    { x: 78, y: 20 },
    { x: 82, y: 21 },
  ]) {
    const cmd = inferCommandFromDrag(state, 11, target)!;
    const res = applyTacticalCommand(state, cmd);
    assert.equal(res.outcome, 'QUEUED');
    state = res.state;
  }

  const p11Paused = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.equal(p11Paused.learnedInstructions.length, 0);
  assert.ok(p11Paused.queuedCommand);
  assert.equal(p11Paused.queuedCommand!.targetPoint.x, 82);

  const flushed = flushQueuedCommands(state);
  assert.equal(flushed.delivered.length, 1);
  assert.equal(flushed.delivered[0].playerNumber, 11);
  assert.equal(flushed.delivered[0].outcome, 'CONFUSED');
  assert.equal(flushed.state.stats.commandsGiven, 1);

  const p11After = flushed.state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.equal(p11After.queuedCommand, null);
  assert.equal(p11After.learnedInstructions[0].repetitions, 1);
});

test('learned RUN_CHANNEL auto-triggers from memory on future attacking play', () => {
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };

  for (let i = 0; i < 3; i++) {
    const cmd = inferCommandFromDrag(state, 11, { x: 80, y: 21 })!;
    const res = applyTacticalCommand(state, cmd);
    state = { ...res.state, elapsedSec: res.state.elapsedSec + 1.0 };
  }

  const p11BeforeX = 53;
  const p11BeforeY = 9;
  state = {
    ...state,
    possession: 'HOME',
    players: state.players.map((p) =>
      p.side === 'HOME' && p.number === 11
        ? {
            ...p,
            pos: { x: p11BeforeX, y: p11BeforeY },
            vel: { x: 0, y: 0 },
            activeOrder: null,
            memoryCooldown: 0,
          }
        : p.side === 'HOME' && p.number === 10
          ? { ...p, pos: { x: 50, y: 32 } }
          : p
    ),
    ball: {
      ...state.ball,
      pos: { x: 51.25, y: 32 },
      mode: 'CARRIED',
      carrierId: 'home_10',
      lastTouchSide: 'HOME',
    },
  };

  const p11 = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  const triggered = findTriggeredInstruction(p11, state);
  assert.ok(triggered, 'Expected learned instruction to auto-trigger');
  assert.equal(triggered.fromMemory, true);
  assert.equal(triggered.intent, 'RUN_CHANNEL');
  assert.equal(triggered.status, 'LEARNED');

  const rng = makeRng(99);
  for (let i = 0; i < 25; i++) {
    state = stepSandboxMatch(state, 1 / 30, rng);
  }
  const p11After = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.ok(p11After.pos.x > p11BeforeX + 2, `Expected #11 to sprint forward, got x=${p11After.pos.x}`);
  assert.ok(p11After.pos.y > p11BeforeY + 1, `Expected #11 to cut inward, got y=${p11After.pos.y}`);
});

test('PES formation preset 4-4-2 and dragging ME #11 to second striker updates role to SA', () => {
  let state = createSandboxMatch();
  state = applyFormationPreset(state, '4-4-2');
  assert.equal(state.homeFormation, '4-4-2');

  const p11Initial = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.equal(p11Initial.role, 'ME');

  state = movePlayerFormationPos(state, 11, { x: 68, y: 23 });
  const p11Moved = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.equal(p11Moved.role, 'SA');
  assert.equal(p11Moved.customPositioned, true);
  assert.deepEqual(p11Moved.tacticalHomePos, { x: 68, y: 23 });

  const anchor = computeBaseAnchor(p11Moved, { x: PITCH_MID_X, y: PITCH_MID_Y }, 'HOME');
  assert.ok(anchor.x > 72, `Expected SA #11 anchor upfield, got x=${anchor.x}`);
  assert.ok(anchor.y > 16 && anchor.y < 30, `Expected SA #11 anchor inside, got y=${anchor.y}`);
});

test('GK_EXPOSED_1V1 drag only re-triggers when goalkeeper is exposed 1v1 again', () => {
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };

  state = {
    ...state,
    possession: 'AWAY',
    ball: {
      ...state.ball,
      pos: { x: 20, y: PITCH_MID_Y },
      mode: 'CARRIED',
      carrierId: 'away_9',
      lastTouchSide: 'AWAY',
    },
    players: state.players.map((p) => {
      if (p.side === 'AWAY' && p.number === 9) return { ...p, pos: { x: 18, y: PITCH_MID_Y } };
      if (p.side === 'HOME' && p.number === 3) return { ...p, pos: { x: 32, y: 48 } };
      if (p.side === 'HOME' && p.number !== 1) return { ...p, pos: { x: 48, y: p.pos.y } };
      return p;
    }),
  };

  const cmdA = inferCommandFromDrag(state, 3, { x: 14, y: PITCH_MID_Y })!;
  assert.equal(cmdA.situation.tag, 'GK_EXPOSED_1V1');
  assert.equal(cmdA.intent, 'COVER_GK');
  let res = applyTacticalCommand(state, cmdA);
  state = { ...res.state, elapsedSec: res.state.elapsedSec + 1.0 };

  const cmdB = inferCommandFromDrag(state, 3, { x: 14, y: PITCH_MID_Y })!;
  res = applyTacticalCommand(state, cmdB);
  state = res.state;
  assert.equal(res.outcome, 'LEARNED');

  // Defesa normal organizada (3 defensores atrás da bola) -> NÃO deve voltar!
  state = {
    ...state,
    possession: 'AWAY',
    ball: { ...state.ball, pos: { x: 28, y: PITCH_MID_Y }, mode: 'CARRIED', carrierId: 'away_9', lastTouchSide: 'AWAY' },
    players: state.players.map((p) => {
      if (p.side === 'HOME' && p.number === 3) {
        return { ...p, pos: { x: 44, y: 45 }, activeOrder: null, memoryCooldown: 0 };
      }
      if (p.side === 'HOME' && [2, 4, 6].includes(p.number)) {
        return { ...p, pos: { x: 22, y: p.number === 2 ? 44 : p.number === 4 ? 32 : 26 } };
      }
      return p;
    }),
  };
  const cbSettled = state.players.find((p) => p.side === 'HOME' && p.number === 3)!;
  assert.equal(findTriggeredInstruction(cbSettled, state), null);

  // Goleiro exposto 1x1 de novo -> deve disparar COVER_GK dinâmico!
  state = {
    ...state,
    ball: { ...state.ball, pos: { x: 19, y: 31 }, mode: 'CARRIED', carrierId: 'away_9', lastTouchSide: 'AWAY' },
    players: state.players.map((p) => {
      if (p.side === 'HOME' && p.number === 3) {
        return { ...p, pos: { x: 37, y: 46 }, activeOrder: null, memoryCooldown: 0 };
      }
      if (p.side === 'HOME' && p.number !== 1) return { ...p, pos: { x: 52, y: p.pos.y } };
      return p;
    }),
  };
  const cbExposed = state.players.find((p) => p.side === 'HOME' && p.number === 3)!;
  const triggered = findTriggeredInstruction(cbExposed, state);
  assert.ok(triggered, 'Expected COVER_GK to re-trigger on GK 1v1');
  assert.equal(triggered.intent, 'COVER_GK');
  assert.equal(triggered.targetMode, 'DYNAMIC_COVER_CARRIER');
});

test('PT-BR situational parser translates key user scenarios accurately', () => {
  const state = createSandboxMatch();

  const holdPass = parseSituationalInstruction(
    'o meu nove pegou a bola, se tem o camisa 10 tá passando, eu quero que ele segura e toca quando tiver oportunidade',
    9,
    state
  );
  assert.ok(holdPass);
  assert.equal(holdPass.trigger, 'TEAMMATE_MAKING_RUN');
  assert.equal(holdPass.action, 'HOLD_AND_PASS_ON_OPENING');
  assert.equal(holdPass.targetPlayerNumber, 10);

  const coverGk = parseSituationalInstruction(
    'se o goleiro ficar sozinho, volta pra cobrir',
    3,
    state
  );
  assert.ok(coverGk);
  assert.equal(coverGk.trigger, 'GK_EXPOSED_1V1');
  assert.equal(coverGk.action, 'COVER_GK');

  const runBehind = parseSituationalInstruction(
    'quando o 10 pegar a bola, faz o facão nas costas',
    11,
    state
  );
  assert.ok(runBehind);
  assert.equal(runBehind.trigger, 'TEAMMATE_HAS_BALL');
  assert.equal(runBehind.action, 'RUN_IN_BEHIND');
  assert.equal(runBehind.targetPlayerNumber, 10);
});

test('#9 with learned HOLD_AND_PASS_ON_OPENING holds when blocked and passes to #10 when open', () => {
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };
  const preview = parseSituationalInstruction(
    'se o camisa 10 tá passando, segura e toca quando tiver oportunidade',
    9,
    state
  )!;

  let res = applySituationalRule(state, 9, preview);
  state = { ...res.state, elapsedSec: res.state.elapsedSec + 4.0 };
  res = applySituationalRule(state, 9, preview);
  state = res.state;
  assert.equal(res.outcome, 'LEARNED');

  const setup = (blockerY: number) => ({
    ...state,
    paused: false,
    possession: 'HOME' as const,
    decisionTimer: 0,
    tackleCooldown: 1,
    ball: {
      ...state.ball,
      pos: { x: 59, y: 34 },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED' as const,
      carrierId: 'home_9',
      lastTouchSide: 'HOME' as const,
    },
    players: state.players.map((p) => {
      if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 57, y: 34 }, vel: { x: 2, y: 0 }, holdForTargetTimer: 0 };
      if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 69, y: 23 }, vel: { x: 5, y: 0 } };
      if (p.side === 'AWAY' && p.number === 3) return { ...p, pos: { x: 63, y: blockerY }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number !== 1) return { ...p, pos: { x: 90, y: 55 } };
      return p;
    }),
  });

  const blockedAfter = stepSandboxMatch(setup(28.5), 0.04, makeRng(5));
  assert.equal(blockedAfter.ball.mode, 'CARRIED');
  assert.equal(blockedAfter.ball.carrierId, 'home_9');
  assert.ok(blockedAfter.players.find((p) => p.id === 'home_9')!.holdForTargetTimer > 0);

  const openAfter = stepSandboxMatch(setup(52), 0.04, makeRng(5));
  assert.equal(openAfter.ball.mode, 'IN_FLIGHT');
  assert.equal(openAfter.ball.passTargetId, 'home_10');
});

test('situational rules respect tacticalIQ filter and anti-cheese cooldown', () => {
  let state = { ...createSandboxMatch(), paused: true, hasStarted: true };
  const preview = parseSituationalInstruction(
    'quando o 10 pegar a bola, faz o facão nas costas',
    11,
    state
  )!;

  const r1 = applySituationalRule(state, 11, preview);
  assert.equal(r1.outcome, 'CONFUSED');

  const rSpam = applySituationalRule(r1.state, 11, preview);
  assert.equal(rSpam.outcome, 'COOLDOWN');

  const r2 = applySituationalRule({ ...r1.state, elapsedSec: r1.state.elapsedSec + 4 }, 11, preview);
  assert.equal(r2.outcome, 'PARTIAL');
  const r3 = applySituationalRule({ ...r2.state, elapsedSec: r2.state.elapsedSec + 4 }, 11, preview);
  assert.equal(r3.outcome, 'LEARNED');
});

test('FIFA 105x68 scale guarantees clean kickoff spacing in 4-2-3-1 and 4-4-2', () => {
  assert.equal(PITCH_WIDTH, 105);
  assert.equal(PITCH_HEIGHT, 68);
  assert.ok(PLAYER_RADIUS <= 1.0);

  for (const formation of ['4-2-3-1', '4-4-2'] as const) {
    const state = applyFormationPreset(createSandboxMatch(), formation);
    let minPair = Infinity;
    let pairLabel = '';
    for (let i = 0; i < state.players.length; i++) {
      for (let j = i + 1; j < state.players.length; j++) {
        const a = state.players[i];
        const b = state.players[j];
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
        if (d < minPair) {
          minPair = d;
          pairLabel = `${a.id}<->${b.id}`;
        }
      }
    }
    assert.ok(
      minPair >= 4.5,
      `Expected >= 4.5m kickoff separation in ${formation}, got ${minPair.toFixed(2)}m (${pairLabel})`
    );
  }
});

test('team orders parser and mutual-exclusion groups work cleanly', () => {
  assert.deepEqual(parseTeamOrderFromText('sobe a marcação'), { type: 'SET', orderId: 'HIGH_PRESS' });
  assert.deepEqual(parseTeamOrderFromText('fecha a casinha'), { type: 'SET', orderId: 'LOW_BLOCK' });
  assert.deepEqual(parseTeamOrderFromText('joga aberto pelas pontas'), { type: 'SET', orderId: 'WIDE_PLAY' });
  assert.deepEqual(parseTeamOrderFromText('volta ao normal'), { type: 'CLEAR_ALL' });

  let state = createSandboxMatch();
  state = applyTeamOrder(state, 'HIGH_PRESS');
  state = applyTeamOrder(state, 'WIDE_PLAY');
  assert.equal(state.activeTeamOrders.length, 2);

  // LOW_BLOCK substitui HIGH_PRESS (mesmo grupo HEIGHT), mantendo WIDE_PLAY (grupo WIDTH)
  state = applyTeamOrder(state, 'LOW_BLOCK');
  assert.equal(state.activeTeamOrders.length, 2);
  assert.ok(state.activeTeamOrders.some((o) => o.id === 'LOW_BLOCK'));
  assert.ok(state.activeTeamOrders.some((o) => o.id === 'WIDE_PLAY'));
  assert.ok(!state.activeTeamOrders.some((o) => o.id === 'HIGH_PRESS'));
});

test('unified live voice router distinguishes player rules from team orders', () => {
  const state = createSandboxMatch();

  const playerRun = parseLiveVoiceCommand('onze, faz o facão nas costas', state);
  assert.equal(playerRun.kind, 'PLAYER_RULE');
  if (playerRun.kind === 'PLAYER_RULE') {
    assert.equal(playerRun.playerNumber, 11);
    assert.equal(playerRun.preview.action, 'RUN_IN_BEHIND');
  }

  const playerHold = parseLiveVoiceCommand(
    'camisa 9, se o 10 tá passando segura e toca quando tiver oportunidade',
    state
  );
  assert.equal(playerHold.kind, 'PLAYER_RULE');
  if (playerHold.kind === 'PLAYER_RULE') {
    assert.equal(playerHold.playerNumber, 9);
    assert.equal(playerHold.preview.action, 'HOLD_AND_PASS_ON_OPENING');
    assert.equal(playerHold.preview.targetPlayerNumber, 10);
  }

  const teamPress = parseLiveVoiceCommand('sobe a linha todo mundo', state);
  assert.equal(teamPress.kind, 'TEAM_ORDERS');
  if (teamPress.kind === 'TEAM_ORDERS') {
    assert.ok(teamPress.orderIds.includes('HIGH_PRESS'));
  }
});

test('HIGH_PRESS vs LOW_BLOCK and WIDE_PLAY vs COMPACT_CENTER measurably move anchors', () => {
  const base = createSandboxMatch();
  const mid = base.players.find((p) => p.side === 'HOME' && p.number === 8)!;
  const winger = base.players.find((p) => p.side === 'HOME' && p.number === 7)!;

  const highAnchor = computeBaseAnchor(
    mid,
    { x: PITCH_MID_X, y: PITCH_MID_Y },
    'AWAY',
    [{ id: 'HIGH_PRESS', label: 'Pressão Alta', shortLabel: 'Pressão', group: 'HEIGHT', repetitions: 1, activatedAtSec: 0 }]
  );
  const lowAnchor = computeBaseAnchor(
    mid,
    { x: PITCH_MID_X, y: PITCH_MID_Y },
    'AWAY',
    [{ id: 'LOW_BLOCK', label: 'Bloco Baixo', shortLabel: 'Bloco baixo', group: 'HEIGHT', repetitions: 1, activatedAtSec: 0 }]
  );
  assert.ok(highAnchor.x > lowAnchor.x + 18, `Expected HIGH_PRESS > LOW_BLOCK by >18m, got ${highAnchor.x} vs ${lowAnchor.x}`);

  const wideAnchor = computeBaseAnchor(
    winger,
    { x: PITCH_MID_X, y: PITCH_MID_Y },
    'HOME',
    [{ id: 'WIDE_PLAY', label: 'Jogar Aberto', shortLabel: 'Aberto', group: 'WIDTH', repetitions: 1, activatedAtSec: 0 }]
  );
  const compactAnchor = computeBaseAnchor(
    winger,
    { x: PITCH_MID_X, y: PITCH_MID_Y },
    'HOME',
    [{ id: 'COMPACT_CENTER', label: 'Fechar o Meio', shortLabel: 'Meio fechado', group: 'WIDTH', repetitions: 1, activatedAtSec: 0 }]
  );
  assert.ok(
    Math.abs(wideAnchor.y - PITCH_MID_Y) > Math.abs(compactAnchor.y - PITCH_MID_Y) + 8,
    `Expected WIDE_PLAY wider than COMPACT_CENTER, got y=${wideAnchor.y} vs ${compactAnchor.y}`
  );
});

test('goal scoring resets to center kickoff once without repeating goals (12-0 regression)', () => {
  const rng = makeRng(21);
  let state: SandboxMatchState = {
    ...createSandboxMatch(),
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    players: createSandboxMatch().players.map((p) =>
      p.side === 'AWAY' && p.role === 'GK' ? { ...p, pos: { x: 100.5, y: 55 } } : p
    ),
    ball: {
      ...createSandboxMatch().ball,
      pos: { x: 103.5, y: PITCH_MID_Y },
      vel: { x: 32, y: 0 },
      mode: 'IN_FLIGHT',
      carrierId: null,
      passTargetId: null,
      isShot: true,
      lastTouchSide: 'HOME',
    },
  };

  let sawKickoffReset = false;
  let sawGoalBanner = false;
  const dt = 1 / 30;
  for (let i = 0; i < 120; i++) {
    const hadPending = state.pendingRestart?.kind === 'KICKOFF';
    state = stepSandboxMatch(state, dt, rng);
    if (state.homeScore >= 1 && state.pendingRestart?.kind === 'KICKOFF') {
      sawGoalBanner = true;
    }
    if (hadPending && state.pendingRestart === null) {
      sawKickoffReset = true;
      assert.equal(state.ball.mode, 'CARRIED');
      assert.equal(state.possession, 'AWAY');
      assert.ok(
        Math.abs(state.ball.pos.x - 54.25) < 2.0,
        `Expected ball reset near center (x=54.25), got ${state.ball.pos.x}`
      );
    }
    assert.equal(state.homeScore <= 1, true, `Expected at most 1 goal, got ${state.homeScore} at tick ${i}`);
  }

  assert.equal(sawGoalBanner, true);
  assert.equal(sawKickoffReset, true);
  assert.equal(state.homeScore, 1);
  assert.equal(state.awayScore, 0);
  assert.equal(state.pendingRestart, null);
});

test('FIFA offside flags pass past last defender and awards indirect free kick', () => {
  const base = createSandboxMatch();
  const players = base.players.map((p) => {
    if (p.side === 'HOME' && p.number === 10) {
      return {
        ...p,
        pos: { x: 65, y: PITCH_MID_Y },
        vel: { x: 0, y: 0 },
        attributes: { ...p.attributes, tacticalIQ: 35, passing: 90 },
      };
    }
    if (p.side === 'HOME' && p.number === 9) {
      return { ...p, pos: { x: 82, y: PITCH_MID_Y }, vel: { x: 0, y: 0 }, attributes: { ...p.attributes, tacticalIQ: 40 } };
    }
    if (p.side === 'HOME' && p.role !== 'GK') {
      return { ...p, pos: { x: 18, y: p.pos.y }, vel: { x: 0, y: 0 } };
    }
    if (p.side === 'AWAY' && p.role === 'GK') {
      return { ...p, pos: { x: 101, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    }
    if (p.side === 'AWAY' && p.number === 3) {
      return { ...p, pos: { x: 74, y: 20 }, vel: { x: 0, y: 0 } };
    }
    if (p.side === 'AWAY') {
      return { ...p, pos: { x: 73, y: p.pos.y > PITCH_MID_Y ? 56 : 12 }, vel: { x: 0, y: 0 } };
    }
    return p;
  });

  const lineX = computeOffsideLineX(players, 'HOME');
  assert.ok(Math.abs(lineX - 74) < 0.01, `Expected offside line at 74, got ${lineX}`);

  let state: SandboxMatchState = {
    ...base,
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    decisionTimer: 0,
    tackleCooldown: 1,
    players,
    ball: {
      ...base.ball,
      pos: { x: 66.2, y: PITCH_MID_Y },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'home_10',
      lastTouchSide: 'HOME',
    },
  };

  const rng = () => 0.5;
  state = stepSandboxMatch(state, 1 / 30, rng);
  assert.equal(state.ball.mode, 'IN_FLIGHT');
  assert.equal(state.ball.passTargetId, 'home_9');
  assert.equal(state.ball.offsideFlagged, true);

  let triggeredOffside = false;
  for (let i = 0; i < 60; i++) {
    state = stepSandboxMatch(state, 1 / 30, rng);
    if (state.pendingRestart?.kind === 'OFFSIDE_FK') {
      triggeredOffside = true;
      assert.equal(state.stats.homeOffsides, 1);
      assert.ok(state.offsideLineVisual !== null);
      assert.equal(state.pendingRestart.side, 'AWAY');
      break;
    }
  }
  assert.equal(triggeredOffside, true, 'Expected offside restart when #9 reaches flagged pass');

  // Avança até o fim da cobrança de tiro livre indireto
  for (let i = 0; i < 45; i++) {
    state = stepSandboxMatch(state, 1 / 30, rng);
    if (state.pendingRestart === null) break;
  }
  assert.equal(state.pendingRestart, null);
  assert.equal(state.possession, 'AWAY');
});

test('foul outside box creates direct free kick with 3-player wall and best taker shoots', () => {
  const base = createSandboxMatch();
  const players = base.players.map((p) => {
    if (p.side === 'HOME' && p.number === 9) {
      return { ...p, pos: { x: 80, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    }
    if (p.side === 'HOME' && p.number === 10) {
      return { ...p, pos: { x: 70, y: 30 }, vel: { x: 0, y: 0 } };
    }
    if (p.side === 'AWAY' && p.number === 3) {
      return { ...p, pos: { x: 80.9, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    }
    if (p.side === 'AWAY' && p.role === 'GK') {
      return { ...p, pos: { x: 101, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    }
    if (p.side === 'AWAY') {
      return { ...p, pos: { x: 88, y: p.pos.y }, vel: { x: 0, y: 0 } };
    }
    return p;
  });

  let state: SandboxMatchState = {
    ...base,
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    decisionTimer: 1,
    tackleCooldown: 0,
    players,
    ball: {
      ...base.ball,
      pos: { x: 81.2, y: PITCH_MID_Y },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'home_9',
      lastTouchSide: 'HOME',
    },
  };

  // rng() === 0 força falta e cartão amarelo
  state = stepSandboxMatch(state, 1 / 30, () => 0);
  assert.ok(state.pendingRestart);
  assert.equal(state.pendingRestart.kind, 'FREE_KICK');
  if (state.pendingRestart.kind === 'FREE_KICK') {
    assert.equal(state.pendingRestart.isDirectShot, true);
    assert.equal(state.pendingRestart.takerId, 'home_10');
  }
  assert.equal(state.wallSpots.length, 3);
  assert.equal(state.stats.awayFouls, 1);
  assert.equal(state.stats.awayCards, 1);

  for (let i = 0; i < 60; i++) {
    state = stepSandboxMatch(state, 1 / 30, () => 0.5);
    if (state.pendingRestart === null) break;
  }
  assert.equal(state.pendingRestart, null);
  assert.equal(state.ball.mode, 'IN_FLIGHT');
  assert.equal(state.ball.isShot, true);
  assert.equal(state.stats.homeShots, 1);
});

test('WIDE_PLAY favors wing pass and triggers byline crossing into the box', () => {
  const base = applyTeamOrder(createSandboxMatch(), 'WIDE_PLAY');
  const widePlayers = base.players.map((p) => {
    if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 50, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.number === 8) return { ...p, pos: { x: 56, y: 33 }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.number === 7) return { ...p, pos: { x: 56, y: 60 }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.role !== 'GK') return { ...p, pos: { x: 14, y: p.pos.y }, vel: { x: 0, y: 0 } };
    if (p.side === 'AWAY' && p.role !== 'GK') return { ...p, pos: { x: 94, y: 12 }, vel: { x: 0, y: 0 } };
    return p;
  });

  const passState = stepSandboxMatch(
    {
      ...base,
      paused: false,
      hasStarted: true,
      possession: 'HOME',
      decisionTimer: 0,
      tackleCooldown: 1,
      players: widePlayers,
      ball: {
        ...base.ball,
        pos: { x: 51.2, y: PITCH_MID_Y },
        vel: { x: 0, y: 0 },
        mode: 'CARRIED',
        carrierId: 'home_10',
        lastTouchSide: 'HOME',
      },
    },
    1 / 30,
    () => 0.5
  );
  assert.equal(passState.ball.mode, 'IN_FLIGHT');
  assert.equal(passState.ball.passTargetId, 'home_7');

  const crossPlayers = base.players.map((p) => {
    if (p.side === 'HOME' && p.number === 7) return { ...p, pos: { x: 86, y: 60 }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 90, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.role !== 'GK') return { ...p, pos: { x: 35, y: p.pos.y }, vel: { x: 0, y: 0 } };
    if (p.side === 'AWAY' && p.role !== 'GK') return { ...p, pos: { x: 75, y: 14 }, vel: { x: 0, y: 0 } };
    return p;
  });

  const crossState = stepSandboxMatch(
    {
      ...base,
      paused: false,
      hasStarted: true,
      possession: 'HOME',
      decisionTimer: 0,
      tackleCooldown: 1,
      players: crossPlayers,
      ball: {
        ...base.ball,
        pos: { x: 87.2, y: 60 },
        vel: { x: 0, y: 0 },
        mode: 'CARRIED',
        carrierId: 'home_7',
        lastTouchSide: 'HOME',
      },
    },
    1 / 30,
    () => 0.5
  );
  assert.equal(crossState.ball.mode, 'IN_FLIGHT');
  assert.equal(crossState.ball.passTargetId, 'home_9');
  assert.equal(crossState.players.find((p) => p.id === 'home_7')!.activeRuleHint, 'Cruzamento');
});

test('multi-order PT-BR parser and Assistant Coach voice confirmations work', () => {
  assert.deepEqual(parseMultiTeamOrdersFromText('sobe a marcação e joga por fora'), {
    type: 'SET',
    orderIds: ['HIGH_PRESS', 'WIDE_PLAY'],
  });
  assert.equal(parseVoiceConfirmation('sim, manda ver'), 'CONFIRM');
  assert.equal(parseVoiceConfirmation('não, cancela'), 'CANCEL');
  assert.equal(parseVoiceConfirmation('precisamos acertar a saída de bola pela esquerda agora'), null);
});

test('makeSandboxSubstitution swaps bench specialist into starter slot cleanly', () => {
  const base = createSandboxMatch();
  const starter11 = base.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  const bench15 = base.bench.find((p) => p.number === 15)!;
  assert.equal(bench15.attributes.freeKick, 95);

  const subbed = makeSandboxSubstitution(base, starter11.id, bench15.id);
  const newStarter = subbed.players.find((p) => p.side === 'HOME' && p.number === 15)!;
  assert.ok(newStarter);
  assert.equal(newStarter.attributes.freeKick, 95);
  assert.deepEqual(newStarter.tacticalHomePos, starter11.tacticalHomePos);
  assert.equal(subbed.bench.some((b) => b.number === 15), false);
  assert.equal(subbed.bench.some((b) => b.number === 11), false);
  assert.equal(subbed.players.some((p) => p.side === 'HOME' && p.number === 11), false);
  assert.equal(subbed.bench.length, base.bench.length - 1);
  assert.equal(subbed.subsUsed, 1);
});

test('exact user multi-clause voice sentence parses FULLBACKS overlap and WINGERS invert with zero bogus team orders', () => {
  const state = createSandboxMatch();
  const phrase =
    'Eu quero que quando meu time estiver no ataque, os dois laterais subam para apoiar, como se fossem pontas, e os pontas cortem para dentro para dar espaço para os laterais subirem e os pontas apoiarem ali na criação e no ataque na parte central.';

  const res = parseLiveVoiceCommand(phrase, state);
  assert.equal(res.kind, 'COMPOSITE_TACTIC');
  if (res.kind === 'COMPOSITE_TACTIC') {
    assert.deepEqual(res.teamOrders, []);
    assert.equal(res.roleDirectives.length, 2);

    const fullbacks = res.roleDirectives.find((d) => d.targetGroup === 'FULLBACKS');
    const wingers = res.roleDirectives.find((d) => d.targetGroup === 'WINGERS');
    assert.ok(fullbacks, 'Expected FULLBACKS directive');
    assert.equal(fullbacks!.behavior, 'OVERLAP_AS_WINGER');
    assert.equal(fullbacks!.phase, 'ATTACK');

    assert.ok(wingers, 'Expected WINGERS directive');
    assert.equal(wingers!.behavior, 'INVERT_INSIDE');
    assert.equal(wingers!.phase, 'ATTACK');
  }
});

test('multi-clause parser handles defensive mids drop, defensive tracking/pressing, and rejects unrecognized group clauses', () => {
  const state = createSandboxMatch();

  const dm = parseLiveVoiceCommand('no ataque, o volante desce entre os zagueiros', state);
  assert.equal(dm.kind, 'COMPOSITE_TACTIC');
  if (dm.kind === 'COMPOSITE_TACTIC') {
    assert.equal(dm.roleDirectives[0]?.targetGroup, 'DEFENSIVE_MIDS');
    assert.equal(dm.roleDirectives[0]?.behavior, 'DROP_BETWEEN_CBS');
  }

  const def = parseLiveVoiceCommand(
    'sem a bola, os atacantes pressionam e os pontas voltam pra marcar',
    state
  );
  assert.equal(def.kind, 'COMPOSITE_TACTIC');
  if (def.kind === 'COMPOSITE_TACTIC') {
    assert.ok(
      def.roleDirectives.some(
        (d) => d.targetGroup === 'STRIKERS' && d.behavior === 'PRESS_HIGH_GROUP' && d.phase === 'DEFENSE'
      )
    );
    assert.ok(
      def.roleDirectives.some(
        (d) => d.targetGroup === 'WINGERS' && d.behavior === 'TRACK_BACK_DEFENSE' && d.phase === 'DEFENSE'
      )
    );
  }

  const ambiguous = parseLiveVoiceCommand('os laterais fazem aquela jogada estranha', state);
  assert.equal(ambiguous.kind, 'UNRECOGNIZED');
});

test('OVERLAP_AS_WINGER and INVERT_INSIDE measurably reposition #6 LE and #11 PE (overriding default wing behavior)', () => {
  let state = createSandboxMatch();
  const parsed = parseLiveVoiceCommand(
    'no ataque, os laterais subam como pontas e os pontas cortem para dentro',
    state
  );
  assert.equal(parsed.kind, 'COMPOSITE_TACTIC');
  if (parsed.kind === 'COMPOSITE_TACTIC') {
    for (const d of parsed.roleDirectives) {
      state = applyRoleDirective(state, d);
    }
  }

  const le = state.players.find((p) => p.side === 'HOME' && p.number === 6)!;
  const pe = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;

  const baseAnchorLE = computeBaseAnchor(le, { x: PITCH_MID_X, y: PITCH_MID_Y }, 'HOME', [], []);
  const overlapAnchorLE = computeBaseAnchor(le, { x: PITCH_MID_X, y: PITCH_MID_Y }, 'HOME', [], state.roleDirectives);
  assert.ok(
    overlapAnchorLE.x > baseAnchorLE.x + 12,
    `Expected overlapping #6 LE to push high, got ${overlapAnchorLE.x} vs ${baseAnchorLE.x}`
  );
  assert.ok(
    Math.abs(overlapAnchorLE.y - PITCH_MID_Y) > 20,
    `Expected overlapping #6 LE wide on flank, got y=${overlapAnchorLE.y}`
  );

  const baseAnchorPE = computeBaseAnchor(pe, { x: PITCH_MID_X, y: PITCH_MID_Y }, 'HOME', [], []);
  const invertedAnchorPE = computeBaseAnchor(pe, { x: PITCH_MID_X, y: PITCH_MID_Y }, 'HOME', [], state.roleDirectives);
  assert.ok(
    Math.abs(invertedAnchorPE.y - PITCH_MID_Y) < Math.abs(baseAnchorPE.y - PITCH_MID_Y) - 6,
    `Expected inverted #11 PE to cut inside (override default wing), got y=${invertedAnchorPE.y} vs ${baseAnchorPE.y}`
  );
});

test('all 5 opponent profiles have valid >= 4.5m kickoff spacing vs 4-2-3-1 and 4-4-2, and distinct styles', () => {
  assert.equal(OPPONENT_PROFILES.length, 5);

  for (let oppIdx = 0; oppIdx < OPPONENT_PROFILES.length; oppIdx++) {
    for (const formation of ['4-2-3-1', '4-4-2'] as const) {
      const state = applyFormationPreset(createSandboxMatch(oppIdx), formation);
      let minPair = Infinity;
      let pairLabel = '';
      for (let i = 0; i < state.players.length; i++) {
        for (let j = i + 1; j < state.players.length; j++) {
          const a = state.players[i];
          const b = state.players[j];
          const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
          if (d < minPair) {
            minPair = d;
            pairLabel = `${a.id}<->${b.id}`;
          }
        }
      }
      assert.ok(
        minPair >= 4.5,
        `Expected >= 4.5m spacing for ${state.opponent.id} (${state.opponent.formation}) vs ${formation}, got ${minPair.toFixed(2)}m (${pairLabel})`
      );
    }
  }

  // Verifica que 3-5-2 (alas + WIDE_PLAY) ataca mais aberto que 4-4-1-1 (compacto + pontas por dentro)
  const alas = createSandboxMatch(1);
  const central = createSandboxMatch(2);
  const avgWidth = (s: SandboxMatchState) => {
    const outfield = s.players.filter((p) => p.side === 'AWAY' && p.role !== 'GK');
    return (
      outfield.reduce((acc, p) => {
        const anchor = computeBaseAnchor(
          p,
          { x: PITCH_MID_X, y: PITCH_MID_Y },
          'AWAY',
          s.opponentTeamOrders,
          s.opponentRoleDirectives
        );
        return acc + Math.abs(anchor.y - PITCH_MID_Y);
      }, 0) / outfield.length
    );
  };
  assert.ok(avgWidth(alas) > avgWidth(central) + 1.5, 'Expected 3-5-2 wider than 4-4-1-1');
  assert.ok(alas.opponentTeamOrders.some((o) => o.id === 'WIDE_PLAY'));
  assert.ok(central.opponentTeamOrders.some((o) => o.id === 'COMPACT_CENTER'));
});

test('club tactical memory persists formation, swapped starter, role directives, learned rules, and rotates rivals', () => {
  let state = applyFormationPreset(createSandboxMatch(0), '4-4-2');
  state = movePlayerFormationPos(state, 11, { x: 68, y: 23 });
  const starter8 = state.players.find((p) => p.side === 'HOME' && p.number === 8)!;
  const bench15 = state.bench.find((b) => b.number === 15)!;
  state = swapStarterAndBench(state, starter8.id, bench15.id, true);
  const baseLineup = extractBaseLineup(state);

  const voice = parseLiveVoiceCommand('no ataque, os laterais subam como pontas e os pontas cortem para dentro', state);
  assert.equal(voice.kind, 'COMPOSITE_TACTIC');
  if (voice.kind === 'COMPOSITE_TACTIC') {
    for (const d of voice.roleDirectives) state = applyRoleDirective(state, d);
  }
  state = applyTeamOrder(state, 'HIGH_PRESS');

  const rulePreview = parseSituationalInstruction(
    'quando o 10 pegar a bola, faz o facão nas costas',
    7,
    state
  )!;
  state = applySituationalRule(state, 7, rulePreview).state;

  // Simula cartão amarelo e uma substituição em jogo (não deve perder o titular base no próximo jogo)
  state = {
    ...state,
    homeScore: 2,
    awayScore: 1,
    finished: true,
    players: state.players.map((p) =>
      p.side === 'HOME' && p.number === 5 ? { ...p, yellowCards: 1 } : p
    ),
  };

  const memory = extractClubMemory(state, baseLineup);
  const rehydrated = createMatchFromMemory(memory);
  assert.equal(rehydrated.homeFormation, '4-4-2');
  assert.ok(rehydrated.players.some((p) => p.side === 'HOME' && p.number === 15));
  assert.equal(rehydrated.roleDirectives.length, 2);

  const nextMatch = advanceToNextMatch(state, baseLineup, false);
  assert.equal(nextMatch.matchNumber, 2);
  assert.equal(nextMatch.opponentIndex, 1);
  assert.equal(nextMatch.opponent.formation, '3-5-2');
  assert.equal(nextMatch.homeFormation, '4-4-2');
  assert.equal(nextMatch.homeScore, 0);
  assert.equal(nextMatch.awayScore, 0);
  assert.equal(nextMatch.subsUsed, 0);
  assert.equal(nextMatch.matchHistory.length, 1);
  assert.equal(nextMatch.matchHistory[0].homeScore, 2);
  assert.equal(nextMatch.matchHistory[0].awayScore, 1);
  assert.equal(nextMatch.players.find((p) => p.side === 'HOME' && p.number === 5)!.yellowCards, 0);
  assert.equal(nextMatch.players.find((p) => p.side === 'HOME' && p.number === 11)!.role, 'SA');
  assert.equal(nextMatch.players.find((p) => p.side === 'HOME' && p.number === 7)!.situationalRules.length, 1);
  assert.equal(nextMatch.roleDirectives.length, 2);
  assert.equal(nextMatch.activeTeamOrders.length, 1);
});

test('full 2-minute simulations against 3-5-2 and 4-4-1-1 finish cleanly within bounds', () => {
  for (const oppIdx of [1, 2]) {
    const rng = makeRng(200 + oppIdx);
    let state: SandboxMatchState = {
      ...createSandboxMatch(oppIdx),
      paused: false,
      hasStarted: true,
    };
    let steps = 0;
    while (!state.finished && steps < 4200) {
      state = stepSandboxMatch(state, 1 / 30, rng);
      steps += 1;
      for (const p of state.players) {
        assert.ok(Number.isFinite(p.pos.x) && Number.isFinite(p.pos.y));
        assert.ok(p.pos.x >= 0 && p.pos.x <= PITCH_WIDTH && p.pos.y >= 0 && p.pos.y <= PITCH_HEIGHT);
      }
    }
    assert.equal(state.finished, true);
    assert.equal(state.remainingSec, 0);
  }
});

test('calibration constants from Metrica, SkillCorner, and StatsBomb stay within valid physical bounds', () => {
  assert.ok(CALIBRATION_META.metricaFrames > 10000);
  assert.ok(CALIBRATION_META.skillCornerOffBallRuns > 500);
  assert.ok(CALIBRATION_META.statsBombPasses > 2000);

  assert.ok(TRACKING_CALIBRATION.ballShiftXAttack > 0.25 && TRACKING_CALIBRATION.ballShiftXAttack < 0.65);
  assert.ok(TRACKING_CALIBRATION.ballShiftXDefense >= TRACKING_CALIBRATION.ballShiftXAttack);
  assert.ok(TRACKING_CALIBRATION.wideWidthP75M > TRACKING_CALIBRATION.compactWidthP25M);

  assert.ok(DECISION_CALIBRATION.shootRangeM >= 18 && DECISION_CALIBRATION.shootRangeM <= 27);
  assert.ok(DECISION_CALIBRATION.finalThirdCrossProb >= 0.45 && DECISION_CALIBRATION.finalThirdCrossProb <= 0.9);
  assert.ok(DECISION_CALIBRATION.shortPassMaxM >= 18 && DECISION_CALIBRATION.shortPassMaxM <= 28);
  assert.ok(OFFBALL_RUN_TRIGGERS.farPostCooldownSec > 3 && OFFBALL_RUN_TRIGGERS.supportCooldownSec > 3);
});

test('SkillCorner far-post trigger fires when ball is wide in final third without overwriting manual orders', () => {
  const base = createSandboxMatch();
  const players = base.players.map((p) => {
    if (p.side === 'HOME' && p.number === 11) {
      return { ...p, pos: { x: 80, y: 8 }, vel: { x: 0, y: 0 }, memoryCooldown: 0 };
    }
    if (p.side === 'HOME' && p.number === 7) {
      return { ...p, pos: { x: 64, y: 56 }, vel: { x: 0, y: 0 }, activeOrder: null, memoryCooldown: 0 };
    }
    if (p.side === 'HOME' && p.role !== 'GK') {
      return { ...p, pos: { x: 35, y: p.pos.y }, vel: { x: 0, y: 0 }, memoryCooldown: 5 };
    }
    if (p.side === 'AWAY' && p.role !== 'GK') {
      return { ...p, pos: { x: 92, y: 20 }, vel: { x: 0, y: 0 } };
    }
    return p;
  });

  const state: SandboxMatchState = {
    ...base,
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    decisionTimer: 1,
    tackleCooldown: 1,
    players,
    ball: {
      ...base.ball,
      pos: { x: 81.2, y: 8 },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'home_11',
      lastTouchSide: 'HOME',
    },
  };

  const afterAuto = stepSandboxMatch(state, 1 / 30, () => 0.5);
  const p7Auto = afterAuto.players.find((p) => p.id === 'home_7')!;
  assert.ok(p7Auto.activeOrder, 'Expected opposite winger #7 to trigger automatic far-post run');
  assert.equal(p7Auto.activeOrder!.instructionId, 'auto_far_post');
  assert.equal(p7Auto.activeRuleHint, '2ª trave');
  assert.ok(p7Auto.activeOrder!.target.x > 88);

  // Ordem manual do técnico NÃO pode ser sobrescrita pelo gatilho automático
  const withManual: SandboxMatchState = {
    ...state,
    players: players.map((p) =>
      p.id === 'home_7'
        ? {
            ...p,
            activeOrder: {
              instructionId: 'manual_order',
              intent: 'HOLD_POSITION',
              phase: 'ATTACK',
              targetMode: 'BLENDED_TARGET',
              origin: { x: 64, y: 56 },
              target: { x: 60, y: 56 },
              delayRemaining: 0,
              durationRemaining: 4,
              fromMemory: false,
              status: 'LEARNED',
            },
          }
        : p
    ),
  };
  const afterManual = stepSandboxMatch(withManual, 1 / 30, () => 0.5);
  const p7Manual = afterManual.players.find((p) => p.id === 'home_7')!;
  assert.equal(p7Manual.activeOrder!.instructionId, 'manual_order');
});

test('calibrated 2-minute match telemetry shows realistic block width and balanced shooting', () => {
  const rng = makeRng(42);
  let state: SandboxMatchState = {
    ...createSandboxMatch(0),
    paused: false,
    hasStarted: true,
  };
  const widths: number[] = [];
  let steps = 0;
  while (!state.finished && steps < 4200) {
    state = stepSandboxMatch(state, 1 / 30, rng);
    steps += 1;
    if (steps % 30 === 0 && !state.pendingRestart) {
      const ys = state.players
        .filter((p) => p.side === 'HOME' && !p.sentOff && p.role !== 'GK')
        .map((p) => p.pos.y);
      widths.push(Math.max(...ys) - Math.min(...ys));
    }
  }
  const avgWidth = widths.reduce((a, b) => a + b, 0) / Math.max(1, widths.length);
  assert.ok(avgWidth >= 30 && avgWidth <= 62, `Expected realistic avg HOME block width (30..62m), got ${avgWidth.toFixed(1)}m`);
  assert.ok(state.stats.homeShots + state.stats.awayShots <= 45, `Too many shots for 2-min match: ${state.stats.homeShots}+${state.stats.awayShots}`);
});

test('negative order "não chutar de fora da área" parses for team & player and blocks long shots in simulation', () => {
  const state = createSandboxMatch();

  const teamCmd = parseLiveVoiceCommand('Não chutar de fora da área', state);
  assert.equal(teamCmd.kind, 'TEAM_ORDERS');
  if (teamCmd.kind === 'TEAM_ORDERS') {
    assert.deepEqual(teamCmd.orderIds, ['NO_LONG_SHOTS']);
  }

  const playerCmd = parseSituationalInstruction('Não chutar de fora da área', 10, state);
  assert.ok(playerCmd);
  assert.equal(playerCmd.trigger, 'OUTSIDE_BOX');
  assert.equal(playerCmd.action, 'NO_LONG_SHOTS');
  assert.equal(playerCmd.polarity, 'NEGATIVE');

  // Em jogo: #10 a 22m do gol com espaço normalmente chuta; com NO_LONG_SHOTS não deve arriscar de fora
  const setup = (withNoLongShots: boolean): SandboxMatchState => {
    const base = withNoLongShots ? applyTeamOrder(createSandboxMatch(), 'NO_LONG_SHOTS') : createSandboxMatch();
    return {
      ...base,
      paused: false,
      hasStarted: true,
      possession: 'HOME',
      decisionTimer: 0,
      tackleCooldown: 1,
      players: base.players.map((p) => {
        if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 83, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
        if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 91, y: 26 }, vel: { x: 0, y: 0 } };
        if (p.side === 'HOME' && p.role !== 'GK') return { ...p, pos: { x: 40, y: p.pos.y }, vel: { x: 0, y: 0 } };
        if (p.side === 'AWAY' && p.role !== 'GK') return { ...p, pos: { x: 96, y: 55 }, vel: { x: 0, y: 0 } };
        return p;
      }),
      ball: {
        ...base.ball,
        pos: { x: 84.2, y: PITCH_MID_Y },
        vel: { x: 0, y: 0 },
        mode: 'CARRIED',
        carrierId: 'home_10',
        lastTouchSide: 'HOME',
      },
    };
  };

  const withoutOrder = stepSandboxMatch(setup(false), 1 / 30, () => 0.5);
  assert.equal(withoutOrder.ball.isShot, true, 'Expected shot from 22m without NO_LONG_SHOTS');

  const withOrder = stepSandboxMatch(setup(true), 1 / 30, () => 0.5);
  assert.equal(withOrder.ball.isShot, false, 'Expected NO_LONG_SHOTS to prevent shot from 22m');
  assert.equal(withOrder.stats.homeShots, 0);
});

test('multi-player command "meu 10 e meu 11, quando for fazer a pressão, não vai junto, fechem as linhas de passe" parses and applies containment', () => {
  const base = createSandboxMatch();
  const phrase = 'Meu 10 e meu 11, quando for fazer a pressão, não vai junto, fechem as linhas de passe';

  const parsed = parseLiveVoiceCommand(phrase, base);
  assert.equal(parsed.kind, 'PLAYER_RULES');
  if (parsed.kind !== 'PLAYER_RULES') return;

  assert.deepEqual(parsed.playerNumbers, [10, 11]);
  assert.equal(parsed.preview.trigger, 'TEAM_PRESSING');
  assert.equal(parsed.preview.action, 'COVER_PASSING_LANES');
  assert.equal(parsed.preview.polarity, 'NEGATIVE');
  assert.equal(parsed.preview.targetPlayerNumber, null);

  // Aplica a regra e reforça até aprender (LEARNED) para #10 e #11
  let state = applyTeamOrder(base, 'HIGH_PRESS');
  for (const num of parsed.playerNumbers) {
    for (let rep = 0; rep < 3; rep++) {
      const res = applySituationalRule({ ...state, elapsedSec: state.elapsedSec + 4 }, num, parsed.preview);
      state = res.state;
    }
  }

  // Também garante suporte a listas com vírgula e diretivas de setor negativas
  const multiList = parseLiveVoiceCommand('camisas 7, 9 e 11, não chutem de fora da área', base);
  assert.equal(multiList.kind, 'PLAYER_RULES');
  if (multiList.kind === 'PLAYER_RULES') {
    assert.deepEqual(multiList.playerNumbers, [7, 9, 11]);
    assert.equal(multiList.preview.action, 'NO_LONG_SHOTS');
    assert.equal(multiList.preview.polarity, 'NEGATIVE');
  }

  const sectorCover = parseLiveVoiceCommand('sem a bola, os meias fechem as linhas de passe', base);
  assert.equal(sectorCover.kind, 'COMPOSITE_TACTIC');
  if (sectorCover.kind === 'COMPOSITE_TACTIC') {
    assert.equal(sectorCover.roleDirectives[0]?.targetGroup, 'MIDFIELDERS');
    assert.equal(sectorCover.roleDirectives[0]?.behavior, 'COVER_PASSING_LANES');
  }

  // Simula pressão defensiva: #10 e #11 devem fechar linha de passe (não dar bote junto com #9)
  const defendingState: SandboxMatchState = {
    ...state,
    paused: false,
    hasStarted: true,
    possession: 'AWAY',
    decisionTimer: 1,
    tackleCooldown: 1,
    players: state.players.map((p) => {
      if (p.side === 'AWAY' && p.number === 5) return { ...p, pos: { x: 60, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number === 8) return { ...p, pos: { x: 52, y: 20 }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number === 7) return { ...p, pos: { x: 54, y: 48 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 58, y: 28 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.number === 11) return { ...p, pos: { x: 59, y: 40 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 62, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.number === 8) return { ...p, pos: { x: 50, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
      return p;
    }),
    ball: {
      ...state.ball,
      pos: { x: 58.8, y: PITCH_MID_Y },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'away_5',
      lastTouchSide: 'AWAY',
    },
  };

  const stepped = stepSandboxMatch(defendingState, 1 / 30, () => 0.5);
  const p10 = stepped.players.find((p) => p.id === 'home_10')!;
  const p11 = stepped.players.find((p) => p.id === 'home_11')!;
  assert.equal(p10.activeRuleHint, 'Fechando passe');
  assert.equal(p11.activeRuleHint, 'Fechando passe');
});

test('Bloco 2: ground pass is intercepted by volante in lane while lofted pass (z > 1.85m) flies cleanly over him', () => {
  const buildPassScenario = (z: number, vz: number, trajectoryKind: 'GROUND' | 'LOFTED'): SandboxMatchState => {
    const base = createSandboxMatch(0);
    return {
      ...base,
      paused: false,
      hasStarted: true,
      possession: 'HOME',
      tackleCooldown: 0,
      decisionTimer: 1,
      players: base.players.map((p) => {
        if (p.side === 'HOME' && p.number === 6) return { ...p, pos: { x: 40, y: 34 }, vel: { x: 0, y: 0 } };
        if (p.side === 'HOME' && p.number === 7) return { ...p, pos: { x: 70, y: 34 }, vel: { x: 0, y: 0 } };
        if (p.side === 'HOME' && p.role !== 'GK') return { ...p, pos: { x: 25, y: p.pos.y }, vel: { x: 0, y: 0 } };
        // Volante adversário exatamente na linha do passe em x=52, y=34
        if (p.side === 'AWAY' && p.number === 5) return { ...p, pos: { x: 52, y: 34 }, vel: { x: 0, y: 0 } };
        if (p.side === 'AWAY' && p.role !== 'GK') return { ...p, pos: { x: 88, y: p.pos.y }, vel: { x: 0, y: 0 } };
        return p;
      }),
      ball: {
        ...base.ball,
        pos: { x: 50.8, y: 34 },
        vel: { x: 18, y: 0 },
        z,
        vz,
        trajectoryKind,
        mode: 'IN_FLIGHT',
        carrierId: null,
        passTargetId: 'home_7',
        lastTouchSide: 'HOME',
        isShot: false,
      },
    };
  };

  // Passe rasteiro (z=0): volante #5 deve interceptar
  let groundState = buildPassScenario(0, 0, 'GROUND');
  for (let i = 0; i < 6; i++) {
    groundState = stepSandboxMatch(groundState, 1 / 30, () => 0.15);
  }
  assert.equal(groundState.ball.lastTouchSide, 'AWAY', 'Expected volante #5 to intercept low ground pass');

  // Passe alto / virada (z=2.8m, vz=4.0): deve passar por cima do volante #5 sem interceptação
  let loftedState = buildPassScenario(2.8, 4.0, 'LOFTED');
  for (let i = 0; i < 6; i++) {
    loftedState = stepSandboxMatch(loftedState, 1 / 30, () => 0.15);
  }
  assert.equal(loftedState.ball.lastTouchSide, 'HOME', 'Expected high lofted pass to clear intermediate volante');
  assert.ok(loftedState.ball.pos.x > 53.5, `Expected lofted ball to travel past x=52, got ${loftedState.ball.pos.x.toFixed(1)}`);
  assert.ok(loftedState.ball.z > 1.85, `Expected lofted ball still airborne over marker, got z=${loftedState.ball.z.toFixed(2)}`);
});

test('Bloco 1: set pieces handle intermediate free kick with wall/cross, corner kick on defender endline touch, and throw-in with pause', () => {
  // 1) Falta na intermediária lateral (~36m do gol) -> barreira de 2 + cruzamento aéreo na área
  const fkBase = createSandboxMatch(0);
  let fkState: SandboxMatchState = {
    ...fkBase,
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    tackleCooldown: 0,
    decisionTimer: 1,
    players: fkBase.players.map((p) => {
      if (p.side === 'HOME' && p.number === 11) return { ...p, pos: { x: 74, y: 12 }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number === 2) return { ...p, pos: { x: 75, y: 12.2 }, vel: { x: 0, y: 0 } };
      return p;
    }),
    ball: {
      ...fkBase.ball,
      pos: { x: 75.1, y: 12 },
      mode: 'CARRIED',
      carrierId: 'home_11',
      lastTouchSide: 'HOME',
    },
  };
  fkState = stepSandboxMatch(fkState, 1 / 30, () => 0.01);
  assert.equal(fkState.pendingRestart?.kind, 'FREE_KICK');
  if (fkState.pendingRestart?.kind === 'FREE_KICK') {
    assert.equal(fkState.pendingRestart.decision, 'CROSS');
    assert.equal(fkState.wallSpots.length, 2);
  }
  assert.ok(fkState.restartTimer >= 1.2);
  for (let i = 0; i < 60 && fkState.pendingRestart; i++) {
    fkState = stepSandboxMatch(fkState, 1 / 30, () => 0.4);
  }
  assert.equal(fkState.pendingRestart, null);
  assert.equal(fkState.ball.mode, 'IN_FLIGHT');
  assert.equal(fkState.ball.trajectoryKind, 'CROSS');
  assert.ok(fkState.ball.vz > 6, `Expected lofted free-kick cross vz > 6, got ${fkState.ball.vz}`);

  // 2) Bola tocada por defensor saindo pela linha de fundo fora do gol -> ESCANTEIO com pausa e cruzamento
  const cornerBase = createSandboxMatch(0);
  let cornerState: SandboxMatchState = {
    ...cornerBase,
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    ball: {
      ...cornerBase.ball,
      pos: { x: 104.2, y: 18 },
      vel: { x: 18, y: -4 },
      z: 0.4,
      vz: 1.0,
      mode: 'LOOSE',
      carrierId: null,
      lastTouchSide: 'AWAY',
    },
  };
  cornerState = stepSandboxMatch(cornerState, 1 / 30, () => 0.5);
  assert.equal(cornerState.pendingRestart?.kind, 'CORNER');
  assert.equal(cornerState.stats.homeCorners, 1);
  assert.equal(cornerState.eventBanner?.kind, 'CORNER');
  for (let i = 0; i < 55 && cornerState.pendingRestart; i++) {
    cornerState = stepSandboxMatch(cornerState, 1 / 30, () => 0.5);
  }
  assert.equal(cornerState.pendingRestart, null);
  assert.equal(cornerState.ball.mode, 'IN_FLIGHT');
  assert.equal(cornerState.ball.offsideFlagged, false);

  // 3) Bola saindo pela linha lateral -> LATERAL com pausa e cobrança sem impedimento
  const throwBase = createSandboxMatch(0);
  let throwState: SandboxMatchState = {
    ...throwBase,
    paused: false,
    hasStarted: true,
    possession: 'AWAY',
    ball: {
      ...throwBase.ball,
      pos: { x: 58, y: 0.8 },
      vel: { x: 2, y: -15 },
      mode: 'LOOSE',
      carrierId: null,
      lastTouchSide: 'AWAY',
    },
  };
  throwState = stepSandboxMatch(throwState, 1 / 30, () => 0.5);
  assert.equal(throwState.pendingRestart?.kind, 'THROW_IN');
  assert.equal(throwState.stats.homeThrowIns, 1);
  assert.equal(throwState.eventBanner?.kind, 'THROW_IN');
  for (let i = 0; i < 40 && throwState.pendingRestart; i++) {
    throwState = stepSandboxMatch(throwState, 1 / 30, () => 0.5);
  }
  assert.equal(throwState.pendingRestart, null);
  assert.equal(throwState.ball.mode, 'IN_FLIGHT');
  assert.equal(throwState.ball.offsideFlagged, false);
});

test('Bloco 3: all 5 opponent blocks stay compact outside own penalty box at midfield and autonomous runs vary naturally', () => {
  // 1) Quando HOME tem a bola no meio-campo (x=52), a linha defensiva de todos os 5 rivais fica fora da própria área (< 87.5m)
  for (let oppIdx = 0; oppIdx < 5; oppIdx++) {
    const state = createSandboxMatch(oppIdx);
    const defenders = state.players.filter(
      (p) => p.side === 'AWAY' && ['ZAG', 'LD', 'LE', 'ALD', 'ALE'].includes(p.role)
    );
    const anchors = defenders.map((d) =>
      computeBaseAnchor(d, { x: 52, y: PITCH_MID_Y }, 'HOME', state.opponentTeamOrders, state.opponentRoleDirectives)
    );
    const avgDefX = anchors.reduce((sum, a) => sum + a.x, 0) / anchors.length;
    assert.ok(
      avgDefX < 87.5,
      `Opponent #${oppIdx} (${state.opponent.shortName}) backline trapped too deep inside box at midfield: avgX=${avgDefX.toFixed(1)}`
    );
  }

  // 2) Gatilhos aprendidos com rng variam organicamente (não disparam 100% roboticamente nem no mesmo pixel)
  let base = { ...createSandboxMatch(), paused: false, hasStarted: true };
  for (let i = 0; i < 3; i++) {
    const cmd = inferCommandFromDrag(base, 11, { x: 80, y: 21 })!;
    base = { ...applyTacticalCommand(base, cmd).state, elapsedSec: base.elapsedSec + 1.0 };
  }
  const probeState: SandboxMatchState = {
    ...base,
    possession: 'HOME',
    players: base.players.map((p) =>
      p.side === 'HOME' && p.number === 11
        ? { ...p, pos: { x: 52, y: 10 }, activeOrder: null, memoryCooldown: 0 }
        : p
    ),
  };
  const p11 = probeState.players.find((p) => p.id === 'home_11')!;
  let triggeredCount = 0;
  const distinctTargets = new Set<string>();
  const rng = makeRng(777);
  for (let k = 0; k < 40; k++) {
    const order = findTriggeredInstruction(p11, probeState, rng);
    if (order) {
      triggeredCount += 1;
      distinctTargets.add(`${order.target.x.toFixed(1)},${order.target.y.toFixed(1)}`);
      assert.ok((order.arrowTimer ?? 0) > 0 && (order.arrowTimer ?? 0) <= 1.2);
    }
  }
  assert.ok(triggeredCount > 10 && triggeredCount < 40, `Expected probabilistic trigger (11..39/40), got ${triggeredCount}`);
  assert.ok(distinctTargets.size >= 5, `Expected organic target variation across triggers, got ${distinctTargets.size} unique targets`);
});

test('anti-ping-pong penalizes immediate return to stationary passer but allows real 1-2 wall pass', () => {
  const base = createSandboxMatch();

  // Caso A: #10 tocou para #11 há 0.8s e ficou parado em (50, 34). #9 está aberto à frente em (66, 32).
  // #11 NÃO deve devolver imediatamente para #10.
  const noOneTwo: SandboxMatchState = {
    ...base,
    paused: false,
    hasStarted: true,
    elapsedSec: 12.0,
    possession: 'HOME',
    decisionTimer: 0,
    tackleCooldown: 1,
    lastPasserId: 'home_10',
    lastPasserPos: { x: 50, y: 34 },
    lastPassTimeSec: 11.2,
    stagnantPassCount: 1,
    lastPassBallX: 50,
    players: base.players.map((p) => {
      if (p.side === 'HOME' && p.number === 11) return { ...p, pos: { x: 54, y: 18 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 50, y: 34 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 66, y: 32 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.role !== 'GK') return { ...p, pos: { x: 18, y: p.pos.y }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.role === 'GK') return { ...p, pos: { x: 101, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY') return { ...p, pos: { x: 84, y: 52 }, vel: { x: 0, y: 0 } };
      return p;
    }),
    ball: {
      ...base.ball,
      pos: { x: 55.2, y: 18 },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'home_11',
      lastTouchSide: 'HOME',
    },
  };
  const afterNoOneTwo = stepSandboxMatch(noOneTwo, 1 / 30, () => 0.5);
  assert.notEqual(
    afterNoOneTwo.ball.passTargetId,
    'home_10',
    'Expected anti-ping-pong penalty to block pass back to stationary #10'
  );

  // Caso B: #10 avançou +12m após o passe (tabela real 1-2 em (62, 28)) e há marcadores bloqueando #9.
  // #11 DEVE reconhecer a tabela e devolver na frente para #10.
  const cleanOneTwo: SandboxMatchState = {
    ...noOneTwo,
    players: noOneTwo.players.map((p) => {
      if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 62, y: 28 }, vel: { x: 4, y: 0 } };
      if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 66, y: 38 }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number === 5) return { ...p, pos: { x: 63, y: 36 }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number === 3) return { ...p, pos: { x: 66, y: 37 }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number === 4) return { ...p, pos: { x: 66, y: 39 }, vel: { x: 0, y: 0 } };
      return p;
    }),
  };
  const afterOneTwo = stepSandboxMatch(cleanOneTwo, 1 / 30, () => 0.5);
  assert.equal(
    afterOneTwo.ball.passTargetId,
    'home_10',
    'Expected #11 to complete real 1-2 wall pass to advancing #10'
  );
  assert.equal(afterOneTwo.players.find((p) => p.id === 'home_11')!.activeRuleHint, 'Tabela 1-2');
});

test('impatience factor boosts vertical progression and switch after 3+ stagnant passes', () => {
  const base = createSandboxMatch();
  const state: SandboxMatchState = {
    ...base,
    paused: false,
    hasStarted: true,
    elapsedSec: 20,
    possession: 'HOME',
    decisionTimer: 0,
    tackleCooldown: 1,
    stagnantPassCount: 3,
    lastPassBallX: 48,
    players: base.players.map((p) => {
      if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 48, y: 20 }, vel: { x: 0, y: 0 } };
      // Colega lateral (mesma altura X, lado próximo)
      if (p.side === 'HOME' && p.number === 8) return { ...p, pos: { x: 49, y: 32 }, vel: { x: 0, y: 0 } };
      // Colega vertical à frente
      if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 63, y: 24 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.role !== 'GK') return { ...p, pos: { x: 18, y: p.pos.y }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.role === 'GK') return { ...p, pos: { x: 101, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY') return { ...p, pos: { x: 82, y: 54 }, vel: { x: 0, y: 0 } };
      return p;
    }),
    ball: {
      ...base.ball,
      pos: { x: 49.2, y: 20 },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'home_10',
      lastTouchSide: 'HOME',
    },
  };

  const after = stepSandboxMatch(state, 1 / 30, () => 0.5);
  assert.equal(after.ball.mode, 'IN_FLIGHT');
  assert.equal(after.ball.passTargetId, 'home_9', 'Expected impatient carrier to prioritize vertical pass over sideways option');
  assert.equal(after.stagnantPassCount, 0, 'Expected progressive vertical pass to reset stagnantPassCount');
});

test('carrier with open space ahead defaults to carrying forward instead of sideways pass', () => {
  const base = createSandboxMatch();
  let state: SandboxMatchState = {
    ...base,
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    decisionTimer: 0,
    tackleCooldown: 1,
    players: base.players.map((p) => {
      if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 50, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
      // Colega lateral livre (não progressivo)
      if (p.side === 'HOME' && p.number === 11) return { ...p, pos: { x: 51, y: 14 }, vel: { x: 0, y: 0 } };
      if (p.side === 'HOME' && p.role !== 'GK') return { ...p, pos: { x: 18, y: p.pos.y }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.role === 'GK') return { ...p, pos: { x: 101, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY') return { ...p, pos: { x: 76, y: p.pos.y }, vel: { x: 0, y: 0 } };
      return p;
    }),
    ball: {
      ...base.ball,
      pos: { x: 51.2, y: PITCH_MID_Y },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'home_10',
      lastTouchSide: 'HOME',
    },
  };

  state = stepSandboxMatch(state, 1 / 30, () => 0.5);
  assert.equal(state.ball.mode, 'CARRIED', 'Expected carrier with clear space ahead to keep carrying instead of passing sideways');
  assert.equal(state.ball.carrierId, 'home_10');
  assert.equal(state.players.find((p) => p.id === 'home_10')!.activeRuleHint, 'Avançando');

  for (let i = 0; i < 20; i++) {
    state = stepSandboxMatch(state, 1 / 30, () => 0.5);
  }
  const p10 = state.players.find((p) => p.id === 'home_10')!;
  assert.ok(p10.pos.x > 54.0, `Expected carrier #10 to drive aggressively forward past x=54, got x=${p10.pos.x.toFixed(1)}`);
});

test('dynamic off-ball movement unmarks teammate from cover shadow, attacks depth, and stretches width', () => {
  const base = createSandboxMatch();
  const basePlayers = base.players.map((p) => {
    if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 50, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.number === 8) return { ...p, pos: { x: 62, y: PITCH_MID_Y }, vel: { x: 0, y: 0 }, tacticalHomePos: { x: 49, y: PITCH_MID_Y }, memoryCooldown: 5 };
    if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 62, y: 36 }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.number === 11) return { ...p, pos: { x: 48, y: 18 }, vel: { x: 0, y: 0 } };
    if (p.side === 'HOME' && p.number === 7) return { ...p, pos: { x: 48, y: 50 }, vel: { x: 0, y: 0 } };
    // Marcador rival diretamente na linha de passe entre #10 (50, 34) e #8 (62, 34), a 7.5m para não acionar apoio sob pressão
    if (p.side === 'AWAY' && p.number === 5) return { ...p, pos: { x: 57.5, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    if (p.side === 'AWAY' && p.role === 'GK') return { ...p, pos: { x: 101, y: PITCH_MID_Y }, vel: { x: 0, y: 0 } };
    if (p.side === 'AWAY' && p.number === 3) return { ...p, pos: { x: 78, y: 26 }, vel: { x: 0, y: 0 } };
    if (p.side === 'AWAY' && p.number === 4) return { ...p, pos: { x: 78, y: 42 }, vel: { x: 0, y: 0 } };
    if (p.side === 'AWAY') return { ...p, pos: { x: 82, y: p.pos.y }, vel: { x: 0, y: 0 } };
    return p;
  });

  let state: SandboxMatchState = {
    ...base,
    paused: false,
    hasStarted: true,
    possession: 'HOME',
    decisionTimer: 2.0,
    tackleCooldown: 2.0,
    players: basePlayers,
    ball: {
      ...base.ball,
      pos: { x: 51.2, y: PITCH_MID_Y },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED',
      carrierId: 'home_10',
      lastTouchSide: 'HOME',
    },
  };

  for (let i = 0; i < 18; i++) {
    state = stepSandboxMatch(state, 1 / 30, () => 0.5);
  }

  const p8 = state.players.find((p) => p.id === 'home_8')!;
  const p9 = state.players.find((p) => p.id === 'home_9')!;
  const p11 = state.players.find((p) => p.id === 'home_11')!;
  const p7 = state.players.find((p) => p.id === 'home_7')!;

  assert.ok(
    Math.abs(p8.pos.y - PITCH_MID_Y) > 1.8,
    `Expected #8 to step laterally out of cover shadow, got y=${p8.pos.y.toFixed(2)}`
  );
  assert.ok(
    p9.pos.x > 65.5,
    `Expected #9 to attack depth behind opponent line, got x=${p9.pos.x.toFixed(2)}`
  );
  assert.ok(
    p11.pos.y < 16.5 && p11.pos.x > 50,
    `Expected #11 to stretch wide & project forward, got (${p11.pos.x.toFixed(1)}, ${p11.pos.y.toFixed(1)})`
  );
  assert.ok(
    p7.pos.y > 51.5 && p7.pos.x > 50,
    `Expected #7 to stretch wide & project forward, got (${p7.pos.x.toFixed(1)}, ${p7.pos.y.toFixed(1)})`
  );
});

test('full 2-minute matches show near-zero A<->B ping-pong loops and healthy offensive telemetry', () => {
  for (const seed of [42, 123]) {
    const rng = makeRng(seed);
    let state: SandboxMatchState = {
      ...createSandboxMatch(0),
      paused: false,
      hasStarted: true,
    };

    let lastPass: { from: string; to: string; fromX: number; time: number; side: 'HOME' | 'AWAY' } | null = null;
    let totalPasses = 0;
    let pingPongLoops = 0;
    let steps = 0;

    while (!state.finished && steps < 4200) {
      const prevCarrierId = state.ball.carrierId;
      const prevCarrier = prevCarrierId ? state.players.find((p) => p.id === prevCarrierId) : null;
      const prevMode = state.ball.mode;
      const prevTime = state.elapsedSec;
      state = stepSandboxMatch(state, 1 / 30, rng);
      steps += 1;

      if (
        prevMode === 'CARRIED' &&
        prevCarrier &&
        state.ball.mode === 'IN_FLIGHT' &&
        !state.ball.isShot &&
        state.ball.passTargetId
      ) {
        totalPasses += 1;
        const toId = state.ball.passTargetId;
        const toPlayer = state.players.find((p) => p.id === toId);
        const attDir = prevCarrier.side === 'HOME' ? 1 : -1;

        if (
          lastPass &&
          lastPass.side === prevCarrier.side &&
          lastPass.from === toId &&
          lastPass.to === prevCarrier.id &&
          prevTime - lastPass.time <= 3.2 &&
          toPlayer &&
          (toPlayer.pos.x - lastPass.fromX) * attDir < 7.5
        ) {
          pingPongLoops += 1;
        }
        lastPass = {
          from: prevCarrier.id,
          to: toId,
          fromX: prevCarrier.pos.x,
          time: prevTime,
          side: prevCarrier.side,
        };
      }
    }

    assert.equal(state.finished, true);
    assert.ok(totalPasses >= 15, `Seed ${seed}: expected active passing match, got ${totalPasses} passes`);
    assert.ok(
      pingPongLoops <= 2,
      `Seed ${seed}: expected <= 2 static ping-pong loops, got ${pingPongLoops}/${totalPasses}`
    );
  }
});

