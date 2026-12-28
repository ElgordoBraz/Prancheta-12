import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuctionRoom } from './components/AuctionRoom';
import { MatchArena } from './components/MatchArena';
import { PostMatchSummary } from './components/PostMatchSummary';
import { TacticsHub } from './components/TacticsHub';
import { TitleScreen } from './components/TitleScreen';
import {
  clearCampaignStorage,
  completeCupRound,
  createNewCampaign,
  createQuickMatchCampaign,
  loadCampaignFromStorage,
  saveCampaignToStorage,
} from './engine/cupEngine';
import { createMatchState } from './engine/matchEngine';
import { soundFx } from './engine/soundFx';
import { SandboxArena } from './sandbox/SandboxArena';
import { AuctionState, Club, CupCampaign, MatchState } from './types/game';

function shouldUseLegacyMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('mode') === 'legacy' ||
    params.get('autostart') === '1' ||
    params.get('autostart') === 'match'
  );
}

export default function App() {
  const isLegacy = shouldUseLegacyMode();
  if (!isLegacy) {
    return <SandboxArena />;
  }
  return <LegacyApp />;
}

function LegacyApp() {
  const [savedCampaign, setSavedCampaign] = useState<CupCampaign | null>(() => loadCampaignFromStorage());
  const [campaign, setCampaign] = useState<CupCampaign | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const autostart = params.get('autostart');
      if (autostart === '1') {
        return createNewCampaign('Esporte Clube Prancheta');
      }
      if (autostart === 'match') {
        return createQuickMatchCampaign('Esporte Clube Prancheta');
      }
    }
    return null;
  });
  const [muted, setMuted] = useState(false);
  const [matchPaused, setMatchPaused] = useState(false);

  // Mirror game state to document.body.dataset.state for crisp verification & accessibility
  useEffect(() => {
    if (!campaign) {
      document.body.dataset.state = 'title';
    } else if (campaign.phase === 'CUP_FINISHED') {
      document.body.dataset.state = 'gameover';
    } else if (campaign.phase === 'MATCH' && matchPaused) {
      document.body.dataset.state = 'paused';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [campaign, matchPaused]);

  // Persist campaign changes cleanly to localStorage
  useEffect(() => {
    if (campaign) {
      saveCampaignToStorage(campaign);
      setSavedCampaign(campaign);
    }
  }, [campaign]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundFx.muted = next;
      return next;
    });
  }, []);

  const handleStartNewCup = useCallback((clubName?: string) => {
    clearCampaignStorage();
    const fresh = createNewCampaign(clubName);
    setMatchPaused(false);
    setCampaign(fresh);
  }, []);

  const handleContinueCup = useCallback(() => {
    if (savedCampaign) {
      setMatchPaused(false);
      setCampaign(savedCampaign);
    }
  }, [savedCampaign]);

  const handleStartQuickMatch = useCallback((clubName?: string) => {
    const quick = createQuickMatchCampaign(clubName);
    setMatchPaused(false);
    setCampaign(quick);
  }, []);

  const handleUpdateAuction = useCallback((clubs: Club[], auction: AuctionState) => {
    setCampaign((prev) => (prev ? { ...prev, clubs, auction } : prev));
  }, []);

  const handleAuctionFinished = useCallback((clubs: Club[], auction: AuctionState) => {
    setCampaign((prev) => (prev ? { ...prev, clubs, auction, phase: 'TACTICS' } : prev));
  }, []);

  const handleUpdateClubTactics = useCallback(
    (
      clubId: string,
      patch: Partial<Pick<Club, 'defensiveFormation' | 'offensiveFormation' | 'starterIds' | 'benchIds'>>
    ) => {
      setCampaign((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          clubs: prev.clubs.map((c) => (c.id === clubId ? { ...c, ...patch } : c)),
        };
      });
    },
    []
  );

  const handleStartMatch = useCallback(() => {
    soundFx.playWhistle();
    setMatchPaused(false);
    setCampaign((prev) => (prev ? { ...prev, phase: 'MATCH' } : prev));
  }, []);

  const handleFinishMatch = useCallback((finalState: MatchState) => {
    setMatchPaused(false);
    setCampaign((prev) => {
      if (!prev) return prev;
      const updated = completeCupRound(prev, finalState);
      if (prev.currentRound >= 3) {
        return { ...updated, phase: 'CUP_FINISHED' };
      }
      return updated;
    });
  }, []);

  const handleContinueToNextRound = useCallback(() => {
    setCampaign((prev) => {
      if (!prev) return prev;
      const nextRound = Math.min(3, prev.currentRound + 1) as 1 | 2 | 3;
      return {
        ...prev,
        currentRound: nextRound,
        phase: 'TACTICS',
      };
    });
  }, []);

  // Build active match initial state cleanly when entering MATCH phase
  const activeMatchBundle = useMemo(() => {
    if (!campaign || campaign.phase !== 'MATCH') return null;
    const fixture = campaign.fixtures.find((f) => f.round === campaign.currentRound && f.isHumanMatch);
    if (!fixture) return null;
    const home = campaign.clubs.find((c) => c.id === fixture.homeClubId)!;
    const away = campaign.clubs.find((c) => c.id === fixture.awayClubId)!;
    return {
      fixture,
      home,
      away,
      initialState: createMatchState(fixture.id, home, away),
    };
  }, [campaign?.phase, campaign?.currentRound]);

  if (!campaign) {
    return (
      <TitleScreen
        hasSavedCampaign={Boolean(savedCampaign)}
        onStartNewCup={handleStartNewCup}
        onContinueCup={handleContinueCup}
        onStartQuickMatch={handleStartQuickMatch}
      />
    );
  }

  if (campaign.phase === 'AUCTION') {
    return (
      <AuctionRoom
        clubs={campaign.clubs}
        humanClubId={campaign.humanClubId}
        auction={campaign.auction}
        muted={muted}
        onToggleMute={handleToggleMute}
        onUpdateAuction={handleUpdateAuction}
        onAuctionFinished={handleAuctionFinished}
      />
    );
  }

  if (campaign.phase === 'TACTICS') {
    return (
      <TacticsHub
        clubs={campaign.clubs}
        humanClubId={campaign.humanClubId}
        fixtures={campaign.fixtures}
        currentRound={campaign.currentRound}
        muted={muted}
        onToggleMute={handleToggleMute}
        onUpdateClubTactics={handleUpdateClubTactics}
        onStartMatch={handleStartMatch}
      />
    );
  }

  if (campaign.phase === 'MATCH' && activeMatchBundle) {
    return (
      <MatchArena
        key={`${activeMatchBundle.fixture.id}_${campaign.currentRound}`}
        initialState={activeMatchBundle.initialState}
        homeClub={activeMatchBundle.home}
        awayClub={activeMatchBundle.away}
        round={campaign.currentRound}
        muted={muted}
        onToggleMute={handleToggleMute}
        onPauseStateChange={setMatchPaused}
        onFinishMatch={handleFinishMatch}
      />
    );
  }

  if ((campaign.phase === 'POST_MATCH' || campaign.phase === 'CUP_FINISHED') && campaign.lastReport) {
    return (
      <PostMatchSummary
        clubs={campaign.clubs}
        humanClubId={campaign.humanClubId}
        fixtures={campaign.fixtures}
        report={campaign.lastReport}
        isCupFinished={campaign.phase === 'CUP_FINISHED'}
        onContinueToNextRound={handleContinueToNextRound}
        onStartNewCup={() => handleStartNewCup(campaign.clubs[0]?.name)}
      />
    );
  }

  return (
    <TitleScreen
      hasSavedCampaign={Boolean(savedCampaign)}
      onStartNewCup={handleStartNewCup}
      onContinueCup={handleContinueCup}
      onStartQuickMatch={handleStartQuickMatch}
    />
  );
}
