const assert = require('node:assert/strict');
const test = require('node:test');
const { createGameOverlay, sanitizeOverlayState, overlayBounds, settingsBounds, OVERLAY_SIZE } = require('../src/game-overlay');

const gameBounds = { x: -1000, y: 190, width: 940, height: 720 };
const readoutSize = { width: 180, height: 24 };

// Record what the overlay asks Electron to do without opening a real window.
function fakeElectron() {
    const windows = [];
    class BrowserWindow {
        constructor(options) {
            this.options = options;
            const { x, y, width, height } = options;
            this.bounds = { x, y, width, height };
            this.visible = false;
            this.focused = false;
            this.destroyed = false;
            this.sent = [];
            this.handlers = {};
            this.webContents = {
                send: (channel, state) => this.sent.push([channel, state]),
                on: () => {},
            };
            windows.push(this);
        }
        setAlwaysOnTop(flag, level) { this.topLevel = level; }
        moveTop() { this.raised = (this.raised ?? 0) + 1; }
        setIgnoreMouseEvents(flag) { this.clickThrough = flag; }
        setMenuBarVisibility() {}
        on(event, handler) { this.handlers[event] = handler; }
        once(event, handler) { this.on(event, handler); }
        loadFile(file, options) { this.loaded = [file, options]; }
        setBounds(bounds) { this.bounds = bounds; }
        getBounds() { return this.bounds; }
        setPosition(x, y) { this.bounds = { ...this.bounds, x, y }; }
        isDestroyed() { return this.destroyed; }
        isVisible() { return this.visible; }
        isFocused() { return this.visible && this.focused; }
        showInactive() { this.visible = true; this.shownInactive = true; }
        show() { this.visible = true; }
        hide() { this.visible = false; }
        destroy() {
            this.destroyed = true;
            this.handlers.closed?.();
        }
    }
    const cursor = { x: 0, y: 0 };
    let gameForeground = true;
    return {
        BrowserWindow, cursor, windows,
        getGameBounds: () => ({ ...gameBounds, isForeground: gameForeground }),
        getCursorPoint: () => ({ ...cursor }),
        setGameForeground: active => { gameForeground = active; },
    };
}

function overlay(electron) {
    return createGameOverlay({
        ...electron, preload: 'preload.js', webPreferences: {}, indexFile: 'src/index.html',
    });
}

test('overlay state keeps only the rendered fields and rejects unknown tones', () => {
    assert.equal(sanitizeOverlayState(null), null);
    assert.equal(sanitizeOverlayState({ text: 'x', tone: 'rainbow' }), null);
    assert.deepEqual(
        sanitizeOverlayState({ text: 'a'.repeat(500), tone: 'verified', corner: 'middle', size: 'huge', x: 5 }),
        { text: 'a'.repeat(200), tone: 'verified', size: 'medium' },
    );
});

test('overlay bounds start at the top right and fit within small windows', () => {
    assert.deepEqual(overlayBounds(gameBounds, readoutSize), { x: -248, y: 198, ...readoutSize });
    const small = { x: 100, y: 150, width: 500, height: 40 };
    assert.deepEqual(overlayBounds(small, OVERLAY_SIZE), { x: 108, y: 158, width: 484, height: 24 });
});

test('the overlay accepts click focus but stays hidden until measured and shows inactive', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update(null);
    assert.equal(electron.windows.length, 0);

    gameOverlay.update({ text: '10/10 (100.00%)', tone: 'verified', size: 'small' });
    const [win] = electron.windows;
    assert.equal(win.options.focusable, true);
    assert.equal(win.options.transparent, true);
    assert.notEqual(win.clickThrough, true);
    assert.equal(win.visible, false);
    gameOverlay.measure({}, readoutSize);
    assert.equal(win.visible, false);
    gameOverlay.measure(win.webContents, { width: NaN, height: 24 });
    assert.equal(win.visible, false);
    gameOverlay.measure(win.webContents, readoutSize);
    assert.equal(win.topLevel, 'screen-saver');
    assert.equal(win.shownInactive, true);
    assert.deepEqual(win.loaded, ['src/index.html', { hash: '/overlay' }]);
    assert.deepEqual(win.bounds, overlayBounds(gameBounds, readoutSize));
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state',
        { text: '10/10 (100.00%)', tone: 'verified', size: 'small' }]);
});

