// Small window that shows one line of gameplay status over Rocksmith.

const { overlayAppearance } = require('./overlay/appearance');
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

    const placement = state.placement === 'song' || state.placement === 'browse' ? state.placement : undefined;
    return {
        text: state.text.slice(0, MAX_TEXT_LENGTH),
        ...(placement && { placement }),
        tone: state.tone,
        size: overlayAppearance(state).size,
    };
}

function savedPosition(value) {
    const x = value?.x;
    const y = value?.y;
    return Number.isSafeInteger(x) && x >= 0 && Number.isSafeInteger(y) && y >= 0 ? { x, y } : null;
}

// Start in the top-right corner and clamp any dragged position to the game's client area.
function overlayBounds(gameBounds, size, position) {
    const insetX = Math.min(OVERLAY_INSET, Math.floor((gameBounds.width - 1) / 2));
    const insetY = Math.min(OVERLAY_INSET, Math.floor((gameBounds.height - 1) / 2));
    const width = Math.min(size.width, gameBounds.width - 2 * insetX);
    const height = Math.min(size.height, gameBounds.height - 2 * insetY);
    const right = gameBounds.width - width - insetX;
    const bottom = gameBounds.height - height - insetY;
    const x = position?.x ?? right;
    const y = position?.y ?? insetY;
    return {
        x: gameBounds.x + Math.max(insetX, Math.min(right, x)),
        y: gameBounds.y + Math.max(insetY, Math.min(bottom, y)),
        width,
        height,
    };
}

// Prefer an adjacent side with room for the entire popup, then clamp on the other axis.
function settingsBounds(anchor, area) {
    const width = Math.min(256, area.width);
    const height = Math.min(264, area.height);
    const right = area.x + area.width;
    const bottom = area.y + area.height;
    const gap = 8;
    const placements = [
        { x: anchor.x + anchor.width + gap, y: anchor.y, fits: anchor.x + anchor.width + gap + width <= right },
        { x: anchor.x - width - gap, y: anchor.y, fits: anchor.x - width - gap >= area.x },
        { x: anchor.x, y: anchor.y + anchor.height + gap, fits: anchor.y + anchor.height + gap + height <= bottom },
        { x: anchor.x, y: anchor.y - height - gap, fits: anchor.y - height - gap >= area.y },
    ];
    const preferred = placements.find(place => place.fits) ?? placements[0];
    return {
        x: Math.max(area.x, Math.min(right - width, preferred.x)),
        y: Math.max(area.y, Math.min(bottom - height, preferred.y)),
        width,
        height,
    };
}

