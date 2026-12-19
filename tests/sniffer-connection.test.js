const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the actual sniffer loop with an unresolved server sync and a working local reader.
function loadSniffer(api = {}) {
    const exports = {};
    const source = ts.transpileModule(fs.readFileSync('src/sniffer/sniffer.ts','utf8'), {
        compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
    }).outputText;
    vm.runInNewContext(source, {exports,Date,clearInterval,
        window:{sessionStorage:{getItem:()=>'{"user_id":1}'},api:{setGameplayActive(){}, storeGet: async () => null, ...api}},
        require:()=>({
            approxEqual: (a, b, tolerance = 0.0001) => Math.abs(a - b) <= tolerance,
            getAvailablePaths: arrangements => arrangements,
            logMessage(){}, showExclusive(){}, showError:error=>assert.fail(String(error)),
            Rocksmith: { create: async () => ({ newProfileDataAvailable: async () => false }) },
            Rocksniffer: { create: async () => ({}) },
            SoundEffect: { create: async () => ({ disable() {} }) },
        }),
    });
    return exports.Sniffer;
}

test('slow backend sync does not block local gameplay updates or launch overlapping syncs', async () => {
    const Sniffer=loadSniffer();
    const sniffer=new Sniffer({}, {}, {enabled:()=>false,disable(){}}, {user_id:1});
    const data={songDetails:{songID:'one'},memoryReadout:{songTimer:30}};
    let syncs=0, live=0, progress=0, finish;
    sniffer.sniff=async()=>data;
    sniffer.updatePath=()=>{};
    sniffer.updateSongInfo=()=>{};
    sniffer.updateLiveFeed=()=>{live++;};
    sniffer.monitorProgress=async()=>{progress++;};
    sniffer.checkSnort=()=>{syncs++;return new Promise(resolve=>{finish=resolve;});};
    await sniffer.refresh();
    await sniffer.refresh();
    assert.equal(syncs,1);
    assert.equal(live,2);
    assert.equal(progress,2);
    finish();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(sniffer._syncActive,false);
});

test('unexpected sync failures wait before retrying and leave the local loop usable', async () => {
    const Sniffer=loadSniffer();
    const sniffer=new Sniffer({}, {}, {enabled:()=>false,disable(){}}, {user_id:1});
    sniffer.sniff=async()=>({songDetails:{songID:'one'},memoryReadout:{songTimer:0}});
    sniffer.updatePath=()=>{};
    sniffer.updateSongInfo=()=>{};
    sniffer.updateLiveFeed=()=>{};
    sniffer.monitorProgress=async()=>{};
    let syncs=0;
    sniffer.checkSnort=async()=>{syncs++;throw new Error('temporary failure');};
    await sniffer.refresh();
    await new Promise(resolve=>setImmediate(resolve));
    for(let i=0;i<20;i++) await sniffer.refresh();
    assert.equal(syncs,1);
    assert.ok(sniffer._retrySyncAt>Date.now());
    assert.equal(sniffer._refreshActive,false);
});

test('stopping the engine ignores a pending local read and prevents further polls', async () => {
    const Sniffer = loadSniffer();
    const sniffer = new Sniffer({}, {}, { enabled: () => false, disable() {} }, { user_id: 1 });
    let finish;
    let polls = 0;
    sniffer.sniff = () => { polls++; return new Promise(resolve => { finish = resolve; }); };
    sniffer.updatePath = () => assert.fail('A disposed engine must not process another frame');
    const pending = sniffer.refresh();
    sniffer.stop();
    finish({ songDetails: { songID: 'one' }, memoryReadout: { songTimer: 10 } });
    await pending;
    await sniffer.refresh();
    assert.equal(polls, 1);
});

test('an ended session cannot submit another score', async () => {
    const Sniffer = loadSniffer();
    const sniffer = new Sniffer({}, {}, { disable() {} }, { user_id: 1 });
    sniffer.stop();
    await assert.rejects(sniffer.send('https://example.invalid/api/data/sniffer_sync.php', {}), /session has ended/);
});

test('normal reader waiting states remain distinct from failures', async () => {
    const Sniffer = loadSniffer();
    let data = null;
    const reader = { sniff: async () => data };
    const sniffer = new Sniffer({}, reader, { enabled: () => false }, { user_id: 1 });
    for (const snapshot of [null, { RocksmithFound: false }, { RocksmithFound: true, psarcProcessingCount: 2 }, { RocksmithFound: true, success: false }]) {
        data = snapshot;
        await sniffer.refresh();
        assert.equal(sniffer.getSnapshot().activity, 'waiting');
    }
    reader.sniff = async () => { throw new Error('Reader disconnected'); };
    await sniffer.refresh();
    assert.equal(sniffer.getSnapshot().activity, 'error');
});

