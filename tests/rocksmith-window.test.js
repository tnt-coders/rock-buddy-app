const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { createWindowsGameBounds } = require('../src/rocksmith-window');

test('the Win32 tracker finds a process window and reads its client bounds', { skip: process.platform !== 'win32' }, () => {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const createWindow = user32.func(
        'void *CreateWindowExW(uint32_t exStyle, str16 className, str16 title, uint32_t style, int x, int y, int width, int height, void *parent, void *menu, void *instance, void *param)',
    );
    const moveWindow = user32.func('int MoveWindow(void *window, int x, int y, int width, int height, int repaint)');
    const showWindow = user32.func('int ShowWindow(void *window, int command)');
    const destroyWindow = user32.func('int DestroyWindow(void *window)');

    // A visible, bordered window gives the tracker real geometry without starting Rocksmith.
    const window = createWindow(0, 'STATIC', 'Window tracking fixture', 0x10cf0000, 80, 80, 600, 400, null, null, null, null);
    assert.ok(window);

    try {
        const screen = {
            screenToDipRect(relativeTo, bounds) {
                assert.equal(relativeTo, null);
                return bounds;
            },
        };
        const getBounds = createWindowsGameBounds(screen, path.basename(process.execPath).toLowerCase());
        const first = getBounds();
        assert.ok(first);
        assert.ok(first.x > 80 && first.y > 80);
        assert.ok(first.width < 600 && first.height < 400);

        assert.equal(moveWindow(window, 200, 160, 800, 500, 0), 1);
        const moved = getBounds();
        assert.ok(moved.x > first.x && moved.y > first.y);
        assert.ok(moved.width > first.width && moved.height > first.height);

        showWindow(window, 6); // SW_MINIMIZE
        assert.equal(getBounds(), null);
        showWindow(window, 9); // SW_RESTORE
        assert.ok(getBounds());
    } finally {
        destroyWindow(window);
    }
});