test('hiding keeps the window for reuse and destroying closes it', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update({ text: 'Lead · 3 verified · You: #1', tone: 'info', size: 'medium' });
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    gameOverlay.update(null);
    assert.equal(win.visible, false);

    gameOverlay.update({ text: 'Lead · 3 verified · You: #1', tone: 'info', size: 'medium' });
    assert.equal(electron.windows.length, 1);
    assert.equal(win.visible, true);

    gameOverlay.destroy();
    assert.equal(win.destroyed, true);
});

test('showing the overlay again raises it above a game window opened while it was hidden', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    const line = { text: 'Lead · 3 verified · You: #1', tone: 'info', size: 'medium' };
    gameOverlay.update(line);
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    assert.equal(win.raised, 1);

    // Rocksmith closes (overlay hides), restarts above it, then a song is detected again.
    gameOverlay.update(null);
    gameOverlay.update(line);
    assert.equal(win.raised, 2);
    assert.equal(win.topLevel, 'screen-saver');

    // Line changes while visible do not need an immediate raise; the keep-on-top timer handles focus changes.
    gameOverlay.update({ ...line, text: 'Lead · 4 verified · You: #1' });
    assert.equal(win.raised, 2);
    gameOverlay.destroy();
});

test('a visible overlay keeps re-claiming the top until it is hidden', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update({ text: '10/10 (100.00%)', tone: 'verified', size: 'medium' });
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);

    t.mock.timers.tick(4000);
    assert.equal(win.raised, 3);

    gameOverlay.update(null);
    t.mock.timers.tick(10000);
    assert.equal(win.raised, 3);
    gameOverlay.destroy();
});

test('switching applications hides the overlay and returning reuses the last readout', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    const line = { text: 'Lead · 3 verified · You: #1', tone: 'info', size: 'medium' };

    electron.setGameForeground(false);
    gameOverlay.update(line);
    assert.equal(electron.windows.length, 0);

    electron.setGameForeground(true);
    t.mock.timers.tick(200);
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    assert.equal(win.visible, true);

    electron.setGameForeground(false);
    t.mock.timers.tick(200);
    assert.equal(win.visible, false);
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state', null]);

    electron.setGameForeground(true);
    t.mock.timers.tick(200);
    assert.equal(win.visible, true);
    assert.equal(electron.windows.length, 1);
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state', line]);
    gameOverlay.destroy();
});

test('overlay and settings clicks keep them visible until focus moves to another app', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const electron = fakeElectron();
    const gameOverlay = createGameOverlay({ ...electron, getWorkArea: () => gameBounds });
    gameOverlay.update({ text: 'Lead · 3 verified', tone: 'info' });
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);

    win.focused = true;
    electron.setGameForeground(false);
    t.mock.timers.tick(200);
    assert.equal(win.visible, true);
    gameOverlay.openSettings(win.webContents);
    const [, popup] = electron.windows;
    popup.handlers['ready-to-show']();
    assert.equal(popup.visible, true);

    win.focused = false;
    popup.focused = true;
    t.mock.timers.tick(200);
    assert.equal(win.visible, true);
    assert.equal(popup.destroyed, false);

    popup.focused = false;
    t.mock.timers.tick(200);
    assert.equal(win.visible, false);
    assert.equal(popup.destroyed, true);
    gameOverlay.destroy();
});

test('the overlay page can fetch the line it missed while loading', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    const line = { text: 'Lead · 3 verified · You: #1', tone: 'info', size: 'medium' };
    gameOverlay.update(line);
    const [win] = electron.windows;

    assert.deepEqual(gameOverlay.current(win.webContents), line);
    assert.equal(gameOverlay.current({}), null);

    gameOverlay.update(null);
    assert.equal(gameOverlay.current(win.webContents), null);
    gameOverlay.destroy();
});

