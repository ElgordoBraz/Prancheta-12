import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFormationPreset, movePlayerFormationPos } from './formations';
import { createSandboxMatch, stepSandboxMatch } from './matchSimulation';
import { parseSituationalInstruction } from './situationalParser';
import {
  applySituationalRule,
  applyTacticalCommand,
  clearPlayerInstructions,
  findTriggeredInstruction,
  flushQueuedCommands,
  inferCommandFromDrag,
} from './tacticalCommands';
import {
  applyTeamOrder,
  parseLiveVoiceCommand,
  parseTeamOrderFromText,
} from './teamOrders';
import { computeBaseAnchor } from './teams';
import {
  PITCH_HEIGHT,
  PITCH_MID_X,
  PITCH_MID_Y,
  PITCH_WIDTH,
  PLAYER_RADIUS,
  SANDBOX_MATCH_DURATION_SEC,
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
  assert.equal(teamPress.kind, 'TEAM_ORDER');
  if (teamPress.kind === 'TEAM_ORDER') {
    assert.equal(teamPress.orderId, 'HIGH_PRESS');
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
