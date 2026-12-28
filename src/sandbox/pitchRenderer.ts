import { INTENT_LABELS } from './tacticalCommands';
import {
  BALL_RADIUS,
  GOAL_BOTTOM_Y,
  GOAL_TOP_Y,
  InteractionMode,
  PITCH_HEIGHT,
  PITCH_WIDTH,
  PLAYER_RADIUS,
  SandboxMatchState,
  SandboxPlayer,
  TacticalIntentKind,
  Vec2,
} from './types';

export interface PitchTransform {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  unitScale: number;
}

export interface DragPreview {
  playerNumber: number;
  origin: Vec2;
  target: Vec2;
  intent: TacticalIntentKind | null;
  situationLabel?: string;
}

export interface RenderOptions {
  showTacticalIQ: boolean;
  hoveredPlayerNumber: number | null;
  selectedPlayerNumber: number | null;
  dragPreview: DragPreview | null;
  interactionMode: InteractionMode;
  formationDragNum: number | null;
  nowMs: number;
}

export function computePitchTransform(canvasW: number, canvasH: number): PitchTransform {
  const padX = Math.max(20, canvasW * 0.032);
  const padY = Math.max(16, canvasH * 0.04);
  const availW = Math.max(100, canvasW - padX * 2);
  const availH = Math.max(65, canvasH - padY * 2);
  const pitchRatio = PITCH_WIDTH / PITCH_HEIGHT;

  let width = availW;
  let height = width / pitchRatio;
  if (height > availH) {
    height = availH;
    width = height * pitchRatio;
  }

  return {
    offsetX: (canvasW - width) / 2,
    offsetY: (canvasH - height) / 2,
    width,
    height,
    scaleX: width / PITCH_WIDTH,
    scaleY: height / PITCH_HEIGHT,
    unitScale: width / PITCH_WIDTH,
  };
}

export function pitchToCanvas(p: Vec2, t: PitchTransform): Vec2 {
  return {
    x: t.offsetX + p.x * t.scaleX,
    y: t.offsetY + p.y * t.scaleY,
  };
}

export function canvasToPitch(p: Vec2, t: PitchTransform): Vec2 {
  return {
    x: (p.x - t.offsetX) / t.scaleX,
    y: (p.y - t.offsetY) / t.scaleY,
  };
}

