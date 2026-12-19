const setting = (userId: number) => `user_data.${userId}.game_overlay`;
const eventName = 'game-overlay-enabled-changed';

export async function readOverlayEnabled(userId: number) {
    return (await window.api.storeGet(setting(userId))) === true;
}

export async function writeOverlayEnabled(userId: number, enabled: boolean) {
    await window.api.storeSet(setting(userId), enabled);
    window.dispatchEvent(new window.CustomEvent(eventName, { detail: { userId, enabled } }));
}

export function onOverlayEnabled(userId: number, change: (enabled: boolean) => void) {
    const listener = (event: Event) => {
        const detail = (event as CustomEvent<{ userId: number; enabled: boolean }>).detail;
        if (detail?.userId === userId) change(detail.enabled);
    };
    window.addEventListener(eventName, listener);
    return () => window.removeEventListener(eventName, listener);
}