test('reader activity follows gameplay pauses and recovers after an error', async () => {
    const Sniffer = loadSniffer();
    const sniffer = new Sniffer({}, {}, { enabled: () => false }, { user_id: 1 });
    sniffer.sniff = async () => ({ memoryReadout: { songTimer: 30 } });
    sniffer.updatePath = sniffer.updateSongInfo = sniffer.updateLiveFeed = () => {};
    sniffer.monitorProgress = sniffer.checkSnort = async () => {};
    sniffer.publish({ error: 'Previous error', activity: 'error', live: { active: true } });
    await sniffer.refresh();
    assert.equal(sniffer.getSnapshot().activity, 'sniffing');
    assert.equal(sniffer.getSnapshot().error, null);
    sniffer._isPaused = true;
    await sniffer.refresh();
    assert.equal(sniffer.getSnapshot().activity, 'paused');
    sniffer._isPaused = false;
    sniffer.publish({ live: { active: false } });
    await sniffer.refresh();
    assert.equal(sniffer.getSnapshot().activity, 'waiting');
});

test('the reader publishes menu transitions even when it retains the last song', async () => {
    const Sniffer = loadSniffer();
    const sniffer = new Sniffer({}, {}, { enabled: () => false }, { user_id: 1 });
    const songDetails = { songID: 'one', songLength: 100 };
    const data = { songDetails, memoryReadout: { gameStage: 'LearnASong_Pause', songTimer: 30 } };
    sniffer.sniff = async () => data;
    sniffer.updatePath = () => {};
    sniffer.monitorProgress = sniffer.checkSnort = async () => {};

    await sniffer.refresh();
    assert.equal(sniffer.getSnapshot().gameStage, 'learnasong_pause');
    assert.equal(sniffer.getSnapshot().live.active, true);
    data.memoryReadout = { gameStage: 'LearnASong_Songs', songTimer: 0 };
    await sniffer.refresh();
    assert.equal(sniffer.getSnapshot().gameStage, 'learnasong_songs');
    assert.equal(sniffer.getSnapshot().live.active, false);

    data.memoryReadout = { gameStage: 'MainMenu', songTimer: 0 };
    await sniffer.refresh();
    assert.equal(sniffer.getSnapshot().gameStage, 'mainmenu');
    assert.equal(sniffer.getSnapshot().song, songDetails);
});

