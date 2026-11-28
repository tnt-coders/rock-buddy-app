const assert = require('node:assert/strict');
const test = require('node:test');
const { createGameOverlay, sanitizeOverlayState, overlayBounds, OVERLAY_SIZE } = require('../src/game-overlay');

const gameBounds = { x: -1000, y: 190, width: 940, height: 720 };

// Record what the overlay asks Electron to do without opening a real window.
function fakeElectron() {
    const windows = [];
    class BrowserWindow {
        constructor(options) {
            this.options = options;
            const { x, y, width, height } = options;
            this.bounds = { x, y, width, height };
            this.visible = false;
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
        loadFile(file, options) { this.loaded = [file, options]; }
        setBounds(bounds) { this.bounds = bounds; }
        isDestroyed() { return this.destroyed; }
        isVisible() { return this.visible; }
        showInactive() { this.visible = true; this.shownInactive = true; }
        show() { this.visible = true; }
        hide() { this.visible = false; }
        destroy() { this.destroyed = true; }
    }
    return { BrowserWindow, getGameBounds: () => gameBounds, windows };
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
        { text: 'a'.repeat(200), tone: 'verified', corner: 'top-right', size: 'medium' },
    );
});

test('overlay bounds use the game rectangle and fit within small windows', () => {
    assert.deepEqual(overlayBounds('top-right', gameBounds), { x: -820, y: 190, ...OVERLAY_SIZE });
    assert.deepEqual(overlayBounds('top-left', gameBounds), { x: -1000, y: 190, ...OVERLAY_SIZE });
    assert.deepEqual(overlayBounds('bottom-left', gameBounds), { x: -1000, y: 866, ...OVERLAY_SIZE });
    assert.deepEqual(overlayBounds('bottom-right', gameBounds), { x: -820, y: 866, ...OVERLAY_SIZE });
    const small = { x: 100, y: 150, width: 500, height: 40 };
    assert.deepEqual(overlayBounds('bottom-right', small), small);
});

test('the overlay window opens lazily, never takes focus, and ignores the mouse', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update(null);
    assert.equal(electron.windows.length, 0);

    gameOverlay.update({ text: '10/10 (100.00%)', tone: 'verified', corner: 'bottom-right', size: 'small' });
    const [win] = electron.windows;
    assert.equal(win.options.focusable, false);
    assert.equal(win.options.transparent, true);
    assert.equal(win.clickThrough, true);
    assert.equal(win.topLevel, 'screen-saver');
    assert.equal(win.shownInactive, true);
    assert.deepEqual(win.loaded, ['src/index.html', { hash: '/overlay' }]);
    assert.deepEqual(win.bounds, overlayBounds('bottom-right', gameBounds));
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state',
        { text: '10/10 (100.00%)', tone: 'verified', corner: 'bottom-right', size: 'small' }]);
});

test('hiding keeps the window for reuse and destroying closes it', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update({ text: 'Lead · 3 verified · You: #1', tone: 'info', corner: 'top-right', size: 'medium' });
    gameOverlay.update(null);
    const [win] = electron.windows;
    assert.equal(win.visible, false);

    gameOverlay.update({ text: 'Lead · 3 verified · You: #1', tone: 'info', corner: 'top-right', size: 'medium' });
    assert.equal(electron.windows.length, 1);
    assert.equal(win.visible, true);

    gameOverlay.destroy();
    assert.equal(win.destroyed, true);
});

test('showing the overlay again raises it above a game window opened while it was hidden', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    const line = { text: 'Lead · 3 verified · You: #1', tone: 'info', corner: 'top-right', size: 'medium' };
    gameOverlay.update(line);
    const [win] = electron.windows;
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
    gameOverlay.update({ text: '10/10 (100.00%)', tone: 'verified', corner: 'top-right', size: 'medium' });
    const [win] = electron.windows;

    t.mock.timers.tick(4000);
    assert.equal(win.raised, 3);

    gameOverlay.update(null);
    t.mock.timers.tick(10000);
    assert.equal(win.raised, 3);
    gameOverlay.destroy();
});

test('the overlay page can fetch the line it missed while loading', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    const line = { text: 'Lead · 3 verified · You: #1', tone: 'info', corner: 'top-right', size: 'medium' };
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
        return target;
    };

    const gameOverlay = overlay(electron);
    const line = { text: 'Lead · 3 verified · You: #1', tone: 'info', corner: 'bottom-right', size: 'medium' };
    gameOverlay.update(line);
    assert.equal(electron.windows.length, 0);

    target = gameBounds;
    t.mock.timers.tick(200);
    const [win] = electron.windows;
    assert.equal(win.visible, true);
    assert.deepEqual(win.bounds, overlayBounds(line.corner, target));

    target = { x: 200, y: 220, width: 590, height: 330 };
    t.mock.timers.tick(200);
    assert.deepEqual(win.bounds, overlayBounds(line.corner, target));
    assert.equal(win.sent.length, 1);

    target = null;
    t.mock.timers.tick(200);
    assert.equal(win.visible, false);

    target = gameBounds;
    t.mock.timers.tick(200);
    assert.equal(win.visible, true);
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state', line]);
    assert.deepEqual(win.bounds, overlayBounds(line.corner, target));

    gameOverlay.update(null);
    const readsWhileActive = reads;
    t.mock.timers.tick(2000);
    assert.equal(reads, readsWhileActive);
    gameOverlay.destroy();
});
