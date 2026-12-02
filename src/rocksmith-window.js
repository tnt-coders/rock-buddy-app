const path = require('node:path');

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const GW_OWNER = 4;
const DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4;

// Read the game's drawable area in physical screen pixels, then convert to Electron coordinates.
function createWindowsGameBounds(screen, executable = 'rocksmith2014.exe') {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const windowCallback = koffi.proto('int __stdcall (void *window, intptr_t data)');
    const enumWindows = user32.func('EnumWindows', 'int', [koffi.pointer(windowCallback), 'intptr_t']);
    const getForegroundWindow = user32.func('void *GetForegroundWindow()');
    const isVisible = user32.func('int IsWindowVisible(void *window)');
    const isMinimized = user32.func('int IsIconic(void *window)');
    const owner = user32.func('void *GetWindow(void *window, uint32_t command)');
    const windowProcessId = user32.func('uint32_t GetWindowThreadProcessId(void *window, _Out_ uint32_t *processId)');
    const clientRect = user32.func('int GetClientRect(void *window, void *rect)');
    const clientToScreen = user32.func('int ClientToScreen(void *window, void *point)');
    const setDpiContext = user32.func('intptr_t SetThreadDpiAwarenessContext(intptr_t context)');
    const openProcess = kernel32.func('void *OpenProcess(uint32_t access, int inherit, uint32_t processId)');
    const processImage = kernel32.func('int QueryFullProcessImageNameW(void *process, uint32_t flags, void *name, _Inout_ uint32_t *length)');
    const closeHandle = kernel32.func('int CloseHandle(void *handle)');

    const image = Buffer.alloc(32768 * 2);
    // A Win32 RECT contains four LONGs and a POINT contains two.
    const area = Buffer.alloc(16);
    const origin = Buffer.alloc(8);
    let gameWindow = null;
    let gameProcessId = 0;

    function processId(window) {
        const id = [0];
        return windowProcessId(window, id) ? id[0] : 0;
    }

    function isGameProcess(id) {
        const process = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, id);
        if (!process) return false;
        try {
            const length = [image.length / 2];
            return processImage(process, 0, image, length) !== 0 &&
                path.win32.basename(image.toString('utf16le', 0, length[0] * 2)).toLowerCase() === executable;
        } finally {
            closeHandle(process);
        }
    }

    function findGameWindow() {
        gameWindow = null;
        enumWindows((window) => {
            if (!isVisible(window) || owner(window, GW_OWNER)) return 1;

            const id = processId(window);
            if (!id || !isGameProcess(id)) return 1;
            gameWindow = window;
            gameProcessId = id;
            return 0;
        }, 0);
    }

    return () => {
        if (!gameWindow || processId(gameWindow) !== gameProcessId || !isVisible(gameWindow)) {
            findGameWindow();
        }
        if (!gameWindow || isMinimized(gameWindow)) return null;

        origin.fill(0);
        const previousContext = setDpiContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        if (!previousContext) return null;
        try {
            if (!clientRect(gameWindow, area) || !clientToScreen(gameWindow, origin)) return null;
        } finally {
            setDpiContext(previousContext);
        }

        const width = area.readInt32LE(8) - area.readInt32LE(0);
        const height = area.readInt32LE(12) - area.readInt32LE(4);
        if (width <= 0 || height <= 0) return null;
        const bounds = screen.screenToDipRect(null, { x: origin.readInt32LE(0), y: origin.readInt32LE(4), width, height });
        const foreground = getForegroundWindow();
        return { ...bounds, isForeground: Boolean(foreground && koffi.address(foreground) === koffi.address(gameWindow)) };
    };
}

// Load the Windows API only when the overlay needs it.
function createRocksmithWindowBounds(screen) {
    if (process.platform !== 'win32') return () => null;

    let readBounds;
    return () => {
        if (!readBounds) {
            try {
                readBounds = createWindowsGameBounds(screen);
            } catch (error) {
                console.error('Could not initialize Rocksmith window tracking:', error);
                readBounds = () => null;
            }
        }
        return readBounds();
    };
}

module.exports = { createRocksmithWindowBounds, createWindowsGameBounds };