// Feed real updater results into the running engine without a network request.
async function betaFixture({ enabled = true, version = '1.12.0-beta.7' } = {}) {
    const { EventEmitter } = require('node:events');
    const { createDesktopUpdates } = require('../src/desktop-updates');
    const updater = new EventEmitter();
    const listeners = new Set();
    let latest = false;
    let betaTesting = enabled;
    let reads = 0;
    updater.checkForUpdates = async () => {};
    updater.downloadUpdate = async () => {};
    const controller = createDesktopUpdates(updater, {
        version,
        allowBeta: () => betaTesting,
        canInstall: async () => false,
        onLatest: value => { latest = value; },
        onState: state => listeners.forEach(listener => listener(state)),
    });
    const api = {
        onLatestBetaVersion: async () => { reads++; return betaTesting && latest; },
        onUpdateState: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
    await controller.check();
    return { api, updater, controller, listeners, reads: () => reads,
        setBeta: value => { betaTesting = value; } };
}

const finishEvents = () => new Promise(resolve => setImmediate(resolve));

test('a late up-to-date result enables instant snorts for beta and regular releases', async () => {
    for (const version of ['1.12.0-beta.7', '1.12.0']) {
        const f = await betaFixture({ version });
        const Sniffer = loadSniffer(f.api);
        const sniffer = await Sniffer.create({ user_id: 1 });
        assert.equal(sniffer.snortRate, 3000);

        f.updater.emit('update-not-available');
        await finishEvents();
        assert.equal(sniffer.snortRate, 0);

        // The existing engine imports the next song immediately, only once.
        let uploads = 0;
        sniffer.snort = async () => { uploads++; sniffer._snorted = true; };
        sniffer._snort = false;
        sniffer._timeSinceLastSnort = 100;
        const song = { songDetails: { songID: 'one' }, memoryReadout: { gameStage: 'MainMenu' } };
        await sniffer.checkSnort(song);
        await sniffer.checkSnort(song);
        assert.equal(uploads, 1);

        f.updater.emit('update-available', { version: '1.13.0-beta.1' });
        await finishEvents();
        assert.equal(sniffer.snortRate, 3000);
        const reads = f.reads();
        for (let percent = 1; percent <= 100; percent++) f.updater.emit('download-progress', { percent });
        f.updater.emit('update-downloaded', { version: '1.13.0-beta.1' });
        await finishEvents();
        assert.equal(sniffer.snortRate, 3000);
        assert.equal(f.reads(), reads);
        sniffer.stop();
        assert.equal(f.listeners.size, 0);
    }
});

test('Beta Testing requires a check that included betas, not just a stable-only result', async () => {
    const f = await betaFixture({ enabled: false });
    const Sniffer = loadSniffer(f.api);
    const sniffer = await Sniffer.create({ user_id: 1 });
    f.updater.emit('update-not-available');
    await finishEvents();
    assert.equal(sniffer.snortRate, 3000);

    // Enabling the preference during a stable-only check cannot grant the reward.
    f.setBeta(true);
    f.updater.emit('update-not-available');
    await sniffer.refreshSnortRate();
    assert.equal(sniffer.snortRate, 3000);

    await f.controller.check();
    f.updater.emit('checking-for-update');
    f.updater.emit('update-not-available');
    await finishEvents();
    assert.equal(sniffer.snortRate, 0);
    f.setBeta(false);
    await sniffer.refreshSnortRate();
    assert.equal(sniffer.snortRate, 3000);
    sniffer.stop();
});

test('a delayed initial read cannot overwrite a newer update result', async () => {
    const f = await betaFixture();
    let finishInitial;
    let reads = 0;
    const Sniffer = loadSniffer({
        ...f.api,
        onLatestBetaVersion: () => ++reads === 1
            ? new Promise(resolve => { finishInitial = resolve; })
            : Promise.resolve(true),
    });
    const creating = Sniffer.create({ user_id: 1 });
    await finishEvents();
    f.updater.emit('update-not-available');
    await finishEvents();
    finishInitial(false);
    const sniffer = await creating;
    assert.equal(sniffer.snortRate, 0);
    sniffer.stop();
});

test('stopping an engine removes its listener and ignores pending eligibility reads', async () => {
    const f = await betaFixture();
    let finishRead;
    let reads = 0;
    const Sniffer = loadSniffer({
        ...f.api,
        onLatestBetaVersion: () => ++reads === 2
            ? new Promise(resolve => { finishRead = resolve; })
            : Promise.resolve(false),
    });
    const first = await Sniffer.create({ user_id: 1 });
    f.updater.emit('update-not-available');
    first.stop();
    const second = await Sniffer.create({ user_id: 2 });
    finishRead(true);
    await finishEvents();
    assert.equal(first.snortRate, 3000);
    assert.equal(second.snortRate, 3000);
    assert.equal(f.listeners.size, 1);
    second.stop();
    assert.equal(f.listeners.size, 0);
});

// A display preference must not change which arrangement receives a verified score.
test('locked paths survive song changes and gameplay without requesting missing leaderboards', async () => {
    const Sniffer = loadSniffer({ getHost: async () => 'https://example.invalid' });
    const sniffer = new Sniffer({}, {}, { disable() {} }, { user_id: 1 });
    sniffer._preferredPath = 'rhythm';
    sniffer._pathLocked = true;
    sniffer._snorted = true;
    const data = {
        songDetails: { songID: 'one', psarcFileHash: 'file', toolkit: { version: '1' },
            arrangements: [{ name: 'Lead', hash: 'lead-id' }] },
        memoryReadout: { songTimer: 30, arrangementID: 'lead-id', noteData: { HighestHitStreak: 42, Accuracy: 90 } },
    };
    sniffer.updatePath(data);
    assert.equal(sniffer.getSnapshot().path, 'rhythm');
    sniffer.select('path', 'lead');
    assert.equal(sniffer.getSnapshot().path, 'rhythm');

    const sent = [];
    sniffer.send = async (url, body) => { sent.push({ url, body }); return []; };
    await sniffer.showLeaderboard(data);
    assert.equal(sent.length, 0);
    assert.equal(sniffer.getSnapshot().leaderboard.message, 'No Rhythm arrangement available.');
    await sniffer.recordVerifiedScore(data, 100);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].url.endsWith('/record_verified_score.php'));
    assert.equal(sent[0].body.song_data.arrangement_hash, 'lead-id');

    // A later chart with Rhythm loads its scores normally, including Score Attack.
    data.songDetails.songID = 'two';
    data.songDetails.arrangements.push({ name: 'Rhythm', hash: 'rhythm-id' });
    sniffer.updatePath(data);
    sniffer.select('mode', 'sa');
    sniffer._snorted = true;
    await sniffer.showLeaderboard(data);
    assert.equal(sent[1].body.arrangement, 'rhythm');
    assert.ok(sent[1].url.endsWith('/get_scores_sa.php'));
    assert.deepEqual({ ...sniffer.getSnapshot().leaderboard.selection }, {
        songId: 'two', chartHash: 'file', path: 'rhythm', difficulty: sent[1].body.difficulty,
    });

    // Unlocking restores the existing live arrangement detection and missing-path fallback.
    sniffer._pathLocked = false;
    sniffer.updatePath(data);
    assert.equal(sniffer.getSnapshot().path, 'lead');
    data.memoryReadout.songTimer = 0;
    data.songDetails.arrangements = [{ name: 'Lead', hash: 'lead-id' }];
    sniffer.updatePath(data);
    assert.equal(sniffer.getSnapshot().path, 'lead');
});

