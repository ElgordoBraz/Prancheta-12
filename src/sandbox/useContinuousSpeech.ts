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
  utteranceDebounceMs?: number;
  shouldFlushImmediately?: (bufferedText: string) => boolean;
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
 * Quando `utteranceDebounceMs > 0`, agrupa frases longas quebradas pelo navegador antes de enviar.
 */
export function useContinuousSpeech({
  onFinalTranscript,
  onInterimTranscript,
  suspended = false,
  utteranceDebounceMs = 0,
  shouldFlushImmediately,
}: UseContinuousSpeechOptions): UseContinuousSpeechResult {
  const supported = useMemo(() => getSpeechRecognitionCtor() !== null, []);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const wantListeningRef = useRef(false);
  const suspendedRef = useRef(suspended);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const flushTimerRef = useRef<number | null>(null);
  const finalBufferRef = useRef<string>('');
  const onFinalRef = useRef(onFinalTranscript);
  const onInterimRef = useRef(onInterimTranscript);
  const debounceMsRef = useRef(utteranceDebounceMs);
  const shouldFlushRef = useRef(shouldFlushImmediately);

  suspendedRef.current = suspended;
  onFinalRef.current = onFinalTranscript;
  onInterimRef.current = onInterimTranscript;
  debounceMsRef.current = utteranceDebounceMs;
  shouldFlushRef.current = shouldFlushImmediately;

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const clearFlushTimer = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  const flushBufferedUtterance = useCallback(() => {
    clearFlushTimer();
    const combined = finalBufferRef.current.trim();
    finalBufferRef.current = '';
    if (!combined) return;
    setInterimText('');
    onInterimRef.current?.('');
    onFinalRef.current(combined);
  }, [clearFlushTimer]);

  const scheduleFlush = useCallback(() => {
    clearFlushTimer();
    const delay = Math.max(0, debounceMsRef.current);
    if (delay === 0) {
      flushBufferedUtterance();
      return;
    }
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      flushBufferedUtterance();
    }, delay);
  }, [clearFlushTimer, flushBufferedUtterance]);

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
        let gotFinal = false;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = (res[0]?.transcript ?? '').trim();
          if (!text) continue;
          if (res.isFinal) {
            gotFinal = true;
            if (debounceMsRef.current > 0) {
              finalBufferRef.current = `${finalBufferRef.current} ${text}`.trim();
            } else {
              setInterimText('');
              onInterimRef.current?.('');
              onFinalRef.current(text);
            }
          } else {
            interimChunk += `${text} `;
          }
        }
        const cleanedInterim = interimChunk.trim();
        if (debounceMsRef.current > 0) {
          const combinedPreview = `${finalBufferRef.current} ${cleanedInterim}`.trim();
          if (combinedPreview) {
            setInterimText(combinedPreview);
            onInterimRef.current?.(combinedPreview);
          }
          if (gotFinal && shouldFlushRef.current?.(finalBufferRef.current)) {
            flushBufferedUtterance();
          } else if (finalBufferRef.current || cleanedInterim) {
            // Reagenda timer enquanto o técnico ainda está falando (não corta frases longas!)
            if (finalBufferRef.current) {
              scheduleFlush();
            } else {
              clearFlushTimer();
            }
          }
        } else if (cleanedInterim) {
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
  }, [clearFlushTimer, clearRestartTimer, flushBufferedUtterance, scheduleFlush, stopInstanceOnly]);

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
    flushBufferedUtterance();
    setInterimText('');
    stopInstanceOnly();
  }, [flushBufferedUtterance, stopInstanceOnly]);

  const toggle = useCallback(() => {
    if (wantListeningRef.current) stop();
    else start();
  }, [start, stop]);

  // Pausa/retoma instância subjacente quando um modal assume o microfone
  useEffect(() => {
    if (suspended) {
      stopInstanceOnly();
      flushBufferedUtterance();
      setInterimText('');
    } else if (wantListeningRef.current) {
      spawnInstance();
    }
  }, [suspended, stopInstanceOnly, flushBufferedUtterance, spawnInstance]);

  // Limpeza ao desmontar componente
  useEffect(() => {
    return () => {
      wantListeningRef.current = false;
      clearFlushTimer();
      stopInstanceOnly();
    };
  }, [clearFlushTimer, stopInstanceOnly]);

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