export function findHomePlayerAtPoint(
  players: SandboxPlayer[],
  canvasPoint: Vec2,
  t: PitchTransform
): SandboxPlayer | null {
  const hitRadius = Math.max(PLAYER_RADIUS * t.unitScale * 1.48, 22);
  let best: SandboxPlayer | null = null;
  let bestDist = hitRadius;

  for (const player of players) {
    if (player.side !== 'HOME') continue;
    const cp = pitchToCanvas(player.pos, t);
    const d = Math.hypot(cp.x - canvasPoint.x, cp.y - canvasPoint.y);
    if (d <= bestDist) {
      bestDist = d;
      best = player;
    }
  }
  return best;
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  from: Vec2,
  to: Vec2,
  color: string,
  lineWidth: number,
  dashed: number[] = [],
  alpha = 1,
  headSize = 9
) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;

  const angle = Math.atan2(dy, dx);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dashed);

  const lineEndX = to.x - Math.cos(angle) * (headSize * 0.55);
  const lineEndY = to.y - Math.sin(angle) * (headSize * 0.55);

  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(lineEndX, lineEndY);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - headSize * Math.cos(angle - Math.PI / 6),
    to.y - headSize * Math.sin(angle - Math.PI / 6)
  );
  ctx.lineTo(
    to.x - headSize * Math.cos(angle + Math.PI / 6),
    to.y - headSize * Math.sin(angle + Math.PI / 6)
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bgColor: string,
  textColor: string,
  borderColor?: string
) {
  ctx.save();
  ctx.font = '600 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 7;
  const w = metrics.width + padX * 2;
  const h = 19;
  const rx = x - w / 2;
  const ry = y - h / 2;

  ctx.beginPath();
  ctx.roundRect(rx, ry, w, h, 999);
  ctx.fillStyle = bgColor;
  ctx.fill();
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function drawPitchMarkings(ctx: CanvasRenderingContext2D, t: PitchTransform) {
  const { offsetX, offsetY, width, height, scaleX, scaleY } = t;

  ctx.save();
  ctx.fillStyle = '#07120D';
  ctx.beginPath();
  ctx.roundRect(offsetX - 8, offsetY - 8, width + 16, height + 16, 12);
  ctx.fill();
  ctx.strokeStyle = '#1D3329';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(offsetX, offsetY, width, height);
  ctx.clip();

  const stripes = 12;
  const stripeW = width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#113022' : '#0F2A1E';
    ctx.fillRect(offsetX + i * stripeW, offsetY, stripeW + 1, height);
  }

  const vig = ctx.createRadialGradient(
    offsetX + width / 2,
    offsetY + height / 2,
    width * 0.25,
    offsetX + width / 2,
    offsetY + height / 2,
    width * 0.65
  );
  vig.addColorStop(0, 'rgba(52, 211, 153, 0.04)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = vig;
  ctx.fillRect(offsetX, offsetY, width, height);

  ctx.strokeStyle = 'rgba(237, 243, 239, 0.065)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 8]);
  for (const laneY of [14, 23.5, 41.5, 51]) {
    ctx.beginPath();
    ctx.moveTo(offsetX, offsetY + laneY * scaleY);
    ctx.lineTo(offsetX + width, offsetY + laneY * scaleY);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(237, 243, 239, 0.42)';
  ctx.lineWidth = Math.max(1.4, t.unitScale * 0.2);

  ctx.strokeRect(offsetX, offsetY, width, height);

  ctx.beginPath();
  ctx.moveTo(offsetX + width / 2, offsetY);
  ctx.lineTo(offsetX + width / 2, offsetY + height);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(offsetX + width / 2, offsetY + height / 2, 9.15 * t.unitScale, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(237, 243, 239, 0.55)';
  ctx.beginPath();
  ctx.arc(offsetX + width / 2, offsetY + height / 2, Math.max(2.5, t.unitScale * 0.45), 0, Math.PI * 2);
  ctx.fill();

  const penW = 16.5 * scaleX;
  const penH = 40.3 * scaleY;
  const penY = offsetY + (height - penH) / 2;
  ctx.strokeRect(offsetX, penY, penW, penH);
  ctx.strokeRect(offsetX + width - penW, penY, penW, penH);

  const sixW = 5.5 * scaleX;
  const sixH = 18.3 * scaleY;
  const sixY = offsetY + (height - sixH) / 2;
  ctx.strokeRect(offsetX, sixY, sixW, sixH);
  ctx.strokeRect(offsetX + width - sixW, sixY, sixW, sixH);

  const penSpotOffset = 11 * scaleX;
  ctx.beginPath();
  ctx.arc(offsetX + penSpotOffset, offsetY + height / 2, Math.max(2, t.unitScale * 0.32), 0, Math.PI * 2);
  ctx.arc(offsetX + width - penSpotOffset, offsetY + height / 2, Math.max(2, t.unitScale * 0.32), 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(offsetX + penSpotOffset, offsetY + height / 2, 9.15 * t.unitScale, -0.64, 0.64);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(offsetX + width - penSpotOffset, offsetY + height / 2, 9.15 * t.unitScale, Math.PI - 0.64, Math.PI + 0.64);
  ctx.stroke();

  const goalDepth = Math.max(9, 2.3 * scaleX);
  const gTop = offsetY + GOAL_TOP_Y * scaleY;
  const gH = (GOAL_BOTTOM_Y - GOAL_TOP_Y) * scaleY;

  ctx.fillStyle = 'rgba(237, 243, 239, 0.08)';
  ctx.strokeStyle = 'rgba(237, 243, 239, 0.78)';
  ctx.lineWidth = Math.max(1.8, t.unitScale * 0.25);

  ctx.fillRect(offsetX - goalDepth, gTop, goalDepth, gH);
  ctx.strokeRect(offsetX - goalDepth, gTop, goalDepth, gH);

  ctx.fillRect(offsetX + width, gTop, goalDepth, gH);
  ctx.strokeRect(offsetX + width, gTop, goalDepth, gH);

  ctx.strokeStyle = 'rgba(52, 211, 153, 0.16)';
  ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
  ctx.lineWidth = 2;
  const ay = offsetY + height - 12;
  const ax1 = offsetX + width * 0.16;
  const ax2 = offsetX + width * 0.22;
  ctx.beginPath();
  ctx.moveTo(ax1, ay);
  ctx.lineTo(ax2, ay);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ax2 + 5, ay);
  ctx.lineTo(ax2 - 2, ay - 4);
  ctx.lineTo(ax2 - 2, ay + 4);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

export function renderPitch(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  state: SandboxMatchState,
  t: PitchTransform,
  opts: RenderOptions
) {
  ctx.clearRect(0, 0, canvasW, canvasH);

  ctx.fillStyle = '#0B1210';
  ctx.fillRect(0, 0, canvasW, canvasH);

  drawPitchMarkings(ctx, t);

  const pulse = 0.5 + 0.5 * Math.sin(opts.nowMs / 240);
  const btnRadius = Math.max(12, PLAYER_RADIUS * t.unitScale * 1.15);

  // Área sutil editável quando em modo Formação (PES)
  if (opts.interactionMode === 'FORMATION') {
    const fLeft = t.offsetX + 14 * t.scaleX;
    const fTop = t.offsetY + 6 * t.scaleY;
    const fW = (78 - 14) * t.scaleX;
    const fH = (59 - 6) * t.scaleY;
    ctx.save();
    ctx.fillStyle = 'rgba(16, 185, 129, 0.045)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.roundRect(fLeft, fTop, fW, fH, 10);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 1) Setas táticas ativas, da memória e enfileiradas na pausa (modo Táticas)
  if (opts.interactionMode === 'TACTICS') {
    for (const player of state.players) {
      if (player.side !== 'HOME') continue;
      const pCanvas = pitchToCanvas(player.pos, t);

      if (player.activeOrder) {
        const targetC = pitchToCanvas(player.activeOrder.target, t);
        const arrowColor =
          player.activeOrder.intent === 'COVER_GK'
            ? '#38BDF8'
            : player.activeOrder.status === 'LEARNED'
              ? '#34D399'
              : '#FBBF24';

        drawArrow(
          ctx,
          pCanvas,
          targetC,
          arrowColor,
          player.activeOrder.fromMemory ? 2.2 : 3.0,
          player.activeOrder.fromMemory || player.activeOrder.status === 'PARTIAL' ? [7, 5] : [],
          player.activeOrder.fromMemory ? 0.56 : 0.9,
          10
        );

        ctx.save();
        ctx.fillStyle = arrowColor;
        ctx.globalAlpha = player.activeOrder.fromMemory ? 0.45 : 0.8;
        ctx.beginPath();
        ctx.arc(targetC.x, targetC.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (player.queuedCommand) {
        const qTarget = pitchToCanvas(player.queuedCommand.targetPoint, t);
        drawArrow(ctx, pCanvas, qTarget, '#67E8F9', 2.8, [7, 5], 0.92, 10);
        ctx.save();
        ctx.strokeStyle = '#67E8F9';
        ctx.fillStyle = 'rgba(8, 51, 68, 0.88)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(qTarget.x, qTarget.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        const cond = player.queuedCommand.situation?.summaryLabel;
        const label = `#${player.number} ↗ ${INTENT_LABELS[player.queuedCommand.intent]}${
          cond ? ` · ${cond}` : ''
        }`;
        drawPillLabel(
          ctx,
          label,
          qTarget.x,
          qTarget.y - 16,
          'rgba(8, 51, 68, 0.94)',
          '#CFFAFE',
          'rgba(103, 232, 249, 0.55)'
        );
      }
    }

    // 2) Preview do arrasto atual
    if (opts.dragPreview) {
      const fromC = pitchToCanvas(opts.dragPreview.origin, t);
      const toC = pitchToCanvas(opts.dragPreview.target, t);
      drawArrow(ctx, fromC, toC, '#FDE68A', 3.4, [], 0.96, 12);

      ctx.save();
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(toC.x, toC.y, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (opts.dragPreview.intent) {
        const tag = `#${opts.dragPreview.playerNumber} ↗ ${INTENT_LABELS[opts.dragPreview.intent]}${
          opts.dragPreview.situationLabel ? ` · ${opts.dragPreview.situationLabel}` : ''
        }`;
        drawPillLabel(
          ctx,
          tag,
          toC.x,
          toC.y - 20,
          'rgba(17, 24, 39, 0.94)',
          '#FEF3C7',
          'rgba(253, 230, 138, 0.6)'
        );
      }
    }
  }

  // 3) Rastro da bola em passes/chutes
  if (state.ball.trail.length > 1) {
    for (let i = 0; i < state.ball.trail.length; i++) {
      const tp = pitchToCanvas(state.ball.trail[i], t);
      const frac = (i + 1) / state.ball.trail.length;
      ctx.save();
      ctx.fillStyle = state.ball.isShot
        ? `rgba(251, 191, 36, ${frac * 0.35})`
        : `rgba(255, 255, 255, ${frac * 0.25})`;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, Math.max(2, BALL_RADIUS * t.unitScale * frac * 0.95), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 4) Botões (jogadores) — 11 vs 11
  for (const player of state.players) {
    const pC = pitchToCanvas(player.pos, t);
    const isHome = player.side === 'HOME';
    const isCarrier = state.ball.carrierId === player.id;
    const isHovered = isHome && opts.hoveredPlayerNumber === player.number;
    const isSelected = isHome && opts.selectedPlayerNumber === player.number;
    const isDragging =
      isHome &&
      (opts.dragPreview?.playerNumber === player.number ||
        opts.formationDragNum === player.number);
    const isGK = player.role === 'GK';

    if (isCarrier) {
      ctx.save();
      ctx.strokeStyle = isHome
        ? `rgba(255, 255, 255, ${0.48 + pulse * 0.38})`
        : `rgba(254, 202, 202, ${0.45 + pulse * 0.35})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pC.x, pC.y, btnRadius + 4.5 + pulse * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (isHovered || isSelected || isDragging) {
      ctx.save();
      ctx.strokeStyle = isDragging ? '#FDE68A' : 'rgba(110, 231, 183, 0.85)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(pC.x, pC.y, btnRadius + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Arco de compreensão (considera instrução de arrasto ou regra situacional mais recente)
    if (isHome && !isGK && (player.learnedInstructions.length > 0 || player.situationalRules.length > 0)) {
      const topDrag = player.learnedInstructions[0];
      const topRule = player.situationalRules[0];
      const top =
        topDrag && topRule
          ? topDrag.lastReinforcedSec >= topRule.lastReinforcedSec
            ? topDrag
            : topRule
          : topDrag ?? topRule;
      if (top) {
        const frac = Math.min(1, top.comprehension / 100);
        ctx.save();
        ctx.strokeStyle =
          top.status === 'LEARNED'
            ? 'rgba(52, 211, 153, 0.92)'
            : top.status === 'PARTIAL'
              ? 'rgba(251, 191, 36, 0.92)'
              : 'rgba(248, 113, 113, 0.88)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(pC.x, pC.y, btnRadius + 2.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Indicador sutil de regra situacional ativa (ex: ponto ciano se possui regra falada/digitada)
    const hasLearnedRule =
      isHome &&
      !isGK &&
      player.situationalRules.some((r) => r.status === 'LEARNED' || r.status === 'PARTIAL');

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.arc(pC.x + 1.5, pC.y + 2.5, btnRadius, 0, Math.PI * 2);
    ctx.fill();

    const fillColor = isHome
      ? isGK
        ? '#0D9488'
        : '#10B981'
      : isGK
        ? '#D97706'
        : '#E11D48';
    const ringColor = isHome
      ? isGK
        ? '#99F6E4'
        : '#D1FAE5'
      : isGK
        ? '#FDE68A'
        : '#FFE4E6';

    const grad = ctx.createRadialGradient(
      pC.x - btnRadius * 0.3,
      pC.y - btnRadius * 0.3,
      btnRadius * 0.15,
      pC.x,
      pC.y,
      btnRadius
    );
    grad.addColorStop(0, isHome ? '#34D399' : '#FB7185');
    if (isGK) {
      grad.addColorStop(0, isHome ? '#2DD4BF' : '#FBBF24');
    }
    grad.addColorStop(1, fillColor);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pC.x, pC.y, btnRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = Math.max(1.5, btnRadius * 0.12);
    ctx.beginPath();
    ctx.arc(pC.x, pC.y, btnRadius - 1.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#06140E';
    if (!isHome && !isGK) ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(btnRadius * 0.96)}px "Barlow Condensed", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(player.number), pC.x, pC.y + 0.8);
    ctx.restore();

    if (hasLearnedRule) {
      ctx.save();
      ctx.fillStyle = '#38BDF8';
      ctx.strokeStyle = '#082F49';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(pC.x - btnRadius * 0.78, pC.y - btnRadius * 0.78, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // No modo Formação (PES), exibe função abaixo do botão; no modo Táticas, exibe QI se toggle ligado
    if (opts.interactionMode === 'FORMATION' && isHome) {
      const roleBg =
        opts.formationDragNum === player.number
          ? 'rgba(120, 53, 15, 0.96)'
          : 'rgba(6, 78, 59, 0.92)';
      const roleText =
        opts.formationDragNum === player.number ? '#FDE68A' : '#D1FAE5';
      const roleLabel =
        opts.formationDragNum === player.number
          ? `#${player.number} · ${player.role}`
          : player.role;
      drawPillLabel(ctx, roleLabel, pC.x, pC.y + btnRadius + 11, roleBg, roleText, 'rgba(52, 211, 153, 0.35)');
    } else if (opts.showTacticalIQ && isHome && !isGK) {
      const iq = player.attributes.tacticalIQ;
      const iqBg = iq >= 80 ? 'rgba(6, 78, 59, 0.94)' : iq >= 50 ? 'rgba(120, 53, 15, 0.94)' : 'rgba(127, 29, 29, 0.94)';
      const iqText = iq >= 80 ? '#A7F3D0' : iq >= 50 ? '#FDE68A' : '#FECACA';
      drawPillLabel(ctx, `QI ${iq}`, pC.x, pC.y + btnRadius + 11, iqBg, iqText);
    }

    // Tag discreta acima do botão quando uma regra situacional estiver agindo em campo
    if (opts.interactionMode === 'TACTICS' && isHome && player.activeRuleHint) {
      drawPillLabel(
        ctx,
        player.activeRuleHint,
        pC.x,
        pC.y - btnRadius - 12,
        'rgba(8, 47, 73, 0.92)',
        '#BAE6FD',
        'rgba(56, 189, 248, 0.5)'
      );
    }

    // Badge flutuante de reação imediata (✓ / ~ / ?)
    if (player.feedbackBadge) {
      const b = player.feedbackBadge;
      const alpha = Math.min(1, b.timer / 0.55);
      const lift = (1.9 - b.timer) * 6;
      const bg =
        b.status === 'LEARNED'
          ? `rgba(16, 185, 129, ${0.95 * alpha})`
          : b.status === 'PARTIAL'
            ? `rgba(245, 158, 11, ${0.95 * alpha})`
            : `rgba(239, 68, 68, ${0.95 * alpha})`;
      ctx.save();
      ctx.fillStyle = bg;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.85 * alpha})`;
      ctx.lineWidth = 1.5;
      const bx = pC.x + btnRadius * 0.82;
      const by = pC.y - btnRadius * 0.9 - lift * 0.4;
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = b.status === 'PARTIAL' ? '#111827' : '#FFFFFF';
      ctx.font = '800 12px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.symbol, bx, by + 0.6);
      ctx.restore();
    }
  }

  // 5) Bola
  const ballC = pitchToCanvas(state.ball.pos, t);
  const ballR = Math.max(5.5, BALL_RADIUS * t.unitScale * 1.1);
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.arc(ballC.x + 1.5, ballC.y + 2, ballR, 0, Math.PI * 2);
  ctx.fill();

  const bGrad = ctx.createRadialGradient(
    ballC.x - ballR * 0.3,
    ballC.y - ballR * 0.3,
    1,
    ballC.x,
    ballC.y,
    ballR
  );
  bGrad.addColorStop(0, '#FFFFFF');
  bGrad.addColorStop(1, '#CBD5E1');
  ctx.fillStyle = bGrad;
  ctx.beginPath();
  ctx.arc(ballC.x, ballC.y, ballR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}
