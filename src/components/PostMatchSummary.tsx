import React from 'react';
import { ArrowRight, RotateCcw, Trophy } from 'lucide-react';
import { computeStandings } from '../engine/cupEngine';
import { Club, CupFixture, PostMatchReport } from '../types/game';
import { ClubCrest } from './ClubCrest';

interface PostMatchSummaryProps {
  clubs: Club[];
  humanClubId: string;
  fixtures: CupFixture[];
  report: PostMatchReport;
  isCupFinished: boolean;
  onContinueToNextRound: () => void;
  onStartNewCup: () => void;
}

export const PostMatchSummary: React.FC<PostMatchSummaryProps> = ({
  clubs,
  humanClubId,
  fixtures,
  report,
  isCupFinished,
  onContinueToNextRound,
  onStartNewCup,
}) => {
  const standings = computeStandings(clubs, fixtures);
  const champion = standings[0];
  const humanRank = standings.findIndex((r) => r.clubId === humanClubId) + 1;

  const getClub = (id: string) => clubs.find((c) => c.id === id)!;
  const hHome = getClub(report.humanFixture.homeClubId);
  const hAway = getClub(report.humanFixture.awayClubId);
  const oHome = getClub(report.otherFixture.homeClubId);
  const oAway = getClub(report.otherFixture.awayClubId);

  const totalPoss = Math.max(1, report.stats.homePossessionTicks + report.stats.awayPossessionTicks);
  const possPct = Math.round((report.stats.homePossessionTicks / totalPoss) * 100);

  return (
    <main className="min-h-screen bg-[#0B1210] text-[#EDF3EF] px-4 md:px-8 py-8 flex items-center justify-center">
      <div className="w-full max-w-4xl space-y-6">
        {/* Cup Champion Banner if Round 3 Completed */}
        {isCupFinished && (
          <section className="rounded-xl bg-[#13221C] border border-amber-400/50 p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center">
                <Trophy className="w-6 h-6 text-amber-400" />
              </div>
              <div>
                <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider">
                  Encerramento da Mini-Copa
                </div>
                <h1 className="font-display text-3xl md:text-4xl font-extrabold">
                  {champion.isHuman
                    ? `Campeão da Mini-Copa! ${champion.clubName}`
                    : `${champion.clubName} conquista a Mini-Copa`}
                </h1>
                <p className="text-sm text-[#A9BEB2]">
                  {champion.isHuman
                    ? `Título garantido com ${champion.points} pontos em 3 rodadas!`
                    : `Você encerrou na ${humanRank}ª colocação.`}
                </p>
              </div>
            </div>

            <button
              type="button"
              data-start="true"
              onClick={onStartNewCup}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Jogar Nova Mini-Copa
            </button>
          </section>
        )}

        {/* Match Report Card */}
        <section className="rounded-xl bg-[#121C18] border border-[#25362E] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2E26] pb-4">
            <div>
              <div className="text-xs text-[#88A094]">Resumo da Rodada {report.round} de 3</div>
              <h2 className="font-display text-3xl font-bold">Placar e Desempenho Territorial</h2>
            </div>
            <div className="text-xs text-[#9EB3A7] font-mono-num">
              Outro jogo: {oHome.shortName} {report.otherFixture.homeGoals} × {report.otherFixture.awayGoals}{' '}
              {oAway.shortName}
            </div>
          </div>

          <div className="flex items-center justify-center gap-6 py-2">
            <div className="flex items-center gap-3">
              <ClubCrest shortName={hHome.shortName} primaryColor={hHome.primaryColor} size={46} />
              <span className="font-display text-2xl font-bold">{hHome.name}</span>
            </div>
            <div className="px-5 py-2 rounded-xl bg-[#0B1210] border border-[#24362D] font-display text-4xl font-extrabold font-mono-num">
              <span className="text-emerald-400">{report.humanFixture.homeGoals}</span>
              <span className="text-[#5B7066] mx-2">×</span>
              <span className="text-rose-400">{report.humanFixture.awayGoals}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-display text-2xl font-bold">{hAway.name}</span>
              <ClubCrest shortName={hAway.shortName} primaryColor={hAway.primaryColor} size={46} />
            </div>
          </div>

          {/* Key Match KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg bg-[#0E1613] border border-[#1E2E26]">
              <div className="text-xs text-[#88A094]">Posse Territorial</div>
              <div className="font-mono-num text-xl font-bold text-emerald-400 mt-0.5">{possPct}%</div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0E1613] border border-[#1E2E26]">
              <div className="text-xs text-[#88A094]">Chances Claras</div>
              <div className="font-mono-num text-xl font-bold text-[#EDF3EF] mt-0.5">
                {report.stats.homeChances} × {report.stats.awayChances}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0E1613] border border-[#1E2E26]">
              <div className="text-xs text-[#88A094]">Desarmes por Cerco</div>
              <div className="font-mono-num text-xl font-bold text-amber-300 mt-0.5">
                {report.stats.homeSteals} × {report.stats.awaySteals}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0E1613] border border-[#1E2E26]">
              <div className="text-xs text-[#88A094]">Fôlego Médio Final</div>
              <div className="font-mono-num text-xl font-bold text-[#EDF3EF] mt-0.5">{report.avgStaminaEnd}%</div>
            </div>
          </div>

          {!isCupFinished && (
            <p className="text-xs text-[#9EB3A7]">
              Fadiga acumulada aplicada ao elenco: titulares recuperam parcialmente e reservas descansados voltam mais inteiros para a Rodada {report.round + 1}.
            </p>
          )}
        </section>

        {/* Updated Standings Table */}
        <section className="rounded-xl bg-[#121C18] border border-[#25362E] p-6 space-y-4">
          <h3 className="font-display text-2xl font-bold">Classificação Atualizada</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#22332B] text-left text-xs text-[#88A094]">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 px-2">Clube</th>
                  <th className="py-2 px-2 text-right">Pts</th>
                  <th className="py-2 px-2 text-right">J</th>
                  <th className="py-2 px-2 text-right">V</th>
                  <th className="py-2 px-2 text-right">E</th>
                  <th className="py-2 px-2 text-right">D</th>
                  <th className="py-2 px-2 text-right">SG</th>
                  <th className="py-2 pl-2 text-right">GP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2822]">
                {standings.map((row, idx) => (
                  <tr
                    key={row.clubId}
                    className={row.isHuman ? 'bg-emerald-950/40 font-semibold text-[#EDF3EF]' : 'text-[#C5D6CC]'}
                  >
                    <td className="py-2.5 pr-2 font-mono-num text-xs text-[#88A094]">{idx + 1}</td>
                    <td className="py-2.5 px-2 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: row.color }} />
                      {row.clubName}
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

          <div className="pt-2 flex justify-end">
            {!isCupFinished ? (
              <button
                type="button"
                onClick={onContinueToNextRound}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm cursor-pointer whitespace-nowrap"
              >
                Preparar Rodada {report.round + 1} na Prancheta
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartNewCup}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Iniciar Nova Mini-Copa
              </button>
            )}
          </div>
        </section>
      </div>
    </main>
  );
};
