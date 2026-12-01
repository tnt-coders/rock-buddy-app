import { useEffect, useState } from 'react';
import { readOverlayEnabled, writeOverlayEnabled } from '../overlay/enabled';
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
            <h3>In-Game Overlay</h3>
            <div className="whats-new-preview" role="img" aria-label="Example verified performance with 390 of 390 notes hit">
                <span className="game-overlay-frame verified medium" data-background="opaque">
                    390/390 (100.00%) · Streak 390/390 · 01:40/03:00
                </span>
            </div>
            <p>See your live stats while playing and your leaderboard place while browsing songs in windowed or borderless mode.</p>
            <ul>
                <li>Right-click the overlay in Rocksmith to change its font, size, or background.</li>
                <li>Drag it where you want. Rock Buddy saves one position for browsing and another for playing, including pauses.</li>
            </ul>
            <label className="checkbox-row">
                <input type="checkbox" checked={enabled === true} disabled={enabled === null || saving}
                    onChange={event => void change(event.currentTarget.checked)} />
                Enable in-game overlay
            </label>
            {error && <p role="alert">{error}</p>}
        </>
    );
}

export function WhatsNew({ userId }: { userId: number }) {
    const { state, dismiss } = useStartupNotice(true, whatsNewSeenKey);
    const [page, setPage] = useState(1);

    if (state !== 'open') return null;
    return (
        <Modal title="What's new" onClose={dismiss} className="whats-new-dialog" dismissOnBackdrop>
            {page === 1 ? (
                <>
                    <h3>RS Extended Range support</h3>
                    <div className="whats-new-preview whats-new-tuning" role="img" aria-label="Seven-string guitar in B standard">
                        <strong>B Standard</strong>
                        <span>B · E · A · D · G · B · E</span>
                    </div>
                    <p>Rock Buddy now reads charts made for RS Extended Range, including seven- and eight-string guitar and five- and six-string bass.</p>
                    <p>The mod requires the September 2022 build of Rocksmith 2014 Remastered on Steam. Learn &amp; Play is unsupported.</p>
                    <a href={extendedRangeUrl} onClick={event => {
                        event.preventDefault();
                        window.api.openExternalLink(extendedRangeUrl);
                    }}>Visit the RS Extended Range website</a>
                </>
            ) : <OverlayPage userId={userId} />}
            <div className="whats-new-actions">
                <span aria-live="polite">{page} / 2</span>
                {page === 1 ? (
                    <button type="button" className="btn-primary" onClick={() => setPage(2)}>Next</button>
                ) : (
                    <button type="button" className="btn-primary" onClick={dismiss}>Looks good!</button>
                )}
            </div>
        </Modal>
    );
}
