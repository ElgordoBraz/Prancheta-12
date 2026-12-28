import React, { useState } from 'react';
import { ArrowLeftRight, Play, Shield, Swords, Trophy, Volume2, VolumeX } from 'lucide-react';
import { DEFENSIVE_FORMATIONS, OFFENSIVE_FORMATIONS, SPECIAL_ABILITIES } from '../data/players';
import { computeStandings } from '../engine/cupEngine';
import {
  Club,
  CupFixture,
  DefensiveFormationId,
  OffensiveFormationId,
  Player,
} from '../types/game';
import { AbilityIcon, ClubCrest } from './ClubCrest';

interface TacticsHubProps {
  clubs: Club[];
  humanClubId: string;
  fixtures: CupFixture[];
  currentRound: 1 | 2 | 3;
  muted: boolean;
  onToggleMute: () => void;
  onUpdateClubTactics: (
    clubId: string,
    patch: Partial<Pick<Club, 'defensiveFormation' | 'offensiveFormation' | 'starterIds' | 'benchIds'>>
  ) => void;
  onStartMatch: () => void;
}

const DEF_IDS: DefensiveFormationId[] = ['4-4-2', '4-4-1-1', '5-3-2', '4-5-1'];
const OFF_IDS: OffensiveFormationId[] = ['3-4-3', '4-2-3-1', '4-3-3', '3-5-2'];
const POS_LABEL: Record<string, string> = { GK: 'GOL', DEF: 'DEF', MID: 'MEI', ATT: 'ATA' };

