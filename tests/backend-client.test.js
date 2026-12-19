const assert = require('node:assert/strict');
const test = require('node:test');
const { createBackendClient, requiredScoreVersion } = require('../src/backend-client');
const host = 'https://example.invalid';
const url = host + '/api/data/sniffer_sync.php';

test('connection failures are bounded across pages and recover without replaying writes', async () => {
    let time = 0;
    let calls = 0;
    const states = [];
    const client = createBackendClient(host, {
        now: () => time,
        onState: state => states.push(state),
        fetchImpl: async () => {
            if (++calls === 1) throw new Error('offline');
            return Response.json({ success: true });
        },
    });
    assert.equal((await client.post(url, {})).connectionError, true);
    for (let i = 0; i < 100; i++) await client.post(url, {});
    assert.equal(calls, 1);
    time = 30001;
    assert.deepEqual(await client.post(url, {}), { success: true });
    assert.equal(calls, 2);
    assert.deepEqual(states.map(state => state.connected), [false, true]);
    assert.equal(client.isBusy(), false);
});

test('empty, HTML, JSON-null, and gateway responses produce a connection warning, not parse errors', async () => {
    for (const response of [new Response(''), new Response('<html>Bad gateway</html>'), Response.json(null), Response.json({error:'internal'}, {status:503})]) {
        const client = createBackendClient(host, { fetchImpl: async () => response });
        assert.equal((await client.post(url, {})).connectionError, true);
    }
});

test('handled 400s and invalid login tokens preserve their existing API messages', async () => {
    for (const error of ['Invalid JSON data.', 'Invalid API key.']) {
        const client = createBackendClient(host, { fetchImpl: async () => Response.json({error}, {status:400}) });
        assert.deepEqual(await client.post(url, {}), {error});
        assert.equal(client.getState().connected, true);
    }
});

test('legacy update instructions use the desktop name and keep the download link', async () => {
    const error = 'Update required. Install Rock Buddy 1.13.0 or later.\nhttps://example.invalid/download';
    const client = createBackendClient(host, {
        fetchImpl: async () => Response.json({ error, code: 'UPDATE_REQUIRED', minimum_version: '1.13.0' }, { status: 409 }),
    });
    assert.equal((await client.post(url, {})).error,
        'Update required. Install RS Leaderboards 1.13.0 or later.\nhttps://example.invalid/download');
});

test('credentials cannot be forwarded to a different host and redirects are disabled', async () => {
    let called = false;
    const client = createBackendClient(host, {fetchImpl: async (_url, options) => {
        called = true;
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal);
        return Response.json({success:true});
    }});
    assert.ok((await client.post('https://wrong.invalid/api/auth/login.php', {})).error);
    assert.equal(called, false);
    await client.post(url, {});
    assert.equal(called, true);
});

test('standard beta versions keep the existing API wire format without changing UI data', async () => {
    const versions = [
        ['1.12.0-beta.7', '1.12.0-beta7'],
        ['1.12.0-beta.10', '1.12.0-beta10'],
        ['1.12.0-beta6', '1.12.0-beta6'],
        ['1.12.0', '1.12.0'],
    ];
    for (const [version, expected] of versions) {
        let sent;
        const client = createBackendClient(host, { fetchImpl: async (_url, options) => {
            sent = JSON.parse(options.body);
            return Response.json({ success: true });
        } });
        const data = { version, auth_data: { user_id: 1 }, mastery: 0.95 };
        await client.post(url, data);
        assert.deepEqual(sent, { ...data, version: expected });
        assert.equal(data.version, version);
    }
});

test('checks the cutoff independently and distinguishes an unavailable policy from a disabled one', async () => {
    const active = async (destination, options) => {
        assert.equal(destination.href, host + '/api/data/score_version_policy.php');
        assert.equal(options.redirect, 'error');
        return Response.json({ minimum_version: '1.11.0' });
    };
    assert.equal(await requiredScoreVersion(host, '1.10.3', active), '1.11.0');
    assert.equal(await requiredScoreVersion(host, '1.11.0-beta', active), '1.11.0');
    assert.equal(await requiredScoreVersion(host, '1.11.0', active), null);
    assert.equal(await requiredScoreVersion(host, '1.12.0-beta.16', active), null);
    assert.equal(await requiredScoreVersion(host, '1.10.3', async () =>
        Response.json({ minimum_version: null })), null);
    assert.equal(await requiredScoreVersion(host, '1.10.3', async () =>
        Response.json({ error: 'Service unavailable.' }, { status: 503 })), undefined);
});

test('a score cutoff keeps the API connected and notifies the app', async () => {
    const updates = [];
    const response = { error: 'Update required', code: 'UPDATE_REQUIRED', minimum_version: '1.11.0' };
    const client = createBackendClient(host, {
        onScoreVersionRequired: version => updates.push(version),
        fetchImpl: async () => Response.json(response, { status: 409 }),
    });
    assert.deepEqual(await client.post(url, {}), response);
    assert.deepEqual(updates, ['1.11.0']);
    assert.equal(client.getState().connected, true);
});
