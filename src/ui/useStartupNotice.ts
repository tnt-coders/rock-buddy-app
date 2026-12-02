import { useEffect, useState } from 'react';

type NoticeState = 'waiting' | 'open' | 'done';

// Persist before opening so closing the app or switching accounts does not replay the notice.
export function useStartupNotice(enabled: boolean, seenKey: string) {
    const [state, setState] = useState<NoticeState>('waiting');

    useEffect(() => {
        if (!enabled || state !== 'waiting') return;
        let active = true;
        void Promise.resolve().then(async () => {
            if (!active) return;
            try {
                const seen = await window.api.storeGet(seenKey);
                if (!active) return;
                if (!seen) await window.api.storeSet(seenKey, true);
                if (active) setState(seen ? 'done' : 'open');
            } catch {
                if (active) {
                    window.api.logMessage('A startup notice could not be initialized.');
                    setState('done');
                }
            }
        });
        return () => { active = false; };
    }, [enabled, seenKey, state]);

    return { state, dismiss: () => setState('done') };
}
