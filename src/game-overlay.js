// Small window that shows one line of gameplay status over Rocksmith.
// It only draws over Rocksmith in windowed or borderless mode; exclusive fullscreen hides it.

const CORNERS = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];
const SIZES = ['small', 'medium', 'large'];
const TONES = ['verified', 'maybe-verified', 'unverified', 'ineligible', 'info'];
const MAX_TEXT_LENGTH = 200;

// How often a visible overlay re-claims the top of the window stack.
const KEEP_ON_TOP_MS = 2000;
const TRACK_WINDOW_MS = 200;

// Start with enough room to measure the readout, then fit the interactive window to it.
const OVERLAY_SIZE = { width: 760, height: 44 };
const OVERLAY_INSET = 8;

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

// Clamp the whole readout, including the hover icon, within the game's client area.
function overlayBounds(corner, gameBounds, size, position) {
    const insetX = Math.min(OVERLAY_INSET, Math.floor((gameBounds.width - 1) / 2));
    const insetY = Math.min(OVERLAY_INSET, Math.floor((gameBounds.height - 1) / 2));
    const width = Math.min(size.width, gameBounds.width - 2 * insetX);
    const height = Math.min(size.height, gameBounds.height - 2 * insetY);
    const right = gameBounds.width - width - insetX;
    const bottom = gameBounds.height - height - insetY;
    const x = position?.x ?? (corner.endsWith('left') ? insetX : right);
    const y = position?.y ?? (corner.startsWith('top') ? insetY : bottom);
    return {
        x: gameBounds.x + Math.max(insetX, Math.min(right, x)),
        y: gameBounds.y + Math.max(insetY, Math.min(bottom, y)),
        width,
        height,
    };
}

// Create the window lazily and keep the latest line so a slow page load still shows it.
function createGameOverlay({ BrowserWindow, getGameBounds, getCursorPoint, preload, webPreferences, indexFile }) {
    let overlay = null;
    let latest = null;
    let sentState = null;
    let placedBounds = null;
    let contentSize = null;
    let configuredCorner = null;
    let position = null;
    let dragStart = null;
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

        overlay.setAlwaysOnTop(true, 'screen-saver');
        overlay.setMenuBarVisibility(false);

        overlay.on('closed', () => {
            stopTimers();
            overlay = null;
            placedBounds = null;
            sentState = null;
            contentSize = null;
            dragStart = null;
        });
        placedBounds = bounds;
        overlay.loadFile(indexFile, { hash: '/overlay' });
    }

    function hide() {
        dragStart = null;
        if (!overlay || overlay.isDestroyed()) return;
        if (sentState) {
            overlay.webContents.send('game-overlay-state', null);
            sentState = null;
        }
        if (overlay.isVisible()) overlay.hide();
    }

    function syncPlacement(gameBounds = getGameBounds()) {
        if (!gameBounds) {
            hide();
            return;
        }

        const bounds = overlayBounds(latest.corner, gameBounds, contentSize ?? OVERLAY_SIZE, position);
        if (!overlay || overlay.isDestroyed()) open(bounds);

        if (Object.keys(bounds).some(key => bounds[key] !== placedBounds[key])) {
            overlay.setBounds(bounds);
            placedBounds = bounds;
        }

        if (latest !== sentState) {
            overlay.webContents.send('game-overlay-state', latest);
            sentState = latest;
        }
        if (contentSize && !overlay.isVisible()) {
            overlay.showInactive();
            raise();
        }
        return bounds;
    }

    // Keep tracking while a game line exists, even when its text stays the same.
    function update(state) {
        latest = sanitizeOverlayState(state);

        if (!latest) {
            stopTimers();
            hide();
            return;
        }

        if (configuredCorner !== latest.corner) {
            configuredCorner = latest.corner;
            position = null;
            dragStart = null;
        }

        syncPlacement();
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

    function owns(sender) {
        return overlay && !overlay.isDestroyed() && sender === overlay.webContents;
    }

    function measure(sender, size) {
        if (!latest || !owns(sender)) return;
        if (!Number.isFinite(size?.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) return;

        const width = Math.min(OVERLAY_SIZE.width, Math.ceil(size.width));
        const height = Math.min(OVERLAY_SIZE.height, Math.ceil(size.height));
        if (contentSize?.width === width && contentSize.height === height) return;

        contentSize = { width, height };
        syncPlacement();
    }

    function drag(sender, action) {
        if (!latest || !owns(sender) || !overlay.isVisible()) return;
        if (action === 'end') {
            dragStart = null;
            return;
        }

        const cursor = getCursorPoint();
        if (action === 'start') {
            dragStart = { cursor, x: cursor.x - placedBounds.x, y: cursor.y - placedBounds.y };
            return;
        }
        if (action !== 'move' || !dragStart) return;
        if (cursor.x === dragStart.cursor.x && cursor.y === dragStart.cursor.y) return;

        const gameBounds = getGameBounds();
        if (!gameBounds) return;
        dragStart.cursor = cursor;
        position = { x: cursor.x - dragStart.x - gameBounds.x, y: cursor.y - dragStart.y - gameBounds.y };
        const bounds = syncPlacement(gameBounds);
        position = { x: bounds.x - gameBounds.x, y: bounds.y - gameBounds.y };
    }

    // Let a newly loaded overlay recover the line after it subscribes.
    function current(sender) {
        return owns(sender) ? latest : null;
    }

    return { update, destroy, current, measure, drag };
}

module.exports = { createGameOverlay, sanitizeOverlayState, overlayBounds, OVERLAY_SIZE };
