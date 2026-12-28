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
import { computeBaseAnchor } from './teams';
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
  assert.equal(cmd.situation.tag, 'TRANSITION_COUNTER_RUN');
});

test('tacticalIQ comprehension curve matches #7 (1 drag), #9 (2 drags), and #11 (3 drags)', () => {
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };

  const cmd7 = inferCommandFromDrag(state, 7, { x: 76, y: 42 })!;
  const res7 = applyTacticalCommand(state, cmd7);
  assert.equal(res7.outcome, 'LEARNED');
  state = res7.state;

  const cmd9a = inferCommandFromDrag(state, 9, { x: 80, y: 26 })!;
  const res9a = applyTacticalCommand(state, cmd9a);
  assert.equal(res9a.outcome, 'PARTIAL');
  state = { ...res9a.state, elapsedSec: res9a.state.elapsedSec + 1.0 };

  const cmd9b = inferCommandFromDrag(state, 9, { x: 80, y: 26 })!;
  const res9b = applyTacticalCommand(state, cmd9b);
  assert.equal(res9b.outcome, 'LEARNED');
  state = res9b.state;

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

  const cleared = clearPlayerInstructions(res11c.state, 11);
  assert.equal(cleared.stats.patternsLearned, 2);
});

test('pause anti-cheese keeps only one queued command per player and delivers once on unpause', () => {
  let state = createSandboxMatch();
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

  for (let i = 0; i < 3; i++) {
    const cmd = inferCommandFromDrag(state, 11, { x: 76, y: 20 })!;
    const res = applyTacticalCommand(state, cmd);
    state = { ...res.state, elapsedSec: res.state.elapsedSec + 1.0 };
  }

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

  const rng = makeRng(99);
  for (let i = 0; i < 20; i++) {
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

  state = movePlayerFormationPos(state, 11, { x: 65, y: 22 });
  const p11Moved = state.players.find((p) => p.side === 'HOME' && p.number === 11)!;
  assert.equal(p11Moved.role, 'SA');
  assert.equal(p11Moved.customPositioned, true);
  assert.deepEqual(p11Moved.tacticalHomePos, { x: 65, y: 22 });

  const anchor = computeBaseAnchor(p11Moved, { x: 50, y: 32.5 }, 'HOME');
  assert.ok(anchor.x > 68, `Expected SA #11 anchor upfield, got x=${anchor.x}`);
  assert.ok(anchor.y > 16 && anchor.y < 30, `Expected SA #11 anchor inside, got y=${anchor.y}`);
});

test('GK_EXPOSED_1V1 drag only re-triggers when goalkeeper is exposed 1v1 again', () => {
  let state = { ...createSandboxMatch(), paused: false, hasStarted: true };

  // Cenário 1: goleiro exposto 1x1 (apenas 0 defensores atrás da bola em x=20)
  state = {
    ...state,
    possession: 'AWAY',
    ball: {
      ...state.ball,
      pos: { x: 20, y: 32.5 },
      mode: 'CARRIED',
      carrierId: 'away_9',
      lastTouchSide: 'AWAY',
    },
    players: state.players.map((p) => {
      if (p.side === 'AWAY' && p.number === 9) return { ...p, pos: { x: 18, y: 32.5 } };
      if (p.side === 'HOME' && p.number === 3) return { ...p, pos: { x: 30, y: 46 } };
      if (p.side === 'HOME' && p.number !== 1) return { ...p, pos: { x: 45, y: p.pos.y } };
      return p;
    }),
  };

  // Ensina #3 (QI 70 => +67% por comando -> aprende no 2º arrasto)
  const cmdA = inferCommandFromDrag(state, 3, { x: 14, y: 32.5 })!;
  assert.equal(cmdA.situation.tag, 'GK_EXPOSED_1V1');
  assert.equal(cmdA.intent, 'COVER_GK');
  let res = applyTacticalCommand(state, cmdA);
  state = { ...res.state, elapsedSec: res.state.elapsedSec + 1.0 };

  const cmdB = inferCommandFromDrag(state, 3, { x: 14, y: 32.5 })!;
  res = applyTacticalCommand(state, cmdB);
  state = res.state;
  assert.equal(res.outcome, 'LEARNED');

  // Cenário 2: defesa normal organizada (3 defensores atrás da bola) -> NÃO deve voltar!
  state = {
    ...state,
    possession: 'AWAY',
    ball: { ...state.ball, pos: { x: 28, y: 32.5 }, mode: 'CARRIED', carrierId: 'away_9', lastTouchSide: 'AWAY' },
    players: state.players.map((p) => {
      if (p.side === 'HOME' && p.number === 3) {
        return { ...p, pos: { x: 42, y: 44 }, activeOrder: null, memoryCooldown: 0 };
      }
      if (p.side === 'HOME' && [2, 4, 6].includes(p.number)) {
        return { ...p, pos: { x: 22, y: p.number === 2 ? 42 : p.number === 4 ? 30 : 24 } };
      }
      return p;
    }),
  };
  const cbSettled = state.players.find((p) => p.side === 'HOME' && p.number === 3)!;
  assert.equal(findTriggeredInstruction(cbSettled, state), null);

  // Cenário 3: goleiro exposto 1x1 de novo -> deve disparar COVER_GK dinâmico!
  state = {
    ...state,
    ball: { ...state.ball, pos: { x: 19, y: 30 }, mode: 'CARRIED', carrierId: 'away_9', lastTouchSide: 'AWAY' },
    players: state.players.map((p) => {
      if (p.side === 'HOME' && p.number === 3) {
        return { ...p, pos: { x: 35, y: 44 }, activeOrder: null, memoryCooldown: 0 };
      }
      if (p.side === 'HOME' && p.number !== 1) return { ...p, pos: { x: 50, y: p.pos.y } };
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

  // Ensina #9 (QI 60 => 59% -> 100% em 2 aplicações)
  let res = applySituationalRule(state, 9, preview);
  state = { ...res.state, elapsedSec: res.state.elapsedSec + 4.0 };
  res = applySituationalRule(state, 9, preview);
  state = res.state;
  assert.equal(res.outcome, 'LEARNED');

  // Posiciona #9 com bola em (55, 32), #10 passando em (65, 22), zagueiro bloqueando exatamente a linha em (60, 27)
  const setup = (blockerY: number) => ({
    ...state,
    paused: false,
    possession: 'HOME' as const,
    decisionTimer: 0,
    tackleCooldown: 1,
    ball: {
      ...state.ball,
      pos: { x: 57, y: 32 },
      vel: { x: 0, y: 0 },
      mode: 'CARRIED' as const,
      carrierId: 'home_9',
      lastTouchSide: 'HOME' as const,
    },
    players: state.players.map((p) => {
      if (p.side === 'HOME' && p.number === 9) return { ...p, pos: { x: 55, y: 32 }, vel: { x: 2, y: 0 }, holdForTargetTimer: 0 };
      if (p.side === 'HOME' && p.number === 10) return { ...p, pos: { x: 66, y: 22 }, vel: { x: 6, y: 0 } };
      if (p.side === 'AWAY' && p.number === 3) return { ...p, pos: { x: 60.5, y: blockerY }, vel: { x: 0, y: 0 } };
      if (p.side === 'AWAY' && p.number !== 1) return { ...p, pos: { x: 85, y: 50 } };
      return p;
    }),
  });

  // Linha bloqueada -> deve segurar a bola (carrierId continua home_9)
  const blockedAfter = stepSandboxMatch(setup(27), 0.04, makeRng(5));
  assert.equal(blockedAfter.ball.mode, 'CARRIED');
  assert.equal(blockedAfter.ball.carrierId, 'home_9');
  assert.ok(blockedAfter.players.find((p) => p.id === 'home_9')!.holdForTargetTimer > 0);

  // Linha aberta -> deve imediatamente enfiar passe para home_10!
  const openAfter = stepSandboxMatch(setup(50), 0.04, makeRng(5));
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

  // #11 (QI 32): 1ª vez CONFUSED
  const r1 = applySituationalRule(state, 11, preview);
  assert.equal(r1.outcome, 'CONFUSED');

  // Spam imediato sem tempo decorrido -> COOLDOWN
  const rSpam = applySituationalRule(r1.state, 11, preview);
  assert.equal(rSpam.outcome, 'COOLDOWN');

  // Após avançar o relógio -> PARTIAL -> LEARNED
  const r2 = applySituationalRule({ ...r1.state, elapsedSec: r1.state.elapsedSec + 4 }, 11, preview);
  assert.equal(r2.outcome, 'PARTIAL');
  const r3 = applySituationalRule({ ...r2.state, elapsedSec: r2.state.elapsedSec + 4 }, 11, preview);
  assert.equal(r3.outcome, 'LEARNED');
});
