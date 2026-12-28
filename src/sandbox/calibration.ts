/**
 * ARQUIVO GERADO AUTOMATICAMENTE POR scripts/calibrate_engine.py
 *
 * Resumo dos dados reais analisados (processamento offline, zero peso extra no bundle):
 * - Metrica Sports Sample Data (Sample_Game_1 & Sample_Game_2, 32891 frames):
 *     comprimento mediano do bloco = 32.24m
 *     largura mediana = 40.47m (P25 compacto = 34.99m, P75 aberto = 49.07m)
 *     distância média entre linhas = 11.51m
 *     correlação bola→bloco: shiftX = 0.612, shiftY = 0.312
 * - SkillCorner Open Data (4 jogos, 1989 off-ball runs de 18179 eventos dinâmicos):
 *     principais corridas = {"run_ahead_of_the_ball": 0.286, "support": 0.157, "coming_short": 0.132, "dropping_off": 0.123, "cross_receiver": 0.086, "behind": 0.085, "pulling_wide": 0.06, "overlap": 0.03, "pulling_half_space": 0.024, "underlap": 0.016}
 * - Hudl / StatsBomb Open Data (FIFA World Cup 2022, 8 jogos, 8788 passes / 142 chutes):
 *     passe mediano (meio = 15.59m, final = 11.95m)
 *     distância de chute (mediana = 15.57m, P75 = 20.57m, P85 = 22.42m)
 *     taxa de cruzamento no corredor lateral final = 0.107
 */

export const CALIBRATION_META = {
  metricaFrames: 32891,
  metricaBlockLengthM: 32.24,
  metricaBlockWidthM: 40.47,
  metricaCompactWidthP25M: 34.99,
  metricaWideWidthP75M: 49.07,
  metricaInterLineGapM: 11.51,
  skillCornerMatches: 4,
  skillCornerOffBallRuns: 1989,
  statsBombMatches: 8,
  statsBombPasses: 8788,
  statsBombShots: 142,
  statsBombCrossRateFinalWide: 0.107,
  statsBombMedianPassMidM: 15.59,
  statsBombMedianShotDistM: 15.57,
} as const;

export const TRACKING_CALIBRATION = {
  ballShiftXAttack: 0.44,
  ballShiftXDefense: 0.52,
  ballShiftY: 0.312,
  lowBlockRetreatM: 12.0,
  lowBlockNarrowFactor: 0.16,
  compactCenterFactor: 0.30,
  widePlayPushM: 8.8,
  highPressPushM: 11.5,
  targetBlockLengthM: 32.24,
  targetBlockWidthM: 40.47,
  compactWidthP25M: 34.99,
  wideWidthP75M: 49.07,
} as const;

export const DECISION_CALIBRATION = {
  shootRangeM: 22.1,
  shootRangeAggressiveM: 29.9,
  shootWidthM: 14.3,
  longShotOpenRangeM: 26.6,
  finalThirdCrossDistM: 26.5,
  finalThirdCrossOverlapDistM: 28.5,
  finalThirdCrossProb: 0.64,
  shortPassMaxM: 22.1,
  shortPassBonus: 17,
  longPassPenalty: -20,
  underPressureSafetyBonus: 14.0,
  throughBallVisionWeight: 13.9,
  fastCounterVerticalBonus: 18,
  centralCongestionWideBonus: 17,
  passBaseThreshold: 20,
  possessionShortThreshold: 15,
} as const;

export const OFFBALL_RUN_TRIGGERS = {
  // Bola aberta no flanco no terço final -> atacante/ponta oposto ataca a segunda trave
  farPostTriggerBallDistToGoalM: 34,
  farPostTriggerBallYOffsetM: 15,
  farPostMinPlayerIQ: 52,
  farPostDurationSec: 3.1,
  farPostCooldownSec: 6.6,

  // Portador sob pressão -> meio-campista mais próximo aproxima para dar linha de passe curta
  supportTriggerOppDistM: 6.2,
  supportMinPlayerDistM: 9.0,
  supportMaxPlayerDistM: 24.0,
  supportMinPlayerIQ: 55,
  supportDurationSec: 2.3,
  supportCooldownSec: 5.7,
} as const;

export const BALL_PHYSICS_CALIBRATION = {
  gravityMps2: 14.5,
  bounceRestitution: 0.42,
  airDragShot: 0.22,
  airDragPass: 0.34,
  groundDragShot: 0.46,
  groundDragPass: 0.86,
  // Alcances verticais de interceptação / domínio (metros)
  outfieldInterceptMaxHeightM: 1.85,
  aerialTargetReachHeightM: 2.35,
  gkReachHeightM: 2.8,
  wallBlockHeightM: 2.15,
  // Raio e reação de interceptação para passes rasteiros (corredor real de bote)
  baseInterceptRadiusM: 1.15,
  maxInterceptRadiusM: 1.65,
  laneReactionDistM: 3.6,
  loftedSwitchMinDistM: 26,
} as const;

export const SET_PIECE_CALIBRATION = {
  freeKickDirectMaxDistM: 31,
  freeKickCrossMaxDistM: 43,
  freeKickPauseSec: 1.5,
  cornerPauseSec: 1.35,
  throwInPauseSec: 0.95,
  // Probabilidades de desvios, espalmadas e saídas pela linha (geram escanteios e laterais realistas)
  gkParryChance: 0.48,
  defenderShotBlockChance: 0.36,
  crossClearanceCornerChance: 0.48,
  touchlineDuelZoneM: 15.5,
  touchlineDuelOutChance: 0.44,
  underPressurePassErrorMult: 1.85,
  forcedClearanceOutChance: 0.36,
} as const;

export const OFFENSIVE_AI_CALIBRATION = {
  // 1. Anti-ping-pong e ritmo de passe
  pingPongCooldownSec: 3.2,
  pingPongOneTwoAdvanceM: 7.5,
  pingPongPenalty: 48,
  pingPongUnderPressurePenalty: 22,
  oneTwoBonus: 14,
  stagnantTerritoryGainM: 6.5,
  impatiencePassThreshold: 3,
  impatienceVerticalBonus: 18,
  impatienceSwitchBonus: 16,
  impatienceSidewaysPenalty: 14,

  // 2. Valor de zona (xT) e progressão
  xtGainWeight: 52,
  lineBreakLateralBandM: 16.0,
  lineBreakPerDefenderBonus: 9.5,
  lineBreakMaxBonus: 24,
  boxEntryBonus: 18,
  boxCutbackBonus: 12,
  congestedSwitchBonus: 20,
  opennessWeight: 1.05,

  // 3. Condução para atrair marcação
  frontConeLengthM: 12.0,
  frontConeHalfWidthM: 5.5,
  openSpacePassThreshold: 40,
  openSpaceAdvantageousPassThreshold: 32,
  openSpaceCarrySpeedFactor: 0.94,
  impatientCarrySpeedFactor: 0.98,

  // 4. Movimentação dinâmica sem bola
  shadowBlockDistM: 2.8,
  unmarkShiftM: 7.0,
  tightMarkerDistM: 3.6,
  depthRunnerCarrierSpaceM: 4.5,
  widthStretchPushX: 11.0,
  postPassMoveWindowSec: 2.6,
  postPassAdvanceX: 10.5,
} as const;
