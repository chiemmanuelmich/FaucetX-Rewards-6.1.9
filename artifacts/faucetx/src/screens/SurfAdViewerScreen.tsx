import { useEffect, useState } from 'react';
import { ArrowLeft, LoaderCircle, ShieldAlert } from 'lucide-react';
import { apiUrl } from '../lib/apiBase';
import { tg } from '../lib/telegram';

type ViewerState =
  | { kind: 'loading' }
  | { kind: 'ready'; destinationUrl: string; durationSeconds: number }
  | { kind: 'unsupported'; message: string }
  | { kind: 'error'; message: string };

function visitToken(): string {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const token = hash.get('token') ?? '';
  return /^[0-9a-f]{64}$/.test(token) ? token : '';
}

export function SurfAdViewerScreen() {
  const [state, setState] = useState<ViewerState>({ kind: 'loading' });
  const [frameLoaded, setFrameLoaded] = useState(false);

  useEffect(() => {
    const token = visitToken();
    if (!token) {
      setState({ kind: 'error', message: 'This Surf Ad visit link is missing or invalid.' });
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    void fetch(apiUrl('/api/surf-ad/viewer'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    }).then(async (response) => {
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok || !payload || typeof payload !== 'object' ||
          !('destinationUrl' in payload) ||
          typeof payload.destinationUrl !== 'string' ||
          !['http:', 'https:'].includes(new URL(payload.destinationUrl).protocol) ||
          !('viewingDurationSeconds' in payload) ||
          typeof payload.viewingDurationSeconds !== 'number') {
        throw new Error('This Surf Ad visit has expired or is no longer available.');
      }
      setState({
        kind: 'ready',
        destinationUrl: payload.destinationUrl,
        durationSeconds: payload.viewingDurationSeconds,
      });
    }).catch((error: unknown) => {
      const message = error instanceof DOMException && error.name === 'AbortError'
        ? 'The authorized website could not be loaded in time. Return to Telegram and skip or retry later.'
        : error instanceof Error
        ? error.message
        : 'The authorized Surf Ad website could not be opened.';
      setState({ kind: 'error', message });
    }).finally(() => window.clearTimeout(timeout));

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (state.kind !== 'ready' || frameLoaded) return;
    const timeout = window.setTimeout(() => {
      setState({
        kind: 'unsupported',
        message: 'The site did not finish loading. It may prohibit iframe embedding or require an unsupported browser feature. FaucetX will not switch this campaign to New Tab.',
      });
    }, 15_000);
    return () => window.clearTimeout(timeout);
  }, [state, frameLoaded]);

  function returnToBot() {
    if (tg) {
      tg.close();
      return;
    }
    if (window.history.length > 1) window.history.back();
  }

  return (
    <main className="flex min-h-[100dvh] flex-col bg-ink text-white">
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <button
          type="button"
          onClick={returnToBot}
          aria-label="Return to Telegram"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">FaucetX Website Viewer</p>
          <p className="text-xs text-white/55">Return to Telegram when you finish viewing.</p>
        </div>
      </header>

      <section className="relative flex min-h-0 flex-1 flex-col">
        {state.kind === 'loading' && (
          <div role="status" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-ink px-6 text-center">
            <LoaderCircle className="h-8 w-8 animate-spin text-violet-300" />
            <p className="text-sm text-white/75">Authorizing your Surf Ad visit…</p>
          </div>
        )}

        {state.kind === 'ready' && (
          <>
            <div className="border-b border-white/10 px-4 py-2 text-center text-xs text-white/65">
              <span>
                {state.durationSeconds > 0
                  ? `Minimum server-verified viewing time: ${state.durationSeconds} seconds`
                  : 'No minimum viewing time'}
              </span>
            </div>
            <iframe
              title="Advertiser website"
              src={state.destinationUrl}
              onLoad={() => setFrameLoaded(true)}
              onError={() => setState({
                kind: 'unsupported',
                message: 'The website could not be displayed in this viewer. It may prohibit embedding. FaucetX will not switch this campaign to New Tab.',
              })}
              referrerPolicy="no-referrer"
              sandbox="allow-forms allow-scripts allow-popups allow-popups-to-escape-sandbox"
              className="min-h-0 flex-1 border-0 bg-white"
            />
            <p className="border-t border-white/10 px-4 py-2 text-center text-xs text-white/55">
              Some sites block iframe embedding. Opening the iframe is not proof of continuous human viewing.
            </p>
          </>
        )}

        {(state.kind === 'unsupported' || state.kind === 'error') && (
          <div role="alert" className="m-auto max-w-lg space-y-4 px-6 py-10 text-center">
            <ShieldAlert className="mx-auto h-10 w-10 text-amber-300" />
            <h1 className="text-lg font-bold">
              {state.kind === 'unsupported' ? 'Website embedding unavailable' : 'Surf Ad visit unavailable'}
            </h1>
            <p className="text-sm leading-6 text-white/65">{state.message}</p>
            <button
              type="button"
              onClick={returnToBot}
              className="rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold"
            >
              Return to Telegram
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
