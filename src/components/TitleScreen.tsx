import React, { useEffect, useState } from 'react';
import { Play, RotateCcw, Zap } from 'lucide-react';
import { TitleEmblem } from './ClubCrest';

interface TitleScreenProps {
  hasSavedCampaign: boolean;
  onStartNewCup: (clubName: string) => void;
  onContinueCup: () => void;
  onStartQuickMatch: (clubName: string) => void;
}

const DEMO_POSITIONS = [
  // Phase 0: Attacking transition (3-4-3)
  [
    { id: 'h1', x: 14, y: 50, team: 'home', star: false },
    { id: 'h2', x: 34, y: 24, team: 'home', star: false },
    { id: 'h3', x: 34, y: 50, team: 'home', star: false },
    { id: 'h4', x: 34, y: 76, team: 'home', star: false },
    { id: 'h5', x: 58, y: 20, team: 'home', star: true },
    { id: 'h6', x: 56, y: 50, team: 'home', star: true },
    { id: 'h7', x: 58, y: 80, team: 'home', star: false },
    { id: 'h8', x: 84, y: 22, team: 'home', star: false },
    { id: 'h9', x: 85, y: 50, team: 'home', star: true },
    { id: 'a1', x: 64, y: 36, team: 'away', star: false },
    { id: 'a2', x: 66, y: 64, team: 'away', star: false },
    { id: 'a3', x: 86, y: 38, team: 'away', star: false },
    { id: 'a4', x: 86, y: 64, team: 'away', star: false },
  ],
  // Phase 1: Defensive encirclement trap (4-4-2)
  [
    { id: 'h1', x: 14, y: 50, team: 'home', star: false },
    { id: 'h2', x: 32, y: 20, team: 'home', star: false },
    { id: 'h3', x: 30, y: 42, team: 'home', star: false },
    { id: 'h4', x: 30, y: 60, team: 'home', star: false },
    { id: 'h5', x: 46, y: 24, team: 'home', star: true },
    { id: 'h6', x: 48, y: 48, team: 'home', star: true },
    { id: 'h7', x: 46, y: 74, team: 'home', star: false },
    { id: 'h8', x: 64, y: 40, team: 'home', star: false },
    { id: 'h9', x: 66, y: 62, team: 'home', star: true },
    { id: 'a1', x: 38, y: 50, team: 'away', star: false },
    { id: 'a2', x: 54, y: 26, team: 'away', star: false },
    { id: 'a3', x: 56, y: 74, team: 'away', star: false },
    { id: 'a4', x: 74, y: 50, team: 'away', star: false },
  ],
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  hasSavedCampaign,
  onStartNewCup,
  onContinueCup,
  onStartQuickMatch,
}) => {
  const [clubName, setClubName] = useState('Esporte Clube Prancheta');
  const [demoPhase, setDemoPhase] = useState<0 | 1>(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setDemoPhase((prev) => (prev === 0 ? 1 : 0));
    }, 3200);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onStartNewCup(clubName);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clubName, onStartNewCup]);

  const pieces = DEMO_POSITIONS[demoPhase];

  return (
    <main className="min-h-screen w-full bg-[#0B1210] text-[#EDF3EF] flex flex-col justify-between px-6 py-8 md:px-14 md:py-10">
      <div className="max-w-[1360px] w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left Negative-Space Command Column (45%) */}
        <section className="lg:col-span-5 flex flex-col gap-7">
          <div>
            <TitleEmblem />
          </div>

          <div className="space-y-3 max-w-md">
            <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight leading-[1.06] text-[#EDF3EF] [text-wrap:balance]">
              Leilão sob escassez e guerra territorial em 12 zonas.
            </h1>
            <p className="text-[15px] leading-relaxed text-[#9EB3A7]">
              Dispute 14 vagas com R$ 100 contra 3 clubes bots, negocie contratos no limite do clima do empresário,
              configure duas formações e comande blocos e craques em tempo real com pausa tática livre.
            </p>
          </div>

          <div className="space-y-4 max-w-md">
            <div>
              <label htmlFor="club-name-input" className="block text-xs font-medium text-[#9EB3A7] mb-1.5">
                Nome do seu clube na Mini-Copa
              </label>
              <input
                id="club-name-input"
                type="text"
                maxLength={28}
                value={clubName}
                onChange={(e) => setClubName(e.target.value)}
                placeholder="Ex.: Atlético Prancheta"
                className="w-full h-11 px-3.5 rounded-lg bg-[#121C18] border border-[#25362E] text-sm text-[#EDF3EF] focus:outline-none focus:border-emerald-500 transition-colors"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                data-start="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onStartNewCup(clubName);
                }}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#06130E] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                Iniciar Mini-Copa
              </button>

              {hasSavedCampaign && (
                <button
                  type="button"
                  onClick={onContinueCup}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#16231E] hover:bg-[#1E2F28] border border-[#2A3F35] text-[#EDF3EF] font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-4 h-4" />
                  Continuar Campanha
                </button>
              )}

              <button
                type="button"
                onClick={() => onStartQuickMatch(clubName)}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-transparent hover:bg-[#16231E] border border-[#25362E] text-[#C5D6CC] font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Zap className="w-4 h-4 text-amber-400" />
                Partida Rápida (12 Zonas)
              </button>
            </div>
          </div>

          {/* Concise loop overview as clean unboxed metadata */}
          <div className="pt-2 border-t border-[#1D2B24] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#88A094]">
            <span>4 Clubes</span>
            <span aria-hidden="true">·</span>
            <span>Caixa R$ 100</span>
            <span aria-hidden="true">·</span>
            <span>14 Vagas</span>
            <span aria-hidden="true">·</span>
            <span>Duas Formações</span>
            <span aria-hidden="true">·</span>
            <span>Pausa Livre</span>
          </div>
        </section>

        {/* Right Interactive Tactical Pitch Centerpiece (55%) */}
        <section className="lg:col-span-7 flex flex-col gap-3" aria-label="Prévia tática do campo em 12 zonas">
          <div className="flex items-center justify-between text-xs text-[#9EB3A7] px-1">
            <span>
              Estado simulado:{' '}
              <strong className={demoPhase === 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {demoPhase === 0 ? 'Com a Bola — Caça ao Espaço (3-4-3)' : 'Sem a Bola — Armadilha de Cerco (4-4-2)'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setDemoPhase((p) => (p === 0 ? 1 : 0))}
              className="text-xs text-[#C5D6CC] hover:text-emerald-400 underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
            >
              Alternar transição
            </button>
          </div>

          <div className="relative w-full aspect-[16/10] rounded-xl border border-[#263C31] pitch-turf overflow-hidden shadow-2xl">
            {/* 4x3 Zone Grid */}
            <div className="absolute inset-0 grid grid-cols-4 grid-rows-3">
              {Array.from({ length: 12 }).map((_, idx) => {
                const line = idx % 4;
                const lane = Math.floor(idx / 4);
                const isOpenHighlight = demoPhase === 0 && line === 3 && lane === 0;
                const isRedHighlight = demoPhase === 1 && line === 1 && lane === 1;
                const isTrapAdjacent =
                  demoPhase === 1 && ((line === 1 && (lane === 0 || lane === 2)) || (line === 2 && lane === 1));

                return (
                  <div
                    key={`${line}-${lane}`}
                    className={`border border-white/10 relative transition-colors duration-700 ${
                      isOpenHighlight
                        ? 'bg-emerald-500/20'
                        : isRedHighlight
                          ? 'bg-rose-500/25'
                          : isTrapAdjacent
                            ? 'bg-amber-500/10'
                            : ''
                    }`}
                  >
                    {isOpenHighlight && (
                      <span className="absolute top-2 left-2 text-[11px] font-medium text-emerald-300">
                        Espaço Livre
                      </span>
                    )}
                    {isRedHighlight && (
                      <span className="absolute top-2 left-2 text-[11px] font-medium text-rose-300">
                        Pressão Rival
                      </span>
                    )}
                    {isTrapAdjacent && (
                      <span className="absolute bottom-2 left-2 text-[10px] text-amber-300/90">
                        Cerco
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Pitch markings SVG */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 800 500" preserveAspectRatio="none">
              <line x1="400" y1="0" x2="400" y2="500" stroke="rgba(255,255,255,0.18)" strokeWidth="2" />
              <circle cx="400" cy="250" r="64" stroke="rgba(255,255,255,0.18)" strokeWidth="2" fill="none" />
              <rect x="0" y="130" width="95" height="240" stroke="rgba(255,255,255,0.22)" strokeWidth="2" fill="none" />
              <rect x="705" y="130" width="95" height="240" stroke="rgba(255,255,255,0.22)" strokeWidth="2" fill="none" />
              {/* Tactical movement vector arrow */}
              {demoPhase === 0 ? (
                <path
                  d="M 465 100 Q 560 72 670 95"
                  stroke="#F59E0B"
                  strokeWidth="2.5"
                  strokeDasharray="6 6"
                  fill="none"
                />
              ) : (
                <path
                  d="M 380 240 L 315 250 M 368 125 L 315 245"
                  stroke="#10B981"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                  fill="none"
                />
              )}
            </svg>

            {/* Animated Tactical Pieces */}
            {pieces.map((p) => (
              <div
                key={p.id}
                style={{
                  transform: `translate(${p.x * 0.01 * 100}%, ${p.y * 0.01 * 100}%)`,
                  left: `${p.x}%`,
                  top: `${p.y}%`,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-700 ease-out flex items-center justify-center rounded-full border-2 ${
                  p.team === 'home'
                    ? p.star
                      ? 'w-7 h-7 bg-amber-500/90 border-amber-200 text-[#0B1210]'
                      : 'w-6 h-6 bg-emerald-500/90 border-emerald-200 text-[#0B1210]'
                    : 'w-6 h-6 bg-rose-600/85 border-rose-200 text-white'
                }`}
              >
                <span className="text-[10px] font-bold font-mono-num">{p.star ? '★' : ''}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-4 text-center text-[11px] text-[#7D9589] font-medium">
            <span>Linha 1 · Área Própria</span>
            <span>Linha 2 · Defesa</span>
            <span>Linha 3 · Meio-Campo</span>
            <span>Linha 4 · Ataque Rival</span>
          </div>
        </section>
      </div>

      {/* Bottom flat control hint line */}
      <footer className="max-w-[1360px] w-full mx-auto pt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#738A7E]">
        <span>Enter / Espaço para iniciar · Na partida: Espaço pausa o relógio · Arraste blocos e craques entre zonas</span>
        <span>100% offline no navegador · Salvo automaticamente</span>
      </footer>
    </main>
  );
};
