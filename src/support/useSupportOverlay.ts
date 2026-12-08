import { useSearchParams } from 'react-router-dom';

// Keep the current route and its other parameters while exposing support to checkout IPC.
export function useSupportOverlay() {
    const [params, setParams] = useSearchParams();

    function setOpen(open: boolean) {
        const next = new URLSearchParams(params);
        if (open) {
            next.set('support', '1');
        } else {
            next.delete('support');
        }
        setParams(next, { replace: true });
    }

    return {
        supportOpen: params.get('support') === '1',
        openSupport: () => setOpen(true),
        closeSupport: () => setOpen(false),
    };
}
