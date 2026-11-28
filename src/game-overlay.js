// Small click-through window that shows one line of gameplay status over Rocksmith.
// It only draws over Rocksmith in windowed or borderless mode; exclusive fullscreen hides it.

const CORNERS = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];
const SIZES = ['small', 'medium', 'large'];
const TONES = ['verified', 'maybe-verified', 'unverified', 'ineligible', 'info'];
const MAX_TEXT_LENGTH = 200;

// How often a visible overlay re-claims the top of the window stack.
const KEEP_ON_TOP_MS = 2000;
const TRACK_WINDOW_MS = 200;

// Wide enough for the longest live line at the large size; the transparent area is click-through.
const OVERLAY_SIZE = { width: 760, height: 44 };

// Accept only the fields the overlay renders so the renderer cannot resize or move it arbitrarily.
function sanitizeOverlayState(state) {
    if (!state || typeof state !== 'object' || typeof state.text !== 'string') return null;
    if (!TONES.includes(state.tone)) return null;

    return {
        text: state.text.slice(0, MAX_TEXT_LENGTH),
        tone: state.tone,
        corner: CORNERS.includes(state.corner) ? state.corner : 'top-right',
        size: SIZES.includes(state.size) ? state.size : 'medium',
    };
}

// Keep the overlay within Rocksmith's client area, including when the window is narrow.
function overlayBounds(corner, gameBounds) {
    const width = Math.min(OVERLAY_SIZE.width, gameBounds.width);
    const height = Math.min(OVERLAY_SIZE.height, gameBounds.height);
    return {
        x: corner.endsWith('left') ? gameBounds.x : gameBounds.x + gameBounds.width - width,
        y: corner.startsWith('top') ? gameBounds.y : gameBounds.y + gameBounds.height - height,
        width,
        height,
    };
}

// Create the window lazily and keep the latest line so a slow page load still shows it.
function createGameOverlay({ BrowserWindow, getGameBounds, preload, webPreferences, indexFile }) {
    let overlay = null;
    let latest = null;
    let placedBounds = null;
    let keepOnTopTimer = null;
    let trackingTimer = null;

    // Raise the overlay without activating it. A restarted Rocksmith opens a new game window
    // above the hidden overlay, and showing a window again does not move it back to the front.
    function raise() {
        if (!overlay || overlay.isDestroyed() || !overlay.isVisible()) return;
        overlay.setAlwaysOnTop(true, 'screen-saver');
        overlay.moveTop();
    }

    function stopTimers() {
        clearInterval(keepOnTopTimer);
        clearInterval(trackingTimer);
        keepOnTopTimer = null;
        trackingTimer = null;
    }

    function open(bounds) {
        overlay = new BrowserWindow({
            ...bounds,
            show: false,
            frame: false,
            transparent: true,
            backgroundColor: '#00000000',
            hasShadow: false,
            resizable: false,
            movable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            // Never take focus from Rocksmith: a focus change can pause the game.
            focusable: false,
            alwaysOnTop: true,
            webPreferences: { preload, backgroundThrottling: false, ...webPreferences },
        });

        // Stay above borderless games and let every click pass through to the game.
        overlay.setAlwaysOnTop(true, 'screen-saver');
        overlay.setIgnoreMouseEvents(true);
        overlay.setMenuBarVisibility(false);

        overlay.on('closed', () => {
            stopTimers();
            overlay = null;
            placedBounds = null;
        });
        placedBounds = bounds;
        overlay.loadFile(indexFile, { hash: '/overlay' });
    }

    function syncPlacement(sendState = false) {
        const gameBounds = getGameBounds();
        if (!gameBounds) {
            if (overlay?.isVisible()) overlay.hide();
            return;
        }

        const bounds = overlayBounds(latest.corner, gameBounds);
        if (!overlay || overlay.isDestroyed()) open(bounds);

        if (Object.keys(bounds).some(key => bounds[key] !== placedBounds[key])) {
            overlay.setBounds(bounds);
            placedBounds = bounds;
        }

        const showing = !overlay.isVisible();
        if (sendState || showing) overlay.webContents.send('game-overlay-state', latest);
        if (showing) {
            overlay.showInactive();
            raise();
        }
    }

    // Keep tracking while a game line exists, even when its text stays the same.
    function update(state) {
        latest = sanitizeOverlayState(state);

        if (!latest) {
            stopTimers();
            if (overlay && !overlay.isDestroyed()) {
                overlay.webContents.send('game-overlay-state', null);
                overlay.hide();
            }
            return;
        }

        syncPlacement(true);
        if (!trackingTimer) {
            trackingTimer = setInterval(syncPlacement, TRACK_WINDOW_MS);
            trackingTimer.unref?.();
            keepOnTopTimer = setInterval(raise, KEEP_ON_TOP_MS);
            keepOnTopTimer.unref?.();
        }
    }

    // Close the overlay with the main window so it cannot keep the app running.
    function destroy() {
        stopTimers();
        latest = null;
        if (overlay && !overlay.isDestroyed()) overlay.destroy();
        overlay = null;
    }

    // Answer the overlay page's request for the current line once its listener is registered,
    // so a line sent before the page finished loading is not lost.
    function current(sender) {
        return overlay && !overlay.isDestroyed() && sender === overlay.webContents ? latest : null;
    }

    return { update, destroy, current };
}

module.exports = { createGameOverlay, sanitizeOverlayState, overlayBounds, OVERLAY_SIZE };