// Each new engine restores only the settings belonging to its signed-in account.
test('engine startup restores the saved path lock for the current account', async () => {
    const stored = new Map([
        ['user_data.1.preferred_path', 'rhythm'],
        ['user_data.1.preferred_path_locked', true],
    ]);
    const Sniffer = loadSniffer({
        storeGet: async key => stored.get(key),
        onUpdateState: () => () => {},
        onLatestBetaVersion: async () => false,
    });
    const first = await Sniffer.create({ user_id: 1 });
    assert.equal(first.getSnapshot().pathLocked, true);
    first.stop();
    const second = await Sniffer.create({ user_id: 2 });
    assert.equal(second.getSnapshot().pathLocked, false);
    second.stop();
});

test('a test version shows one steady message instead of re-snorting every refresh', async () => {
    const Sniffer = loadSniffer();
    let profileReads = 0;
    const rocksmith = {
        importHistory: true,
        newProfileDataAvailable: async () => false,
        getProfileData: async () => { profileReads++; return null; },
    };
    const sniffer = new Sniffer(rocksmith, {}, { enabled: () => false, disable() {} }, { user_id: 1 });
    const messages = [];
    sniffer.subscribe(() => messages.push(sniffer.getSnapshot().leaderboard.message));
    sniffer.send = async (url) => assert.fail(`test versions must not reach ${url}`);

    const data = { songDetails: { songID: 'song', toolkit: { author: 'Charter', version: 'test' } },
        memoryReadout: { gameStage: 'MainMenu' } };

    // Snort as soon as the song is selected, then keep refreshing like the real loop does.
    sniffer._snortCountdown = 0;
    sniffer._timeSinceLastSnort = Number.MAX_SAFE_INTEGER;
    for (let refresh = 0; refresh < 20; refresh++) await sniffer.checkSnort(data);

    assert.equal(profileReads, 0);
    assert.ok(!messages.includes('*Snort*'));
    assert.equal(messages.at(-1), 'Test versions of songs are not supported.');
    assert.equal(new Set(messages.filter(Boolean)).size, 1);
});

test('a test version from the previous Nonstop Play song does not stop the next song from loading', async () => {
    const Sniffer = loadSniffer();
    const rocksmith = { importHistory: true, newProfileDataAvailable: async () => true, getProfileData: async () => null };
    const sniffer = new Sniffer(rocksmith, {}, { enabled: () => false, disable() {} }, { user_id: 1 });

    const previous = { songDetails: { songID: 'test-song', toolkit: { author: 'Charter', version: 'test' } },
        memoryReadout: { gameStage: 'NonStopPlay_Hub' } };
    const next = { songDetails: { songID: 'next-song', toolkit: { author: 'Charter', version: '1' } },
        memoryReadout: { gameStage: 'NonStopPlay_Hub' } };

    // Selecting the next song in Nonstop Play snorts the previous (test) song first.
    sniffer._previousRocksnifferData = previous;
    await sniffer.checkSnort(next);
    assert.equal(sniffer._syncChart, 'next-song|undefined');
    assert.equal(sniffer._snorted, false);
});

