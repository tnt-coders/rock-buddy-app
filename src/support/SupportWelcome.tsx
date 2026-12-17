import { useEffect } from 'react';
import { Modal } from '../ui/Modal';
import { useStartupNotice } from '../ui/useStartupNotice';
import { useSupportOverlay } from './useSupportOverlay';

// Installation-wide and deliberately unversioned: upgrades and account changes
// must never reset this invitation.
const seenKey = 'support_welcome_shown';

export function SupportWelcome({ enabled, onFinished }: { enabled: boolean; onFinished?: () => void }) {
    const { supportOpen, openSupport } = useSupportOverlay();
    const { state, dismiss } = useStartupNotice(enabled, seenKey);
    useEffect(() => {
        if (state === 'done') onFinished?.();
    }, [state, onFinished]);

    // Wait for the support route before letting the next startup notice appear.
    useEffect(() => {
        if (state === 'open' && supportOpen) dismiss();
    }, [state, supportOpen, dismiss]);

    if (state !== 'open') return null;
    return <Modal title="Thank you for being part of the RS Leaderboards community!"
        className="support-welcome" onClose={dismiss} dismissOnBackdrop>
        <img className="support-welcome-logo" src="../images/icon-256x256.png" alt="RS Leaderboards" width={88} height={88} />
        <p>Musicians like you make RS Leaderboards possible. Thank you for playing, sharing your scores, and helping us improve the app!</p>
        <p>If you’d like to help cover hosting and development costs, you can make a one-time or monthly donation through PayPal.</p>
        <div className="support-welcome-actions">
            <button type="button" className="btn-primary" aria-haspopup="dialog" onClick={openSupport}>Support RS Leaderboards!</button>
            <button className="text-button" onClick={dismiss}>Maybe later</button>
        </div>
        <p className="support-welcome-signoff">You ROCK! <img src="../images/peepoLove.png" alt="peepoLove" width={36} height={36} /></p>
    </Modal>;
}