test('the overlay follows window changes even when the line stays the same', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const electron = fakeElectron();
    let target = null;
    let reads = 0;
    electron.getGameBounds = () => {
        reads++;
        return target && { ...target, isForeground: true };
    };

    const gameOverlay = overlay(electron);
    const line = { text: 'Lead · 3 verified · You: #1', tone: 'info', size: 'medium' };
    gameOverlay.update(line);
    assert.equal(electron.windows.length, 0);

    target = gameBounds;
    t.mock.timers.tick(200);
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    assert.equal(win.visible, true);
    assert.deepEqual(win.bounds, overlayBounds(target, readoutSize));

    target = { x: 200, y: 220, width: 590, height: 330 };
    t.mock.timers.tick(200);
    assert.deepEqual(win.bounds, overlayBounds(target, readoutSize));
    assert.equal(win.sent.length, 1);

    target = null;
    t.mock.timers.tick(200);
    assert.equal(win.visible, false);

    target = gameBounds;
    t.mock.timers.tick(200);
    assert.equal(win.visible, true);
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state', line]);
    assert.deepEqual(win.bounds, overlayBounds(target, readoutSize));

    gameOverlay.update(null);
    const readsWhileActive = reads;
    t.mock.timers.tick(2000);
    assert.equal(reads, readsWhileActive);
    gameOverlay.destroy();
});

test('dragging clamps the whole readout and preserves its position when the game moves', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const electron = fakeElectron();
    let target = gameBounds;
    electron.getGameBounds = () => ({ ...target, isForeground: true });
    const gameOverlay = overlay(electron);
    const line = { text: 'Live', tone: 'verified', size: 'medium' };

    gameOverlay.update(line);
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    const original = win.bounds;
    Object.assign(electron.cursor, { x: original.x + 10, y: original.y + 5 });
    gameOverlay.drag({}, 'start');
    Object.assign(electron.cursor, { x: -1500, y: 2000 });
    gameOverlay.drag(win.webContents, 'move');
    assert.deepEqual(win.bounds, original);

    Object.assign(electron.cursor, { x: original.x + 10, y: original.y + 5 });
    gameOverlay.drag(win.webContents, 'start');
    Object.assign(electron.cursor, { x: -1500, y: 2000 });
    gameOverlay.drag(win.webContents, 'move');
    gameOverlay.drag(win.webContents, 'end');
    assert.deepEqual(win.bounds, { x: target.x + 8, y: target.y + target.height - readoutSize.height - 8, ...readoutSize });

    target = { ...target, x: 200, y: 100 };
    t.mock.timers.tick(200);
    assert.deepEqual(win.bounds, { x: target.x + 8, y: target.y + target.height - readoutSize.height - 8, ...readoutSize });

    gameOverlay.update(null);
    gameOverlay.update(line);
    assert.deepEqual(win.bounds, { x: target.x + 8, y: target.y + target.height - readoutSize.height - 8, ...readoutSize });
    gameOverlay.update({ ...line, text: 'New line' });
    assert.deepEqual(win.bounds, { x: target.x + 8, y: target.y + target.height - readoutSize.height - 8, ...readoutSize });
    gameOverlay.destroy();
});


test('a saved bottom position leaves room for the actual native window height', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay({ ...electron, readPositions: () => ({ browse: { x: 100, y: 1000 } }) });
    gameOverlay.update({ text: 'Browse', tone: 'info' });
    const [win] = electron.windows;
    win.getBounds = () => ({ ...win.bounds, height: Math.max(win.bounds.height, 36) });
    gameOverlay.measure(win.webContents, readoutSize);
    assert.equal(win.getBounds().y + win.getBounds().height, gameBounds.y + gameBounds.height - 8);
    gameOverlay.destroy();
});

test('a quick drag uses the pointer-down coordinates even after the cursor has moved', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update({ text: 'Browse', tone: 'info' });
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    const start = { x: win.bounds.x + 10, y: win.bounds.y + 5 };
    const destination = { x: start.x - 100, y: start.y + 50 };
    Object.assign(electron.cursor, destination);
    gameOverlay.drag(win.webContents, 'start', start);
    gameOverlay.drag(win.webContents, 'move', destination);
    gameOverlay.drag(win.webContents, 'end');
    assert.equal(win.bounds.x, destination.x - 10);
    assert.equal(win.bounds.y, destination.y - 5);
    gameOverlay.destroy();
});

test('tracking restores the measured width after a display-mode change shrinks the window', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update({ text: 'Browse', tone: 'info' });
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    win.setBounds({ ...win.bounds, width: readoutSize.width - 40 });
    t.mock.timers.tick(200);
    assert.equal(win.bounds.width, readoutSize.width);
    gameOverlay.destroy();
});

test('settings open next to the readout and stay within the display work area', () => {
    const area = { x: -1000, y: 40, width: 940, height: 720 };
    const anchor = { x: -235, y: 720, width: 155, height: 24 };
    const bounds = settingsBounds(anchor, area);
    assert.equal(bounds.x + bounds.width, anchor.x - 8);
    assert.equal(bounds.y + bounds.height, area.y + area.height);

    const smallArea = { x: 0, y: 10, width: 160, height: 150 };
    assert.deepEqual(settingsBounds(smallArea, smallArea), smallArea);
});