export const TacticsHub: React.FC<TacticsHubProps> = ({
  clubs,
  humanClubId,
  fixtures,
  currentRound,
  muted,
  onToggleMute,
  onUpdateClubTactics,
  onStartMatch,
}) => {
  const [selectedSwapId, setSelectedSwapId] = useState<string | null>(null);
  const [previewPhase, setPreviewPhase] = useState<'BOTH' | 'DEFENSE' | 'ATTACK'>('BOTH');

  const humanClub = clubs.find((c) => c.id === humanClubId)!;
  const nextFixture = fixtures.find((f) => f.round === currentRound && f.isHumanMatch);
  const opponentClub = nextFixture
    ? clubs.find((c) => c.id === (nextFixture.homeClubId === humanClubId ? nextFixture.awayClubId : nextFixture.homeClubId))
    : clubs[1];

  const standings = computeStandings(clubs, fixtures);

  const starters = humanClub.starterIds
    .map((id) => humanClub.roster.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  const bench = humanClub.benchIds
    .map((id) => humanClub.roster.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  const hasGoalkeeperStarter = starters.some((p) => p.position === 'GK');

  const handlePlayerClick = (playerId: string) => {
    if (!selectedSwapId) {
      setSelectedSwapId(playerId);
      return;
    }
    if (selectedSwapId === playerId) {
      setSelectedSwapId(null);
      return;
    }

    const firstInStarters = humanClub.starterIds.includes(selectedSwapId);
    const secondInStarters = humanClub.starterIds.includes(playerId);

    // Swap starter <-> bench
    if (firstInStarters !== secondInStarters) {
      const starterToOut = firstInStarters ? selectedSwapId : playerId;
      const benchToIn = firstInStarters ? playerId : selectedSwapId;
      const newStarters = humanClub.starterIds.map((id) => (id === starterToOut ? benchToIn : id));
      const newBench = humanClub.benchIds.map((id) => (id === benchToIn ? starterToOut : id));
      onUpdateClubTactics(humanClubId, { starterIds: newStarters, benchIds: newBench });
    }
    setSelectedSwapId(null);
  };

  const defTemplate = DEFENSIVE_FORMATIONS[humanClub.defensiveFormation];
  const offTemplate = OFFENSIVE_FORMATIONS[humanClub.offensiveFormation];

  const renderMiniBoard = (phase: 'DEFENSE' | 'ATTACK') => {
    const tmpl = phase === 'DEFENSE' ? defTemplate : offTemplate;
    const isDef = phase === 'DEFENSE';

    // Count outfielders per zone
    const counts = new Map<string, number>();
    for (const w of tmpl.zoneWeights) {
      const k = `${w.line}-${w.lane}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className={`font-semibold flex items-center gap-1.5 ${isDef ? 'text-rose-300' : 'text-emerald-300'}`}>
            {isDef ? <Shield className="w-3.5 h-3.5" /> : <Swords className="w-3.5 h-3.5" />}
            {isDef ? `Sem a Bola · ${tmpl.id}` : `Com a Bola · ${tmpl.id}`}
          </span>
          <span className="text-[11px] text-[#7E968A]">{tmpl.name.replace(tmpl.id, '').trim()}</span>
        </div>

        <div className="aspect-[16/9] rounded-lg border border-[#253B30] pitch-turf grid grid-cols-4 grid-rows-3 overflow-hidden">
          {[0, 1, 2].map((lane) =>
            [0, 1, 2, 3].map((line) => {
              const count = counts.get(`${line}-${lane}`) ?? 0;
              const isGkZone = line === 0 && lane === 1;
              return (
                <div
                  key={`${line}-${lane}`}
                  className="border border-white/10 flex flex-wrap items-center justify-center gap-1 p-1 relative"
                >
                  {isGkZone && (
                    <span className="w-4 h-4 rounded-full bg-amber-400/90 text-[#0B1210] text-[9px] font-bold flex items-center justify-center">
                      G
                    </span>
                  )}
                  {Array.from({ length: count }).map((_, i) => (
                    <span
                      key={i}
                      className={`w-4 h-4 rounded-full border ${
                        isDef
                          ? 'bg-rose-500/80 border-rose-200'
                          : 'bg-emerald-500/85 border-emerald-200'
                      }`}
                    />
                  ))}
                </div>
              );
            })
          )}
        </div>
        <p className="text-[11px] text-[#8CA397]">{tmpl.summary}</p>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#0B1210] text-[#EDF3EF] flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-[#1E2E26] bg-[#0E1714] px-4 md:px-8 py-3.5">
        <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ClubCrest
              shortName={humanClub.shortName}
              primaryColor={humanClub.primaryColor}
              accentColor={humanClub.accentColor}
              size={40}
            />
            <div>
              <h1 className="font-display text-2xl font-bold leading-none">
                Prancheta Tática — Rodada {currentRound} de 3
              </h1>
              <p className="text-xs text-[#8CA397] mt-0.5">
                Próximo confronto: <strong className="text-[#EDF3EF]">{humanClub.name}</strong> vs{' '}
                <strong style={{ color: opponentClub?.primaryColor }}>{opponentClub?.name}</strong> ({opponentClub?.archetypeLabel})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label={muted ? 'Ativar som' : 'Silenciar som'}
              onClick={onToggleMute}
              className="p-2.5 rounded-lg bg-[#16231E] hover:bg-[#1E2F28] border border-[#2A3F35] text-[#C5D6CC] cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onStartMatch}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              Ir para a Partida (Rodada {currentRound})
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 md:px-8 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Center Column: Dual Formations + Preview + Mini-Copa Standings (7 cols) */}
        <section className="lg:col-span-7 space-y-6">
          {/* Dual Formation Configurator */}
          <div className="rounded-xl bg-[#121C18] border border-[#25362E] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#EDF3EF]">
                  Duas Formações (Transição Automática)
                </h2>
                <p className="text-xs text-[#8CA397]">
                  Ao ganhar ou perder a posse em campo, seus 11 titulares transitam automaticamente entre os dois desenhos.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1512] border border-[#22332B]">
                {(
                  [
                    ['BOTH', 'Lado a lado'],
                    ['DEFENSE', 'Defesa'],
                    ['ATTACK', 'Ataque'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreviewPhase(key)}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      previewPhase === key ? 'bg-[#22352C] text-[#EDF3EF]' : 'text-[#88A094] hover:text-[#DCE7E1]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Formation Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  Formação Sem a Bola (Defesa)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {DEF_IDS.map((id) => {
                    const active = humanClub.defensiveFormation === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onUpdateClubTactics(humanClubId, { defensiveFormation: id })}
                        className={`py-2.5 px-3 rounded-lg border text-sm font-mono-num font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                            : 'bg-[#0E1613] border-[#22332B] text-[#B7C9BF] hover:border-[#3A5448]'
                        }`}
                      >
                        {id}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Swords className="w-3.5 h-3.5" />
                  Formação Com a Bola (Ataque)
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {OFF_IDS.map((id) => {
                    const active = humanClub.offensiveFormation === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onUpdateClubTactics(humanClubId, { offensiveFormation: id })}
                        className={`py-2.5 px-3 rounded-lg border text-sm font-mono-num font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-[#0E1613] border-[#22332B] text-[#B7C9BF] hover:border-[#3A5448]'
                        }`}
                      >
                        {id}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 12-Zone Formation Previews */}
            <div className={`grid gap-4 ${previewPhase === 'BOTH' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
              {(previewPhase === 'BOTH' || previewPhase === 'DEFENSE') && renderMiniBoard('DEFENSE')}
              {(previewPhase === 'BOTH' || previewPhase === 'ATTACK') && renderMiniBoard('ATTACK')}
            </div>
          </div>

          {/* Mini-Copa 4-Club Standings Table */}
          <div className="rounded-xl bg-[#121C18] border border-[#25362E] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                Tabela da Mini-Copa (Pontos Corridos · 3 Rodadas)
              </h2>
              <span className="text-xs text-[#88A094]">Critérios: Pts · Vitórias · Saldo</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#22332B] text-left text-xs text-[#88A094]">
                    <th className="py-2 pr-2 font-medium">#</th>
                    <th className="py-2 px-2 font-medium">Clube</th>
                    <th className="py-2 px-2 text-right font-medium">P</th>
                    <th className="py-2 px-2 text-right font-medium">J</th>
                    <th className="py-2 px-2 text-right font-medium">V</th>
                    <th className="py-2 px-2 text-right font-medium">E</th>
                    <th className="py-2 px-2 text-right font-medium">D</th>
                    <th className="py-2 px-2 text-right font-medium">SG</th>
                    <th className="py-2 pl-2 text-right font-medium">GP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2822]">
                  {standings.map((row, idx) => (
                    <tr
                      key={row.clubId}
                      className={row.isHuman ? 'bg-emerald-950/35 font-semibold text-[#EDF3EF]' : 'text-[#C5D6CC]'}
                    >
                      <td className="py-2.5 pr-2 font-mono-num text-xs text-[#88A094]">{idx + 1}</td>
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: row.color }} />
                          <span className="truncate">{row.clubName}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-num font-bold text-emerald-400">{row.points}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{row.played}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{row.won}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{row.drawn}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num">{row.lost}</td>
                      <td className="py-2.5 px-2 text-right font-mono-num">
                        {row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono-num">{row.goalsFor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Right Column: 11 Starters + 3 Reserves Squad Manager (5 cols) */}
        <aside className="lg:col-span-5 rounded-xl bg-[#121C18] border border-[#25362E] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#EDF3EF]">
                Escalação (11 Titulares + 3 Reservas)
              </h2>
              <p className="text-xs text-[#8CA397]">
                Clique em um titular e depois em um reserva para alternar e poupar fôlego.
              </p>
            </div>
            <ArrowLeftRight className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>

          {!hasGoalkeeperStarter && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
              Atenção: você está sem goleiro entre os 11 titulares. Escale um goleiro para reforçar as Chances Claras.
            </div>
          )}

          {/* Starters List */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-emerald-400">Titulares ({starters.length})</div>
            <div className="space-y-1.5 max-h-[370px] overflow-y-auto pr-1">
              {starters.map((p) => {
                const isSelected = selectedSwapId === p.id;
                const lowStamina = p.stamina < 65;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePlayerClick(p.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-500/20 border-emerald-400'
                        : 'bg-[#0E1613] border-[#1E2E26] hover:border-[#354E42]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-num text-[11px] font-bold text-emerald-400 w-7 shrink-0">
                        {POS_LABEL[p.position]}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#EDF3EF] truncate flex items-center gap-1.5">
                          {p.name}
                          {p.ability && (
                            <span title={SPECIAL_ABILITIES[p.ability].name}>
                              <AbilityIcon ability={p.ability} size={14} />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#88A094]">
                          OVR {p.overall} · VEL {p.attributes.velocidade} · FIS {p.attributes.fisico}
                          {p.ability ? ` · ${SPECIAL_ABILITIES[p.ability].shortLabel}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 w-16">
                      <div
                        className={`font-mono-num text-xs font-bold ${
                          lowStamina ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {Math.round(p.stamina)}%
                      </div>
                      <div className="h-1.5 rounded-full bg-[#1C2A23] overflow-hidden mt-0.5">
                        <div
                          className={`h-full ${lowStamina ? 'bg-amber-400' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.round(p.stamina)}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bench List */}
          <div className="space-y-1.5 pt-2 border-t border-[#1E2E26]">
            <div className="text-xs font-semibold text-amber-300">Banco de Reservas ({bench.length})</div>
            <div className="space-y-1.5">
              {bench.map((p) => {
                const isSelected = selectedSwapId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePlayerClick(p.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-400'
                        : 'bg-[#101915] border-[#24362D] hover:border-[#3A5448]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-num text-[11px] font-bold text-amber-300 w-7 shrink-0">
                        {POS_LABEL[p.position]}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#EDF3EF] truncate flex items-center gap-1.5">
                          {p.name}
                          {p.ability && <AbilityIcon ability={p.ability} size={14} />}
                        </div>
                        <div className="text-[11px] text-[#88A094]">
                          OVR {p.overall} · {p.roleLabel}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono-num text-xs font-bold text-emerald-400 shrink-0">
                      {Math.round(p.stamina)}%
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
};