test('a new save while a test version is selected does not queue a snort every refresh', async () => {
    const Sniffer = loadSniffer();
    const rocksmith = { importHistory: true, newProfileDataAvailable: async () => true,
        getProfileData: async () => assert.fail('test versions must not read the save') };
    const sniffer = new Sniffer(rocksmith, {}, { enabled: () => false, disable() {} }, { user_id: 1 });
    const data = { songDetails: { songID: 'song', psarcFileHash: 'a', toolkit: { author: 'Charter', version: 'test' } },
        memoryReadout: { gameStage: 'LAS_SongList' } };

    let snorts = 0;
    const snort = sniffer.snort.bind(sniffer);
    sniffer.snort = async (snortData) => { snorts++; return snort(snortData); };

    // Select the chart, then let its countdown finish. Rocksmith has written a save the test version
    // will never read, so it stays "new" on every refresh.
    sniffer._snort = false;
    await sniffer.checkSnort(data);
    sniffer._snortCountdown = 0;
    sniffer._timeSinceLastSnort = Number.MAX_SAFE_INTEGER;
    for (let refresh = 0; refresh < 20; refresh++) await sniffer.checkSnort(data);

    assert.equal(snorts, 1);
    assert.equal(sniffer.getSnapshot().leaderboard.message, 'Test versions of songs are not supported.');
});

test('a regular chart with the same song ID as a test version loads its own leaderboard', async () => {
    const Sniffer = loadSniffer();
    const rocksmith = { importHistory: true, newProfileDataAvailable: async () => false, getProfileData: async () => null };
    const sniffer = new Sniffer(rocksmith, {}, { enabled: () => false, disable() {} }, { user_id: 1 });
    const song = { songID: 'song', toolkit: { author: 'Charter', version: 'test' } };
    const testChart = { songDetails: { ...song, psarcFileHash: 'a' }, memoryReadout: { gameStage: 'LAS_SongList' } };
    const regularChart = { songDetails: { ...song, psarcFileHash: 'b', toolkit: { author: 'Charter', version: '2' } },
        memoryReadout: { gameStage: 'LAS_SongList' } };

    await sniffer.checkSnort(testChart);
    assert.equal(sniffer.getSnapshot().leaderboard.message, 'Test versions of songs are not supported.');

    // The new chart file starts a fresh countdown instead of keeping the test-version state.
    await sniffer.checkSnort(regularChart);
    assert.equal(sniffer._snorted, false);
    assert.match(sniffer.getSnapshot().leaderboard.message, /^Snorting data in/);
});

test('syncing the previous Nonstop Play song leaves the next song free to load its leaderboard', async () => {
    const Sniffer = loadSniffer();
    let newSave = true;
    const rocksmith = { importHistory: false, newProfileDataAvailable: async () => newSave, getProfileData: async () => null };
    const sniffer = new Sniffer(rocksmith, {}, { enabled: () => false, disable() {} }, { user_id: 1 });
    const chart = (songID, psarcFileHash) => ({
        songDetails: { songID, psarcFileHash, arrangements: [], toolkit: { author: 'Charter', version: '1' } },
        memoryReadout: { gameStage: 'NonStopPlay_Hub' },
    });
    const previous = chart('one', 'a');
    const next = chart('two', 'b');

    const synced = [];
    const shown = [];
    sniffer.syncWithServer = async (snortData) => { synced.push(snortData.song_key); return true; };
    sniffer.showLeaderboard = async (data) => { shown.push(data.songDetails.songID); };

    // Selecting the next song syncs the previous song's new save first.
    sniffer._previousRocksnifferData = previous;
    await sniffer.checkSnort(next);
    assert.deepEqual(synced, ['one']);
    assert.deepEqual(shown, []);
    assert.equal(sniffer._snorted, false);

    // The next song still snorts on its own and shows its leaderboard.
    newSave = false;
    sniffer._previousRocksnifferData = next;
    sniffer._snortCountdown = 0;
    sniffer._timeSinceLastSnort = Number.MAX_SAFE_INTEGER;
    await sniffer.checkSnort(next);
    assert.deepEqual(synced, ['one', 'two']);
    assert.deepEqual(shown, ['two']);
    assert.equal(sniffer._snorted, true);
});

