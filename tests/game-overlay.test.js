const assert = require('node:assert/strict');
const test = require('node:test');
const { createGameOverlay, sanitizeOverlayState, overlayBounds, OVERLAY_SIZE } = require('../src/game-overlay');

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
    const cursor = { x: 0, y: 0 };
    return { BrowserWindow, getGameBounds: () => gameBounds, getCursorPoint: () => ({ ...cursor }), cursor, windows };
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

test('overlay bounds keep the entire readout inset at any corner', () => {
    assert.deepEqual(overlayBounds('top-right', gameBounds, readoutSize), { x: -248, y: 198, ...readoutSize });
    assert.deepEqual(overlayBounds('top-left', gameBounds, readoutSize), { x: -992, y: 198, ...readoutSize });
    assert.deepEqual(overlayBounds('bottom-left', gameBounds, readoutSize), { x: -992, y: 878, ...readoutSize });
    assert.deepEqual(overlayBounds('bottom-right', gameBounds, readoutSize), { x: -248, y: 878, ...readoutSize });
    const small = { x: 100, y: 150, width: 500, height: 40 };
    assert.deepEqual(overlayBounds('bottom-right', small, OVERLAY_SIZE), { x: 108, y: 158, width: 484, height: 24 });
});

test('the interactive window stays hidden until measured and shows without taking focus', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update(null);
    assert.equal(electron.windows.length, 0);

    gameOverlay.update({ text: '10/10 (100.00%)', tone: 'verified', corner: 'bottom-right', size: 'small' });
    const [win] = electron.windows;
    assert.equal(win.options.focusable, false);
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
    assert.deepEqual(win.bounds, overlayBounds('bottom-right', gameBounds, readoutSize));
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state',
        { text: '10/10 (100.00%)', tone: 'verified', corner: 'bottom-right', size: 'small' }]);
});

test('hiding keeps the window for reuse and destroying closes it', () => {
    const electron = fakeElectron();
    const gameOverlay = overlay(electron);
    gameOverlay.update({ text: 'Lead · 3 verified · You: #1', tone: 'info', corner: 'top-right', size: 'medium' });
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);
    gameOverlay.update(null);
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
    gameOverlay.update({ text: '10/10 (100.00%)', tone: 'verified', corner: 'top-right', size: 'medium' });
    const [win] = electron.windows;
    gameOverlay.measure(win.webContents, readoutSize);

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
    gameOverlay.measure(win.webContents, readoutSize);
    assert.equal(win.visible, true);
    assert.deepEqual(win.bounds, overlayBounds(line.corner, target, readoutSize));

    target = { x: 200, y: 220, width: 590, height: 330 };
    t.mock.timers.tick(200);
    assert.deepEqual(win.bounds, overlayBounds(line.corner, target, readoutSize));
    assert.equal(win.sent.length, 1);

    target = null;
    t.mock.timers.tick(200);
    assert.equal(win.visible, false);

    target = gameBounds;
    t.mock.timers.tick(200);
    assert.equal(win.visible, true);
    assert.deepEqual(win.sent.at(-1), ['game-overlay-state', line]);
    assert.deepEqual(win.bounds, overlayBounds(line.corner, target, readoutSize));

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
    electron.getGameBounds = () => target;
    const gameOverlay = overlay(electron);
    const line = { text: 'Live', tone: 'verified', corner: 'top-right', size: 'medium' };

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
    assert.deepEqual(win.bounds, overlayBounds('bottom-left', target, readoutSize));

    target = { ...target, x: 200, y: 100 };
    t.mock.timers.tick(200);
    assert.deepEqual(win.bounds, overlayBounds('bottom-left', target, readoutSize));

    gameOverlay.update(null);
    gameOverlay.update(line);
    assert.deepEqual(win.bounds, overlayBounds('bottom-left', target, readoutSize));
    gameOverlay.update({ ...line, corner: 'top-left' });
    assert.deepEqual(win.bounds, overlayBounds('top-left', target, readoutSize));
    gameOverlay.destroy();
});
