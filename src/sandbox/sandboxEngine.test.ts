import assert from 'node:assert/strict';
import test from 'node:test';
import { createSandboxMatch, stepSandboxMatch } from './matchSimulation';
import {
  applyTacticalCommand,
  clearPlayerInstructions,
  findTriggeredInstruction,
  flushQueuedCommands,
  inferCommandFromDrag,
} from './tacticalCommands';
import { PITCH_HEIGHT, PITCH_WIDTH, SANDBOX_MATCH_DURATION_SEC } from './types';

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
  const cmd = inferCommandFromDrag(state, 11, { x: 76, y: 20 });

  assert.ok(cmd);
  assert.equal(cmd.playerNumber, 11);
  assert.equal(cmd.phase, 'ATTACK');
  assert.equal(cmd.intent, 'RUN_CHANNEL');
  assert.equal(cmd.source, 'DRAG');
});

test('tacticalIQ comprehension curve matches #7 (1 drag), #9 (2 drags), and #11 (3 drags)', () => {
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };

  // #7 (QI 90) -> LEARNED on 1st drag
  const cmd7 = inferCommandFromDrag(state, 7, { x: 76, y: 42 })!;
  const res7 = applyTacticalCommand(state, cmd7);
  assert.equal(res7.outcome, 'LEARNED');
  state = res7.state;

  // #9 (QI 60) -> PARTIAL on 1st drag, LEARNED on 2nd drag
  const cmd9a = inferCommandFromDrag(state, 9, { x: 80, y: 26 })!;
  const res9a = applyTacticalCommand(state, cmd9a);
  assert.equal(res9a.outcome, 'PARTIAL');
  state = { ...res9a.state, elapsedSec: res9a.state.elapsedSec + 1.0 };

  const cmd9b = inferCommandFromDrag(state, 9, { x: 80, y: 26 })!;
  const res9b = applyTacticalCommand(state, cmd9b);
  assert.equal(res9b.outcome, 'LEARNED');
  state = res9b.state;

  // #11 (QI 32) -> CONFUSED -> PARTIAL -> LEARNED
  const cmd11a = inferCommandFromDrag(state, 11, { x: 76, y: 20 })!;
  const res11a = applyTacticalCommand(state, cmd11a);
  assert.equal(res11a.outcome, 'CONFUSED');
  assert.equal(
    res11a.state.players.find((p) => p.side === 'HOME' && p.number === 11)!.activeOrder,
    null
  );
  state = { ...res11a.state, elapsedSec: res11a.state.elapsedSec + 1.0 };

  const cmd11b = inferCommandFromDrag(state, 11, { x: 76, y: 20 })!;
  const res11b = applyTacticalCommand(state, cmd11b);
  assert.equal(res11b.outcome, 'PARTIAL');
  assert.ok(
    res11b.state.players.find((p) => p.side === 'HOME' && p.number === 11)!.activeOrder !== null
  );
  state = { ...res11b.state, elapsedSec: res11b.state.elapsedSec + 1.0 };

  const cmd11c = inferCommandFromDrag(state, 11, { x: 76, y: 20 })!;
  const res11c = applyTacticalCommand(state, cmd11c);
  assert.equal(res11c.outcome, 'LEARNED');
  assert.equal(res11c.comprehension, 100);
  assert.equal(res11c.state.stats.patternsLearned, 3);

  // Forget clears memory cleanly
  const cleared = clearPlayerInstructions(res11c.state, 11);
  assert.equal(cleared.stats.patternsLearned, 2);
});

test('pause anti-cheese keeps only one queued command per player and delivers once on unpause', () => {
  let state = createSandboxMatch(); // starts paused
  assert.equal(state.paused, true);

  for (const target of [
    { x: 70, y: 18 },
    { x: 74, y: 19 },
    { x: 78, y: 20 },
  ]) {
    const cmd = inferCommandFromDrag(state, 11, target)!;
    const res = applyTacticalCommand(state, cmd);
    assert.equal(res.outcome, 'QUEUED');
    state = res.state;
  }

  const p11Paused = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.equal(p11Paused.learnedInstructions.length, 0);
  assert.ok(p11Paused.queuedCommand);
  assert.equal(p11Paused.queuedCommand!.targetPoint.x, 78);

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

  // Teach #11 the facão 3 times until LEARNED
  for (let i = 0; i < 3; i++) {
    const cmd = inferCommandFromDrag(state, 11, { x: 76, y: 20 })!;
    const res = applyTacticalCommand(state, cmd);
    state = { ...res.state, elapsedSec: res.state.elapsedSec + 1.0 };
  }

  // Simulate a new attacking play: #11 back wide/behind RB, memory cooldown expired, #10 holds ball in midfield
  const p11BeforeX = 51;
  const p11BeforeY = 8.5;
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
          ? { ...p, pos: { x: 50, y: 31 } }
          : p
    ),
    ball: {
      ...state.ball,
      pos: { x: 51.8, y: 31 },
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

  // Stepping the match should execute the run automatically without a new drag
  const rng = makeRng(99);
  for (let i = 0; i < 20; i++) {
    state = stepSandboxMatch(state, 1 / 30, rng);
  }
  const p11After = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.ok(p11After.pos.x > p11BeforeX + 2, `Expected #11 to sprint forward, got x=${p11After.pos.x}`);
  assert.ok(p11After.pos.y > p11BeforeY + 1, `Expected #11 to cut inward, got y=${p11After.pos.y}`);
});
