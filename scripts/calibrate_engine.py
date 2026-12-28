#!/usr/bin/env python3
"""
Calibração offline do motor do Prancheta 12 usando bases abertas reais:
1. Metrica Sports Sample Data (25 fps tracking X/Y) -> compactação e deslocamento do bloco com a bola
2. SkillCorner Open Data (dynamic_events.csv / phases_of_play.csv) -> gatilhos de corridas sem bola
3. Hudl / StatsBomb Open Data (FIFA World Cup 2022) -> probabilidades de decisão por zona e pressão

Uso:
    python3 scripts/calibrate_engine.py

Os arquivos brutos ficam em /tmp/prancheta_calib (fora do Git e fora do bundle).
Saída: src/sandbox/calibration.ts
"""

from __future__ import annotations

import csv
import json
import math
import statistics
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

CACHE_DIR = Path("/tmp/prancheta_calib")
CACHE_DIR.mkdir(parents=True, exist_ok=True)

PITCH_W = 105.0
PITCH_H = 68.0
OUT_TS = Path(__file__).resolve().parent.parent / "src" / "sandbox" / "calibration.ts"


def fetch_cached(url: str, filename: str) -> Path:
    dest = CACHE_DIR / filename
    if dest.exists() and dest.stat().st_size > 100:
        return dest
    print(f"  [download] {filename} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "Prancheta12-Calibrator/1.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        dest.write_bytes(resp.read())
    return dest


def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def linear_slope(xs: list[float], ys: list[float]) -> float:
    if len(xs) < 10:
        return 0.0
    mx = statistics.fmean(xs)
    my = statistics.fmean(ys)
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den = sum((x - mx) ** 2 for x in xs)
    return num / den if den > 1e-6 else 0.0


def analyze_metrica() -> dict:
    print("\n1) Analisando Metrica Sports Sample Data (Sample_Game_1 & Sample_Game_2)...")
    base = "https://raw.githubusercontent.com/metrica-sports/sample-data/master/data"

    lengths: list[float] = []
    widths: list[float] = []
    widths_low: list[float] = []
    widths_high: list[float] = []
    line_gaps: list[float] = []
    ball_xs: list[float] = []
    cent_xs: list[float] = []
    ball_ys: list[float] = []
    cent_ys: list[float] = []

    sampled_frames = 0

    for game in ("Sample_Game_1", "Sample_Game_2"):
        for side in ("Home_Team", "Away_Team"):
            fname = f"{game}_RawTrackingData_{side}.csv"
            path = fetch_cached(f"{base}/{game}/{fname}", fname)
            with path.open("r", encoding="utf-8", errors="ignore") as f:
                reader = csv.reader(f)
                next(reader, None)  # team row
                next(reader, None)  # jersey row
                header = next(reader, None)
                if not header:
                    continue

                # Últimas 2 colunas são Ball x, y
                ball_idx = len(header) - 2
                player_starts = [i for i in range(3, ball_idx, 2)]

                for row_i, row in enumerate(reader):
                    # Subamostra 1 a cada 10 frames (~2.5 fps) para velocidade e baixa autocorrelação
                    if row_i % 10 != 0:
                        continue
                    if len(row) < ball_idx + 2:
                        continue
                    bx_s, by_s = row[ball_idx], row[ball_idx + 1]
                    if not bx_s or not by_s:
                        continue
                    try:
                        bx = float(bx_s) * PITCH_W
                        by = float(by_s) * PITCH_H
                    except ValueError:
                        continue
                    if not (0 <= bx <= PITCH_W and 0 <= by <= PITCH_H):
                        continue

                    pts: list[tuple[float, float]] = []
                    for i in player_starts:
                        xs, ys = row[i], row[i + 1]
                        if not xs or not ys:
                            continue
                        try:
                            px = float(xs) * PITCH_W
                            py = float(ys) * PITCH_H
                            if 0 <= px <= PITCH_W and 0 <= py <= PITCH_H:
                                pts.append((px, py))
                        except ValueError:
                            continue

                    if len(pts) < 10:
                        continue

                    # Remove o goleiro (jogador mais extremo no eixo X)
                    mean_x = statistics.fmean(p[0] for p in pts)
                    sorted_x = sorted(pts, key=lambda p: p[0])
                    if abs(sorted_x[0][0] - mean_x) >= abs(sorted_x[-1][0] - mean_x):
                        outfield = sorted_x[1:]
                    else:
                        outfield = sorted_x[:-1]

                    if len(outfield) < 9:
                        continue

                    ox = sorted(p[0] for p in outfield)
                    oy = sorted(p[1] for p in outfield)
                    blk_len = ox[-1] - ox[0]
                    blk_wid = oy[-1] - oy[0]

                    # Filtra frames de bola parada / dispersos extremos
                    if 14 <= blk_len <= 68 and 18 <= blk_wid <= 64:
                        lengths.append(blk_len)
                        widths.append(blk_wid)
                        cx = statistics.fmean(ox)
                        cy = statistics.fmean(oy)
                        ball_xs.append(bx)
                        cent_xs.append(cx)
                        ball_ys.append(by)
                        cent_ys.append(cy)

                        # Distância média entre quartis de linha (def -> meio -> ataque)
                        n = len(ox)
                        def_line = statistics.fmean(ox[: max(1, n // 3)])
                        mid_line = statistics.fmean(ox[n // 3 : max(n // 3 + 1, (2 * n) // 3)])
                        att_line = statistics.fmean(ox[(2 * n) // 3 :])
                        line_gaps.append(((mid_line - def_line) + (att_line - mid_line)) / 2.0)

                        # Bloco mais baixo vs mais avançado relativo à distância da bola
                        if abs(bx - cx) < 25:
                            if blk_len < 34:
                                widths_low.append(blk_wid)
                            elif blk_len > 42:
                                widths_high.append(blk_wid)
                        sampled_frames += 1

    slope_x = linear_slope(ball_xs, cent_xs)
    slope_y = linear_slope(ball_ys, cent_ys)
    med_len = statistics.median(lengths)
    med_wid = statistics.median(widths)
    p25_wid = statistics.quantiles(widths, n=4)[0]
    p75_wid = statistics.quantiles(widths, n=4)[2]
    med_gap = statistics.median(line_gaps)

    result = {
        "frames": sampled_frames,
        "medianBlockLengthM": round(med_len, 2),
        "medianBlockWidthM": round(med_wid, 2),
        "compactWidthP25M": round(p25_wid, 2),
        "wideWidthP75M": round(p75_wid, 2),
        "medianInterLineGapM": round(med_gap, 2),
        "ballShiftXSlope": round(slope_x, 3),
        "ballShiftYSlope": round(slope_y, 3),
    }
    print("   ->", result)
    return result


def analyze_skillcorner() -> dict:
    print("\n2) Analisando SkillCorner Open Data (dynamic_events & phases_of_play)...")
    base = "https://raw.githubusercontent.com/SkillCorner/opendata/master/data"
    matches_path = fetch_cached(f"{base}/matches.json", "sc_matches.json")
    matches = json.loads(matches_path.read_text(encoding="utf-8"))
    sample_ids = [m["id"] for m in matches[:4]]

    run_types = Counter()
    run_phases = Counter()
    run_by_channel = Counter()
    phase_counts = Counter()
    total_events = 0
    offball_events = 0

    for mid in sample_ids:
        ev_name = f"sc_{mid}_dynamic_events.csv"
        ev_path = fetch_cached(f"{base}/matches/{mid}/{mid}_dynamic_events.csv", ev_name)
        with ev_path.open("r", encoding="utf-8", errors="ignore") as f:
            reader = csv.DictReader(f)
            for row in reader:
                total_events += 1
                etype = (row.get("event_type") or "").strip()
                esub = (row.get("event_subtype") or "").strip()
                phase = (row.get("team_in_possession_phase_type") or "").strip()
                x_s = (row.get("x_start") or "").strip()
                y_s = (row.get("y_start") or "").strip()
                if phase:
                    phase_counts[phase] += 1

                if etype == "off_ball_run":
                    offball_events += 1
                    run_types[esub or "other"] += 1
                    if phase:
                        run_phases[phase] += 1
                    try:
                        x_val = float(x_s)
                        y_val = float(y_s)
                        # SkillCorner usa centro em (0, 0): x em [-52.5, 52.5], y em [-34, 34]
                        in_final_third = x_val > 17.5
                        in_wide = abs(y_val) > 15.0
                        if in_final_third and in_wide:
                            run_by_channel[f"FINAL_WIDE:{esub}"] += 1
                        elif in_final_third:
                            run_by_channel[f"FINAL_CENTER:{esub}"] += 1
                        elif in_wide:
                            run_by_channel[f"MID_WIDE:{esub}"] += 1
                        else:
                            run_by_channel[f"MID_CENTER:{esub}"] += 1
                    except ValueError:
                        pass

    total_runs = max(1, offball_events)
    shares = {k: round(v / total_runs, 3) for k, v in run_types.most_common(10)}
    result = {
        "matchesSampled": len(sample_ids),
        "totalDynamicEvents": total_events,
        "offBallRuns": offball_events,
        "runSubtypeShares": shares,
        "topRunPhases": dict(run_phases.most_common(6)),
        "topFinalWideRuns": dict(
            [(k.split(":", 1)[1], v) for k, v in run_by_channel.most_common() if k.startswith("FINAL_WIDE:")][:5]
        ),
    }
    print("   ->", result)
    return result


def analyze_statsbomb() -> dict:
    print("\n3) Analisando Hudl / StatsBomb Open Data (FIFA World Cup 2022)...")
    base = "https://raw.githubusercontent.com/hudl/open-data/master/data"
    matches_path = fetch_cached(f"{base}/matches/43/106.json", "sb_wc2022_matches.json")
    matches = json.loads(matches_path.read_text(encoding="utf-8"))
    sample_ids = [m["match_id"] for m in matches[:8]]

    # StatsBomb pitch: 120x80 -> escalar para 105x68
    SX = PITCH_W / 120.0
    SY = PITCH_H / 80.0

    zone_actions: dict[str, Counter] = defaultdict(Counter)
    pressure_actions: dict[str, Counter] = defaultdict(Counter)
    pass_lengths_mid: list[float] = []
    pass_lengths_final: list[float] = []
    shot_dists: list[float] = []
    cross_count = 0
    final_wide_passes = 0
    total_passes = 0
    total_shots = 0
    total_carries = 0
    total_dribbles = 0

    for mid in sample_ids:
        ev_name = f"sb_{mid}_events.json"
        ev_path = fetch_cached(f"{base}/events/{mid}.json", ev_name)
        events = json.loads(ev_path.read_text(encoding="utf-8"))
        for ev in events:
            etype = ev.get("type", {}).get("name", "")
            loc = ev.get("location")
            if not loc or len(loc) < 2:
                continue
            x = loc[0] * SX
            y = loc[1] * SY
            under_p = bool(ev.get("under_pressure"))
            is_wide = abs(y - PITCH_H / 2.0) > 16.0

            if x < 35:
                zone = "OWN_THIRD"
            elif x < 70:
                zone = "MID_WIDE" if is_wide else "MID_CENTER"
            else:
                zone = "FINAL_WIDE" if is_wide else "FINAL_CENTER"

            if etype == "Pass":
                total_passes += 1
                pinfo = ev.get("pass", {})
                is_cross = bool(pinfo.get("cross"))
                if zone == "FINAL_WIDE":
                    final_wide_passes += 1
                    if is_cross:
                        cross_count += 1
                act = "CROSS" if is_cross else "PASS"
                zone_actions[zone][act] += 1
                pressure_actions["PRESSURED" if under_p else "FREE"][act] += 1

                plen = pinfo.get("length")
                if isinstance(plen, (int, float)):
                    plen_m = float(plen) * SX
                    if 35 <= x < 70:
                        pass_lengths_mid.append(plen_m)
                    elif x >= 70:
                        pass_lengths_final.append(plen_m)

            elif etype == "Shot":
                total_shots += 1
                zone_actions[zone]["SHOT"] += 1
                pressure_actions["PRESSURED" if under_p else "FREE"]["SHOT"] += 1
                dist_goal = math.hypot(PITCH_W - x, PITCH_H / 2.0 - y)
                shot_dists.append(dist_goal)

            elif etype == "Carry":
                total_carries += 1
                zone_actions[zone]["CARRY"] += 1
                pressure_actions["PRESSURED" if under_p else "FREE"]["CARRY"] += 1

            elif etype == "Dribble":
                total_dribbles += 1
                zone_actions[zone]["DRIBBLE"] += 1
                pressure_actions["PRESSURED" if under_p else "FREE"]["DRIBBLE"] += 1

    def to_pct(c: Counter) -> dict[str, float]:
        tot = max(1, sum(c.values()))
        return {k: round(v / tot, 3) for k, v in sorted(c.items())}

    shot_dists_sorted = sorted(shot_dists)
    p75_shot = shot_dists_sorted[int(len(shot_dists_sorted) * 0.75)] if shot_dists_sorted else 22.0
    p85_shot = shot_dists_sorted[int(len(shot_dists_sorted) * 0.85)] if shot_dists_sorted else 25.0

    result = {
        "matchesSampled": len(sample_ids),
        "totals": {
            "passes": total_passes,
            "shots": total_shots,
            "carries": total_carries,
            "dribbles": total_dribbles,
            "crossesInFinalWide": cross_count,
            "finalWidePasses": final_wide_passes,
        },
        "crossRateFinalWide": round(cross_count / max(1, final_wide_passes), 3),
        "medianPassLengthMidM": round(statistics.median(pass_lengths_mid), 2),
        "medianPassLengthFinalM": round(statistics.median(pass_lengths_final), 2),
        "medianShotDistM": round(statistics.median(shot_dists), 2),
        "p75ShotDistM": round(p75_shot, 2),
        "p85ShotDistM": round(p85_shot, 2),
        "zoneActionShares": {z: to_pct(c) for z, c in sorted(zone_actions.items())},
        "pressureActionShares": {k: to_pct(c) for k, c in sorted(pressure_actions.items())},
    }
    print("   ->", result)
    return result


def write_calibration_ts(metrica: dict, sc: dict, sb: dict) -> None:
    # Deriva pesos de Utility AI e âncoras limitados a faixas saudáveis para o 2D em 2 minutos
    shift_x_base = clamp(metrica["ballShiftXSlope"], 0.28, 0.52)
    shift_x_attack = round(clamp(shift_x_base * 0.92, 0.30, 0.44), 3)
    shift_x_defense = round(clamp(shift_x_base * 1.12, 0.38, 0.52), 3)
    shift_y = round(clamp(metrica["ballShiftYSlope"], 0.20, 0.38), 3)

    # StatsBomb: chute mais frequente dentro da faixa real (P75–P85) em vez de chutes aleatórios de muito longe
    shoot_range = round(clamp(sb["p75ShotDistM"] + 1.5, 20.5, 26.5), 1)
    shoot_range_agg = round(clamp(sb["p85ShotDistM"] + 7.5, 29.0, 36.0), 1)
    shoot_width = round(clamp(sb["medianShotDistM"] * 0.92, 13.5, 17.5), 1)

    # Cruzamento no corredor final calibrado pela taxa real em FINAL_WIDE
    cross_rate = sb["crossRateFinalWide"]
    cross_prob = round(clamp(0.45 + cross_rate * 1.8, 0.50, 0.85), 2)

    # Passe curto baseado na mediana real de passe no meio-campo
    med_mid_pass = sb["medianPassLengthMidM"]
    short_pass_max_m = round(clamp(med_mid_pass + 6.5, 20.0, 27.0), 1)

    # Diferença de passe sob pressão vs livre (StatsBomb)
    press_pass = sb["pressureActionShares"].get("PRESSURED", {}).get("PASS", 0.5)
    free_pass = sb["pressureActionShares"].get("FREE", {}).get("PASS", 0.5)
    pressure_safety_bonus = round(clamp(14.0 + max(0.0, (press_pass - free_pass) + 0.08) * 40.0, 14.0, 24.0), 1)

    # Gatilhos sem bola (SkillCorner)
    sc_shares = sc["runSubtypeShares"]
    in_behind_share = sc_shares.get("behind", sc_shares.get("run_in_behind", 0.085))
    cross_recv_share = sc_shares.get("cross_receiver", 0.086)
    support_share = sc_shares.get("support", 0.157)
    far_post_cooldown = round(clamp(7.5 - cross_recv_share * 10.0, 4.5, 7.5), 1)
    support_cooldown = round(clamp(7.0 - support_share * 8.0, 4.2, 6.8), 1)
    through_vision_weight = round(clamp(12.0 + in_behind_share * 22.0, 12.0, 20.0), 1)

    ts = f"""/**
 * ARQUIVO GERADO AUTOMATICAMENTE POR scripts/calibrate_engine.py
 *
 * Resumo dos dados reais analisados (processamento offline, zero peso extra no bundle):
 * - Metrica Sports Sample Data (Sample_Game_1 & Sample_Game_2, {metrica['frames']} frames):
 *     comprimento mediano do bloco = {metrica['medianBlockLengthM']}m
 *     largura mediana = {metrica['medianBlockWidthM']}m (P25 compacto = {metrica['compactWidthP25M']}m, P75 aberto = {metrica['wideWidthP75M']}m)
 *     distância média entre linhas = {metrica['medianInterLineGapM']}m
 *     correlação bola→bloco: shiftX = {metrica['ballShiftXSlope']}, shiftY = {metrica['ballShiftYSlope']}
 * - SkillCorner Open Data ({sc['matchesSampled']} jogos, {sc['offBallRuns']} off-ball runs de {sc['totalDynamicEvents']} eventos dinâmicos):
 *     principais corridas = {json.dumps(sc_shares, ensure_ascii=False)}
 * - Hudl / StatsBomb Open Data (FIFA World Cup 2022, {sb['matchesSampled']} jogos, {sb['totals']['passes']} passes / {sb['totals']['shots']} chutes):
 *     passe mediano (meio = {sb['medianPassLengthMidM']}m, final = {sb['medianPassLengthFinalM']}m)
 *     distância de chute (mediana = {sb['medianShotDistM']}m, P75 = {sb['p75ShotDistM']}m, P85 = {sb['p85ShotDistM']}m)
 *     taxa de cruzamento no corredor lateral final = {sb['crossRateFinalWide']}
 */

export const CALIBRATION_META = {{
  metricaFrames: {metrica['frames']},
  metricaBlockLengthM: {metrica['medianBlockLengthM']},
  metricaBlockWidthM: {metrica['medianBlockWidthM']},
  metricaCompactWidthP25M: {metrica['compactWidthP25M']},
  metricaWideWidthP75M: {metrica['wideWidthP75M']},
  metricaInterLineGapM: {metrica['medianInterLineGapM']},
  skillCornerMatches: {sc['matchesSampled']},
  skillCornerOffBallRuns: {sc['offBallRuns']},
  statsBombMatches: {sb['matchesSampled']},
  statsBombPasses: {sb['totals']['passes']},
  statsBombShots: {sb['totals']['shots']},
  statsBombCrossRateFinalWide: {sb['crossRateFinalWide']},
  statsBombMedianPassMidM: {sb['medianPassLengthMidM']},
  statsBombMedianShotDistM: {sb['medianShotDistM']},
}} as const;

export const TRACKING_CALIBRATION = {{
  ballShiftXAttack: {shift_x_attack},
  ballShiftXDefense: {shift_x_defense},
  ballShiftY: {shift_y},
  lowBlockRetreatM: 12.0,
  lowBlockNarrowFactor: 0.16,
  compactCenterFactor: 0.30,
  widePlayPushM: 8.8,
  highPressPushM: 11.5,
  targetBlockLengthM: {metrica['medianBlockLengthM']},
  targetBlockWidthM: {metrica['medianBlockWidthM']},
  compactWidthP25M: {metrica['compactWidthP25M']},
  wideWidthP75M: {metrica['wideWidthP75M']},
}} as const;

export const DECISION_CALIBRATION = {{
  shootRangeM: {shoot_range},
  shootRangeAggressiveM: {shoot_range_agg},
  shootWidthM: {shoot_width},
  longShotOpenRangeM: {round(shoot_range + 4.5, 1)},
  finalThirdCrossDistM: 26.5,
  finalThirdCrossOverlapDistM: 28.5,
  finalThirdCrossProb: {cross_prob},
  shortPassMaxM: {short_pass_max_m},
  shortPassBonus: 17,
  longPassPenalty: -20,
  underPressureSafetyBonus: {pressure_safety_bonus},
  throughBallVisionWeight: {through_vision_weight},
  fastCounterVerticalBonus: 18,
  centralCongestionWideBonus: 17,
  passBaseThreshold: 20,
  possessionShortThreshold: 15,
}} as const;

export const OFFBALL_RUN_TRIGGERS = {{
  // Bola aberta no flanco no terço final -> atacante/ponta oposto ataca a segunda trave
  farPostTriggerBallDistToGoalM: 34,
  farPostTriggerBallYOffsetM: 15,
  farPostMinPlayerIQ: 52,
  farPostDurationSec: 3.1,
  farPostCooldownSec: {far_post_cooldown},

  // Portador sob pressão -> meio-campista mais próximo aproxima para dar linha de passe curta
  supportTriggerOppDistM: 6.2,
  supportMinPlayerDistM: 9.0,
  supportMaxPlayerDistM: 24.0,
  supportMinPlayerIQ: 55,
  supportDurationSec: 2.3,
  supportCooldownSec: {support_cooldown},
}} as const;
"""
    OUT_TS.write_text(ts, encoding="utf-8")
    print(f"\n✓ Arquivo gerado com sucesso: {OUT_TS}")


def main() -> None:
    metrica = analyze_metrica()
    sc = analyze_skillcorner()
    sb = analyze_statsbomb()
    write_calibration_ts(metrica, sc, sb)


if __name__ == "__main__":
    main()
