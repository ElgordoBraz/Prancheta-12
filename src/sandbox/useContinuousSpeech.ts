import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface UseContinuousSpeechOptions {
  onFinalTranscript: (text: string) => void;
  onInterimTranscript?: (text: string) => void;
  suspended?: boolean;
}

export interface UseContinuousSpeechResult {
  supported: boolean;
  listening: boolean;
  interimText: string;
  error: string | null;
  start: () => void;
  stop: () => void;
  toggle: () => void;
}

const FATAL_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture']);

/**
 * Hook de reconhecimento de voz contínuo (Web Speech API, pt-BR).
 * Permanece aberto e auto-reinicia após pausas de silêncio —
 * só fecha quando o usuário clicar para desligar (ou negar permissão).
 */
export function useContinuousSpeech({
  onFinalTranscript,
  onInterimTranscript,
  suspended = false,
}: UseContinuousSpeechOptions): UseContinuousSpeechResult {
  const supported = useMemo(() => getSpeechRecognitionCtor() !== null, []);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const wantListeningRef = useRef(false);
  const suspendedRef = useRef(suspended);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const onFinalRef = useRef(onFinalTranscript);
  const onInterimRef = useRef(onInterimTranscript);

  suspendedRef.current = suspended;
  onFinalRef.current = onFinalTranscript;
  onInterimRef.current = onInterimTranscript;

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopInstanceOnly = useCallback(() => {
    clearRestartTimer();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
    }
  }, [clearRestartTimer]);

  const spawnInstance = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Seu navegador não suporta voz nativa (use Chrome/Edge ou digite).');
      wantListeningRef.current = false;
      setListening(false);
      return;
    }
    if (!wantListeningRef.current || suspendedRef.current) return;
    if (recognitionRef.current) return;

    try {
      const rec = new Ctor();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (event) => {
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = (res[0]?.transcript ?? '').trim();
          if (!text) continue;
          if (res.isFinal) {
            setInterimText('');
            onInterimRef.current?.('');
            onFinalRef.current(text);
          } else {
            interimChunk += `${text} `;
          }
        }
        const cleanedInterim = interimChunk.trim();
        if (cleanedInterim) {
          setInterimText(cleanedInterim);
          onInterimRef.current?.(cleanedInterim);
        }
      };

      rec.onerror = (event) => {
        const code = event?.error ?? '';
        if (FATAL_ERRORS.has(code)) {
          setError('Permissão de microfone negada ou indisponível.');
          wantListeningRef.current = false;
          setListening(false);
          stopInstanceOnly();
        }
        // 'no-speech' / 'aborted' / 'network': mantém aberto para o onend reconectar
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (wantListeningRef.current && !suspendedRef.current) {
          clearRestartTimer();
          restartTimerRef.current = window.setTimeout(() => {
            restartTimerRef.current = null;
            spawnInstance();
          }, 180);
        } else if (!wantListeningRef.current) {
          setListening(false);
          setInterimText('');
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      recognitionRef.current = null;
      if (wantListeningRef.current && !suspendedRef.current) {
        clearRestartTimer();
        restartTimerRef.current = window.setTimeout(() => {
          restartTimerRef.current = null;
          spawnInstance();
        }, 350);
      }
    }
  }, [clearRestartTimer, stopInstanceOnly]);

  const start = useCallback(() => {
    setError(null);
    if (!supported) {
      setError('Seu navegador não suporta voz nativa (use Chrome/Edge ou digite).');
      return;
    }
    wantListeningRef.current = true;
    setListening(true);
    if (!suspendedRef.current) {
      spawnInstance();
    }
  }, [supported, spawnInstance]);

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    setListening(false);
    setInterimText('');
    stopInstanceOnly();
  }, [stopInstanceOnly]);

  const toggle = useCallback(() => {
    if (wantListeningRef.current) stop();
    else start();
  }, [start, stop]);

  // Pausa/retoma instância subjacente quando um modal assume o microfone
  useEffect(() => {
    if (suspended) {
      stopInstanceOnly();
      setInterimText('');
    } else if (wantListeningRef.current) {
      spawnInstance();
    }
  }, [suspended, stopInstanceOnly, spawnInstance]);

  // Limpeza ao desmontar componente
  useEffect(() => {
    return () => {
      wantListeningRef.current = false;
      stopInstanceOnly();
    };
  }, [stopInstanceOnly]);

  return {
    supported,
    listening,
    interimText,
    error,
    start,
    stop,
    toggle,
  };
}
