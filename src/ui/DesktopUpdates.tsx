import { useEffect, useRef, useState } from 'react';
import { useDesktopState } from './useDesktopState';
import type { DesktopUpdateState } from './desktop-state';
import { Changelog } from './Changelog';

const latestDesktopRelease = 'https://github.com/tnt-coders/rock-buddy-app/releases/latest';

// Keep the action icons small and let the adjacent text name each control.
function UpdateIcon({ kind }: { kind: 'download' | 'restart' | 'later' }) {
    const paths = {
        download: 'M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5',
        restart: 'M20 7v5h-5M20 12a8 8 0 1 0-2 5',
        later: 'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
    };

    return (
        <svg className="update-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={paths[kind]} />
        </svg>
    );
}

// A browser dialog asks when to restart without blocking gameplay or uploads.
function UpdateDialog({ state, onLater, minimum }: {
    state: DesktopUpdateState;
    onLater: () => void;
    minimum: string | null;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const laterButton = useRef<HTMLButtonElement>(null);
    const busy = useRef(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const installing = pending || state.status === 'installing';

    useEffect(() => {
        const element = dialog.current!;
        element.showModal();
        laterButton.current?.focus();
        return () => element.close();
    }, []);

    // The main process checks gameplay and uploads again before closing the app.
    async function restart() {
        if (busy.current) return;
        busy.current = true;
        setPending(true);
        setError('');

        try {
            const result = await window.api.installDesktopUpdate();
            if (!result) setError('Could not restart RS Leaderboards. Please try again.');
        } catch {
            setError('Could not restart RS Leaderboards. Please try again.');
        } finally {
            busy.current = false;
            setPending(false);
        }
    }

    const message = error || (state.message === 'Update ready.' ? '' : state.message);

    return (
        <dialog
            ref={dialog}
            className="app-dialog update-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="update-title"
            aria-describedby="update-description"
            onCancel={(event) => event.preventDefault()}
            onKeyDown={(event) => {
                if (event.key === 'Escape') event.preventDefault();
            }}
        >
            <h2 id="update-title">{minimum ? 'Update required' : `RS Leaderboards ${state.version} is ready`}</h2>
            <p id="update-description">
                {minimum && `Score submissions require RS Leaderboards ${minimum} or later. `}
                Restart to install the update. RS Leaderboards may take a few seconds to reopen after installation.
            </p>
            {message && <p role="status">{message}</p>}
            <div className="update-actions">
                <button onClick={() => void restart()} disabled={installing}>
                    <UpdateIcon kind="restart" />Restart now
                </button>
                <button ref={laterButton} onClick={onLater} disabled={installing}>
                    <UpdateIcon kind="later" />Restart later
                </button>
            </div>
        </dialog>
    );
}

// Keep the installed version in the footer, separate from header update actions.
export function DesktopVersion() {
    const [version, setVersion] = useState('');
    const [showChangelog, setShowChangelog] = useState(false);

    useEffect(() => {
        let mounted = true;
        window.api.getVersion()
            .then((value) => { if (mounted) setVersion(value); })
            .catch(() => console.warn('Could not read the app version.'));
        return () => { mounted = false; };
    }, []);

    if (!version) return null;

    return (
        <>
            <button className="desktop-version text-button" onClick={() => setShowChangelog(true)}
                aria-label={`Changelog for RS Leaderboards ${version}`} aria-haspopup="dialog" title="Changelog">
                v{version}
            </button>
            {showChangelog && <Changelog version={version} onClose={() => setShowChangelog(false)} />}
        </>
    );
}

// Keep checks quiet; show downloads in the header and allow reopening deferred updates.
export function DesktopUpdates() {
    const state = useDesktopState(window.api.getUpdateState, window.api.onUpdateState);
    const minimum = useRequiredScoreVersion();
    const [deferredVersion, setDeferredVersion] = useState(() => sessionStorage.getItem('deferred-update'));
    const ready = state?.status === 'ready';
    const showDialog = state?.status === 'installing' || (ready && state.version !== deferredVersion);
    const downloading = state?.status === 'downloading';
    const progress = state?.percent;
    const percent = typeof progress === 'number' && Number.isFinite(progress)
        ? Math.min(100, Math.max(0, Math.round(progress)))
        : null;

    // Remember deferral for this version during the current renderer session.
    function later() {
        if (!state?.version) return;
        sessionStorage.setItem('deferred-update', state.version);
        setDeferredVersion(state.version);
    }

    // Bring back a deferred restart prompt from the header.
    function reopen() {
        sessionStorage.removeItem('deferred-update');
        setDeferredVersion(null);
    }

    return (
        <>
            {downloading && (
                <span className="header-update update-download" role="status">
                    <UpdateIcon kind="download" />
                    Downloading{percent !== null ? ` ${percent}%` : '…'}
                </span>
            )}
            {minimum && (
                <button className="header-update update-ready" onClick={() => {
                    if (ready) reopen();
                    else void window.api.openExternalLink(latestDesktopRelease);
                }} title={`Score submissions require RS Leaderboards ${minimum} or later`}>
                    <UpdateIcon kind="download" />Update required
                </button>
            )}
            {!minimum && ready && !showDialog && (
                <button className="header-update update-ready" onClick={reopen}
                    title={`RS Leaderboards ${state.version} is ready to install`} aria-haspopup="dialog">
                    <UpdateIcon kind="restart" />Update ready
                </button>
            )}
            {showDialog && state && <UpdateDialog key={state.version} state={state} onLater={later} minimum={minimum} />}
        </>
    );
}


// Recheck the cutoff when the window regains focus and while it stays open.
function useRequiredScoreVersion() {
    const [minimum, setMinimum] = useState<string | null>(null);

    useEffect(() => {
        if (!window.api.getRequiredScoreVersion) return;
        let active = true;
        let pending = false;
        let generation = 0;

        const unsubscribe = window.api.onScoreVersionRequired?.((version) => {
            generation++;
            setMinimum(version);
        });

        async function refresh() {
            if (pending) return;
            pending = true;
            const requested = generation;
            try {
                const version = await window.api.getRequiredScoreVersion();
                if (active && requested === generation && version !== undefined) setMinimum(version);
            } catch {
                // Keep the last known cutoff when the website is unreachable.
            } finally {
                pending = false;
            }
        }

        void refresh();
        const timer = window.setInterval(refresh, 5 * 60 * 1000);
        window.addEventListener('focus', refresh);
        return () => {
            active = false;
            window.clearInterval(timer);
            window.removeEventListener('focus', refresh);
            unsubscribe?.();
        };
    }, []);

    return minimum;
}
