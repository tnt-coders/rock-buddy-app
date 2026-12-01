import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '../ui/Modal';
import { useStartupNotice } from '../ui/useStartupNotice';

// Installation-wide and deliberately unversioned: upgrades and account changes
// must never reset this invitation.
const seenKey = 'support_welcome_shown';

export function SupportWelcome({ enabled, onFinished }: { enabled: boolean; onFinished?: () => void }) {
    const navigate = useNavigate();
    const { state, dismiss } = useStartupNotice(enabled, seenKey);
    useEffect(() => {
        if (state === 'done') onFinished?.();
    }, [state, onFinished]);

    if (state !== 'open') return null;
    return <Modal title="Thank you for being part of the Rock Buddy community!"
        className="support-welcome" onClose={dismiss} dismissOnBackdrop>
        <img className="support-welcome-logo" src="../images/icon-256x256.png" alt="Rock Buddy" width={88} height={88} />
        <p>Rock Buddy is a passion project made possible by an amazing community of musicians like you! Keeping Rock Buddy running, improving, and growing takes time and resources, but your encouragement and support make it all worthwhile.</p>
        <p>If you enjoy using Rock Buddy, please consider making a small donation to help support its continued development. Every contribution, big or small, helps keep Rock Buddy alive and getting better!</p>
        <div className="support-welcome-actions">
            <button className="btn-primary" onClick={() => {
                dismiss();
                navigate('/team?support=1');
            }}>Support Rock Buddy!</button>
            <button className="text-button" onClick={dismiss}>Maybe later</button>
        </div>
        <p className="support-welcome-signoff">You ROCK! <img src="../images/peepoLove.png" alt="peepoLove" width={36} height={36} /></p>
    </Modal>;
}
