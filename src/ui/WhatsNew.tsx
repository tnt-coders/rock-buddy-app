import { useEffect, useRef, useState } from 'react';
import { readOverlayEnabled, writeOverlayEnabled } from '../overlay/enabled';
import { useSupportOverlay } from '../support/useSupportOverlay';
import { Modal } from './Modal';
import { useStartupNotice } from './useStartupNotice';

// One batch for the beta and stable 1.12.0 builds that contain these features.
export const whatsNewSeenKey = 'whats_new_1_12_0_extended_range_overlay';
const extendedRangeUrl = 'https://someename.github.io/rs-extended-range/';

function OverlayPage({ userId }: { userId: number }) {
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        void readOverlayEnabled(userId).then(value => {
            if (active) setEnabled(value);
        }).catch(() => {
            if (active) setError('Could not load the overlay setting.');
        });
        return () => { active = false; };
    }, [userId]);

    async function change(next: boolean) {
        setSaving(true);
        setError('');
        try {
            await writeOverlayEnabled(userId, next);
            setEnabled(next);
        } catch {
            setError('Could not save the overlay setting. Try again.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <>
            <div className="whats-new-preview" role="img" aria-label="Example mid-song overlay. 217 of 224 notes hit, 96.88% accuracy. Current streak 28, best streak 81. 1 minute 40 seconds into a 3 minute song.">
                <span className="game-overlay-frame verified medium" data-background="opaque">
                    217/224 (96.88%) · Streak 28/81 · 01:40/03:00
                </span>
            </div>
            <p className="whats-new-lead">See live stats while playing and your leaderboard rank while browsing songs.</p>
            <label className="checkbox-row">
                <input type="checkbox" checked={enabled === true} disabled={enabled === null || saving}
                    onChange={event => void change(event.currentTarget.checked)} />
                Enable in-game overlay
            </label>
            {error && <p role="alert">{error}</p>}
            <ul className="whats-new-details">
                <li><strong>Right-click</strong> to change the font, size, or background.</li>
                <li><strong>Drag to move</strong> the overlay. RS Leaderboards saves one position for browsing songs and another for playing or paused.</li>
            </ul>
        </>
    );
}

export function WhatsNew({ userId }: { userId: number }) {
    const { supportOpen, openSupport } = useSupportOverlay();
    const { state, dismiss } = useStartupNotice(!supportOpen, whatsNewSeenKey);
    const [page, setPage] = useState(1);
    const heading = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        heading.current?.focus();
    }, [page]);

    if (state !== 'open') return null;

    return (
        <Modal title="What's new" onClose={dismiss} className="whats-new-dialog" dismissOnBackdrop>
            <div className="whats-new-content">
                <h3 ref={heading} tabIndex={-1}>{page === 1 ? 'RS Extended Range support' : 'In-game overlay'}</h3>
                <div hidden={page !== 1}>
                    <div className="whats-new-preview whats-new-tuning" role="img" aria-label="Seven-string guitar in B standard">
                        <strong>B Standard</strong>
                        <span>B · E · A · D · G · B · E</span>
                    </div>
                    <p className="whats-new-lead">RS Leaderboards now reads RS Extended Range charts for <strong>seven- and eight-string guitar</strong> and <strong>five- and six-string bass</strong>.</p>
                    <p className="whats-new-note"><strong>Requires</strong> the September 2022 Steam build of Rocksmith 2014 Remastered. The mod is unavailable for Learn &amp; Play.</p>
                    <a href={extendedRangeUrl} onClick={event => {
                        event.preventDefault();
                        window.api.openExternalLink(extendedRangeUrl);
                    }}>Visit the RS Extended Range website</a>
                </div>
                <div hidden={page !== 2}>
                    <OverlayPage userId={userId} />
                </div>
            </div>
            <div className="whats-new-actions">
                <button type="button" aria-haspopup="dialog" onClick={openSupport}>Donate</button>
                <span className="whats-new-progress" aria-live="polite">{page} / 2</span>
                <div className="whats-new-navigation">
                    {page > 1 && <button type="button" onClick={() => setPage(1)}>Previous</button>}
                    {page === 1 ? (
                        <button type="button" className="btn-primary" onClick={() => setPage(2)}>Next</button>
                    ) : (
                        <button type="button" className="btn-primary" onClick={dismiss}>Looks good!</button>
                    )}
                </div>
            </div>
        </Modal>
    );
}