// Create the window lazily and keep the latest line so a slow page load still shows it.
function createGameOverlay({
    BrowserWindow, getGameBounds, getCursorPoint, getWorkArea, readAppearance, writeAppearance,
    readPositions, writePosition, preload, webPreferences, indexFile,
}) {
    let overlay = null;
    let settings = null;
    let settingsPlacement = null;
    let appearance = null;
    let latest = null;
    let sentState = null;
    let placedBounds = null;
    let requestedSize = null;
    let contentSize = null;
    let positions = {};
    let dragStart = null;
    let keepOnTopTimer = null;
    let trackingTimer = null;

    // A click can move focus from Rocksmith to the readout or its settings.
    function activeGameBounds() {
        const bounds = getGameBounds();
        if (!bounds) return null;
        if (bounds.isForeground || overlay?.isFocused() || settings?.isFocused()) return bounds;
        return null;
    }

    // Raise the overlay without activating it. A restarted Rocksmith opens a new game window
    // above the hidden overlay, and showing a window again does not move it back to the front.
    function raise() {
        if (!overlay || overlay.isDestroyed() || !overlay.isVisible() || !activeGameBounds()) return;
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
            // Show passively with showInactive(), but accept focus when the user clicks the readout.
            focusable: true,
            alwaysOnTop: true,
            webPreferences: { preload, backgroundThrottling: false, ...webPreferences },
        });

        overlay.setAlwaysOnTop(true, 'screen-saver');
        overlay.setMenuBarVisibility(false);

        overlay.on('closed', () => {
            finishDrag();
            closeSettings();
            stopTimers();
            overlay = null;
            placedBounds = null;
            requestedSize = null;
            sentState = null;
            contentSize = null;
        });
        requestedSize = bounds;
        overlay.loadFile(indexFile, { hash: '/overlay' });
    }

    function hide() {
        finishDrag();
        closeSettings();
        if (!overlay || overlay.isDestroyed()) return;
        if (sentState) {
            overlay.webContents.send('game-overlay-state', null);
            sentState = null;
        }
        if (overlay.isVisible()) overlay.hide();
    }

    function syncPlacement(gameBounds = activeGameBounds()) {
        if (!gameBounds) {
            hide();
            return;
        }

        const position = positions[latest.placement ?? 'browse'];
        const requested = overlayBounds(gameBounds, contentSize ?? OVERLAY_SIZE, position);
        if (!overlay || overlay.isDestroyed()) open(requested);

        // Switching display modes can resize the native window without changing the text.
        let actual = overlay.getBounds();
        if (requested.width !== requestedSize.width || requested.height !== requestedSize.height ||
            actual.width + 1 < requested.width || actual.height + 1 < requested.height) {
            overlay.setBounds(requested);
            requestedSize = requested;
            actual = overlay.getBounds();
        }

        // On scaled Windows displays the native window can be taller than its text.
        const bounds = overlayBounds(gameBounds, actual, position);
        // Converting between DIPs and screen pixels can round a coordinate by one DIP.
        if (Math.abs(actual.x - bounds.x) > 1 || Math.abs(actual.y - bounds.y) > 1) {
            overlay.setPosition(bounds.x, bounds.y);
        }
        placedBounds = bounds;

        if (settings && !settings.isDestroyed()) {
            const desired = settingsBounds(bounds, getWorkArea(bounds));
            if (Object.keys(desired).some(key => desired[key] !== settingsPlacement[key])) {
                settings.setBounds(desired);
                settingsPlacement = desired;
            }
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
        const line = sanitizeOverlayState(state);

        if (!line) {
            latest = null;
            appearance = null;
            stopTimers();
            hide();
            return;
        }

        if (!appearance) {
            appearance = overlayAppearance({ size: line.size, ...readAppearance?.() });
            if (readPositions) {
                const saved = readPositions();
                positions = { browse: savedPosition(saved?.browse), song: savedPosition(saved?.song) };
            }
        }
        if (latest?.placement !== line.placement) finishDrag();
        latest = { ...line, size: appearance.size };
        if (appearance.font !== 'Arial') latest.font = appearance.font;
        if (appearance.background !== 'transparent') latest.background = appearance.background;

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
        finishDrag();
        closeSettings();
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

    // Commit the drag once, including when a song transition or hidden window interrupts it.
    function finishDrag() {
        const drag = dragStart;
        dragStart = null;
        if (!drag?.moved || !writePosition) return;
        try {
            writePosition(drag.placement, positions[drag.placement]);
        } catch (error) {
            console.error('Could not save the overlay position:', error);
        }
    }

    function drag(sender, action, point) {
        if (!latest || !owns(sender) || !overlay.isVisible()) return;
        if (action === 'end') {
            finishDrag();
            return;
        }

        // A quick drag can finish before the main process receives its pointer-down IPC.
        const cursor = Number.isFinite(point?.x) && Number.isFinite(point?.y) ?
            { x: Math.round(point.x), y: Math.round(point.y) } : getCursorPoint();
        if (action === 'start') {
            finishDrag();
            dragStart = {
                cursor,
                x: cursor.x - placedBounds.x,
                y: cursor.y - placedBounds.y,
                placement: latest.placement ?? 'browse',
                moved: false,
            };
            return;
        }
        if (action !== 'move' || !dragStart) return;
        if (cursor.x === dragStart.cursor.x && cursor.y === dragStart.cursor.y) return;

        const gameBounds = activeGameBounds();
        if (!gameBounds) {
            hide();
            return;
        }
        dragStart.cursor = cursor;
        const { placement } = dragStart;
        positions[placement] = { x: cursor.x - dragStart.x - gameBounds.x, y: cursor.y - dragStart.y - gameBounds.y };
        const bounds = syncPlacement(gameBounds);
        positions[placement] = { x: bounds.x - gameBounds.x, y: bounds.y - gameBounds.y };
        dragStart.moved = true;
    }

    function closeSettings() {
        if (settings && !settings.isDestroyed()) settings.destroy();
    }

    function openSettings(sender) {
        if (!owns(sender) || !overlay.isVisible() || !activeGameBounds()) return;
        if (settings && !settings.isDestroyed()) {
            settings.focus();
            return;
        }

        finishDrag();
        settingsPlacement = settingsBounds(placedBounds, getWorkArea(placedBounds));
        const popup = new BrowserWindow({
            ...settingsPlacement,
            show: false,
            frame: false,
            transparent: true,
            backgroundColor: '#00000000',
            resizable: false,
            movable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            alwaysOnTop: true,
            webPreferences: { preload, ...webPreferences },
        });
        settings = popup;
        popup.setAlwaysOnTop(true, 'screen-saver');
        popup.setMenuBarVisibility(false);
        popup.on('closed', () => {
            settings = null;
            settingsPlacement = null;
        });
        popup.once('ready-to-show', () => {
            if (settings !== popup) return;
            if (!activeGameBounds()) {
                hide();
                return;
            }
            popup.show();
        });
        popup.loadFile(indexFile, { hash: '/overlay/settings' });
    }

    // Only the dedicated settings window may read and write the account's overlay preferences.
    function settingsRequest(sender, action, patch) {
        if (!settings || settings.isDestroyed() || sender !== settings.webContents || !appearance) return null;
        if (action === 'close') {
            closeSettings();
            return null;
        }
        if (action === 'save') {
            const updated = overlayAppearance(patch, appearance);
            writeAppearance(updated);
            appearance = updated;
            update(latest);
        }
        return appearance;
    }

    // Let a newly loaded overlay recover the line after it subscribes.
    function current(sender) {
        return owns(sender) ? latest : null;
    }

    return { update, destroy, current, measure, drag, openSettings, settingsRequest };
}

module.exports = { createGameOverlay, sanitizeOverlayState, overlayBounds, settingsBounds, OVERLAY_SIZE };