test('the popup saves appearance for the visible overlay and preserves verification colors', () => {
    const electron = fakeElectron();
    let saved = { size: 'small', background: 'transparent', font: 'Arial' };
    const gameOverlay = overlay({
        ...electron,
        getWorkArea: () => gameBounds,
        readAppearance: () => saved,
        writeAppearance: value => { saved = value; },
    });
    gameOverlay.update({ text: 'Live', tone: 'verified', size: 'small' });
    const [readout] = electron.windows;
    gameOverlay.openSettings(readout.webContents);
    assert.equal(electron.windows.length, 1);
    gameOverlay.measure(readout.webContents, readoutSize);
    gameOverlay.openSettings({});
    assert.equal(electron.windows.length, 1);
    gameOverlay.openSettings(readout.webContents);
    const popup = electron.windows[1];
    popup.handlers['ready-to-show']();
    assert.equal(popup.visible, true);
    assert.deepEqual(popup.loaded, ['src/index.html', { hash: '/overlay/settings' }]);
    assert.equal(gameOverlay.settingsRequest(readout.webContents, 'save', { size: 'large' }), null);
    assert.deepEqual(gameOverlay.settingsRequest(popup.webContents, 'read'), saved);
    gameOverlay.settingsRequest(popup.webContents, 'save', {
        font: 'Consolas', size: 'large', background: 'opaque', tone: 'unverified',
    });
    assert.deepEqual(saved, { font: 'Consolas', size: 'large', background: 'opaque' });
    gameOverlay.update({ text: 'New line', tone: 'verified', size: 'small' });
    assert.deepEqual(gameOverlay.current(readout.webContents), { text: 'New line', tone: 'verified', ...saved });
    gameOverlay.update(null);
    assert.equal(popup.destroyed, true);

    gameOverlay.update({ text: 'Another song', tone: 'info', size: 'small' });
    assert.deepEqual(gameOverlay.current(readout.webContents), { text: 'Another song', tone: 'info', ...saved });
    gameOverlay.destroy();
});


test('browse and live positions save separately and restore across app restarts', () => {
    const saved = {};
    const browse = { text: 'Lead', tone: 'info', placement: 'browse', size: 'medium' };
    const song = { text: 'Live', tone: 'verified', placement: 'song', size: 'medium' };

    function launch() {
        const electron = fakeElectron();
        const gameOverlay = overlay({
            ...electron,
            readPositions: () => saved,
            writePosition: (placement, position) => { saved[placement] = position; },
        });
        gameOverlay.update(browse);
        const [win] = electron.windows;
        gameOverlay.measure(win.webContents, readoutSize);
        return { electron, gameOverlay, win };
    }

    function moveTo({ electron, gameOverlay, win }, position) {
        Object.assign(electron.cursor, { x: win.bounds.x + 10, y: win.bounds.y + 5 });
        gameOverlay.drag(win.webContents, 'start');
        Object.assign(electron.cursor, { x: gameBounds.x + position.x + 10, y: gameBounds.y + position.y + 5 });
        gameOverlay.drag(win.webContents, 'move');
    }

    const browsePosition = { x: 30, y: 40 };
    const songPosition = { x: 100, y: 125 };
    const first = launch();
    moveTo(first, browsePosition);
    first.gameOverlay.drag(first.win.webContents, 'end');
    first.gameOverlay.update(song);
    assert.deepEqual(first.win.bounds, overlayBounds(gameBounds, readoutSize));

    moveTo(first, songPosition);
    // A song exit during a drag must save it to the live slot, before restoring the browsing slot.
    first.gameOverlay.update(browse);
    assert.deepEqual(first.win.bounds, overlayBounds(gameBounds, readoutSize, browsePosition));
    assert.deepEqual(saved, { browse: browsePosition, song: songPosition });
    first.gameOverlay.destroy();

    const restarted = launch();
    assert.deepEqual(restarted.win.bounds, overlayBounds(gameBounds, readoutSize, browsePosition));
    restarted.gameOverlay.update(song);
    assert.deepEqual(restarted.win.bounds, overlayBounds(gameBounds, readoutSize, songPosition));
    restarted.gameOverlay.destroy();
});