// Replay local JSON snapshots through the verifier, with score writes captured in memory.
async function pauseRun() {
    const Sniffer = loadSniffer();
    const sniffer = new Sniffer({}, {}, { enabled: () => false }, { user_id: 1 });
    const arrangement = { arrangementID: 'lead', totalNotes: 100, phraseIterations: [{ startTime: 1 }] };
    const songDetails = { songID: 'song', songLength: 30, arrangements: [arrangement] };
    let snapshot;
    const submissions = [];
    sniffer.sniff = async () => snapshot;
    sniffer.checkSnort = async () => {};
    sniffer.updatePath = sniffer.updateSongInfo = sniffer.updateLiveFeed = () => {};
    sniffer.recordVerifiedScore = async (_data, notes) => submissions.push(notes);

    async function frame(songTimer, pauseMenuMode, totalNotes = 20) {
        snapshot = { songDetails, memoryReadout: {
            songTimer, pauseMenuMode, arrangementID: 'lead', mode: 1,
            noteData: { TotalNotes: totalNotes, totalNotesHit: totalNotes },
        } };
        await sniffer.refresh();
        assert.equal(sniffer.getSnapshot().error, null);
        return sniffer.getSnapshot();
    }

    await frame(0, 'TopOverlay', 0);
    for (let poll = 1; poll <= 20; poll++) {
        await frame(poll / 10, 'None', poll < 10 ? 0 : 20);
    }
    return { frame, submissions };
}

test('menu pause, tuner, and delayed resume count as one pause and allow a completed score', async () => {
    const { frame, submissions } = await pauseRun();
    assert.equal((await frame(2.1, 'TopOverlay')).activity, 'paused');
    assert.equal((await frame(2.1, 'SubOverlay')).activity, 'paused');
    assert.equal((await frame(2.1, 'TopOverlay')).activity, 'paused');
    assert.equal((await frame(2.1, 'None')).activity, 'paused');
    assert.notEqual((await frame(1.8, 'None')).activity, 'paused');
    await frame(1.9, 'None', 100);
    await frame(0, 'None');
    assert.deepEqual(submissions, [100]);
});

test('two distinct menu pauses disqualify the run even if the first resume rewinds', async () => {
    const { frame, submissions } = await pauseRun();
    await frame(2.1, 'TopOverlay');
    await frame(1.9, 'Unknown');
    await frame(1.9, 'TopOverlay');
    await frame(1.9, 'None');
    await frame(2, 'None');
    const second = await frame(2.1, 'TopOverlay');
    assert.match(second.verificationMessage, /more than once/);
    await frame(2.2, 'None', 100);
    await frame(0, 'None');
    assert.deepEqual(submissions, []);
});

test('stalled active samples do not count as a menu pause or hide a speed change', async () => {
    const { frame } = await pauseRun();
    for (let poll = 0; poll < 7; poll++) {
        assert.notEqual((await frame(2, 'None')).activity, 'paused');
    }
    assert.match((await frame(2.1, 'None')).verificationMessage, /speed change/i);
});

test('restart while the overlay lingers starts a fresh run and quitting early submits nothing', async () => {
    const { frame, submissions } = await pauseRun();
    await frame(2.1, 'TopOverlay');
    await frame(0.1, 'TopOverlay', 0);
    assert.notEqual((await frame(0.2, 'TopOverlay', 0)).activity, 'paused');
    await frame(0.3, 'None', 0);
    assert.equal((await frame(0.4, 'TopOverlay', 1)).activity, 'paused');
    assert.match((await frame(0, 'None')).verificationMessage, /less than the total note count/);
    assert.deepEqual(submissions, []);
});

test('older readers and unknown menu samples retain the half-second pause detector', async () => {
    for (const mode of [undefined, 'Unknown']) {
        const { frame, submissions } = await pauseRun();
        for (let poll = 0; poll < 5; poll++) {
            assert.notEqual((await frame(2, mode)).activity, 'paused');
        }
        assert.equal((await frame(2, mode)).activity, 'paused');
        await frame(1.8, mode);
        await frame(1.9, mode, 100);
        await frame(0, mode);
        assert.deepEqual(submissions, [100]);
    }
});

test('a note counter reset during the overlay remains visible to the Riff Repeater check on resume', async () => {
    const { frame, submissions } = await pauseRun();
    await frame(2.1, 'TopOverlay');
    await frame(2.1, 'SubOverlay', 0);
    const resumed = await frame(1.8, 'None', 0);
    assert.match(resumed.verificationMessage, /riff repeater/i);
    await frame(0, 'None');
    assert.deepEqual(submissions, []);
});
