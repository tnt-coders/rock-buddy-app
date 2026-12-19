const base = require('./package.json').build;
const target = process.env.ROCK_BUDDY_PACKAGE_TARGET || 'beta';
if (!['beta', 'production-beta', 'production'].includes(target)) throw new Error('Choose beta, production-beta or production packaging.');
const beta = target === 'beta';

const productName = beta ? 'RS Leaderboards Beta' : base.productName;

// Keep the package and executable names stable for settings and in-place upgrades.
// NSIS uses the registered shortcut name to rename existing links on update.
module.exports = {
    ...base,
    extends: null,
    productName,
    ...(beta ? { appId: 'com.rockbuddy.beta' } : {}),
    win: {
        ...base.win,
        target: [{ target: 'nsis', arch: ['x64'] }],
        ...(beta ? { executableName: 'RockBuddyBeta' } : {}),
    },
    artifactName: beta ? 'RS-Leaderboards-Beta-${version}-${arch}-Setup.${ext}' : 'RS-Leaderboards-${version}-${arch}-Setup.${ext}',
    extraMetadata: {
        name: beta ? 'rock-buddy-beta' : 'rock-buddy',
        rockBuddyBackend: beta ? 'beta' : 'production',
    },
    directories: { output: `release/${target}` },
    files: ['src/**/*', 'dist/**/*', 'images/**/*', 'media/**/*', 'package.json'],
    extraFiles: [
        { from: '.generated/rocksniffer-release', to: 'RockSniffer' },
        ...base.extraFiles.slice(1),
    ],
    nsis: { ...base.nsis, shortcutName: productName, uninstallDisplayName: productName, runAfterFinish: true },
    // Test updates have a dedicated feed, separate from all official desktop releases.
    publish: beta ? {
        provider: 'generic',
        url: 'https://github.com/Jamesllllllllll/rock-buddy-app/releases/download/desktop-beta/',
        channel: 'beta',
    } : {
        provider: 'github',
        owner: 'tnt-coders',
        repo: 'rock-buddy-app',
        releaseType: target === 'production-beta' ? 'prerelease' : 'release',
    },
};
