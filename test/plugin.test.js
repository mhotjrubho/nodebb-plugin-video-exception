'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Minimal stand-ins for the NodeBB modules that the plugin uses.
const sets = new Map();
const objects = new Map();
const sorted = new Map();
const zset = key => sorted.get(key) || sorted.set(key, new Map()).get(key);
const ordered = key => [...zset(key)].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(item => item[0]);
const range = (list, start, stop) => list.slice(start, stop === -1 ? undefined : stop + 1);
const set = key => sets.get(key) || sets.set(key, new Set()).get(key);
const lists = { allowed: [], blocked: [] };
const members = {};
let seen;
let storagePlugin = false;
let fileType;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 've-root-'));
test.after(() => fs.rmSync(root, { recursive: true }));

const mocks = {
    './src/database': {
        getSetMembers: async key => [...set(key)],
        isSetMember: async (key, value) => set(key).has(String(value)),
        setAdd: async (key, value) => { set(key).add(String(value)); },
        setRemove: async (key, value) => { set(key).delete(String(value)); },
        getObject: async key => objects.get(key) || null,
        setObject: async (key, data) => { objects.set(key, { ...objects.get(key), ...data }); },
        getObjects: async keys => keys.map(key => objects.get(key) || null),
        delete: async (key) => { objects.delete(key); },
        deleteAll: async (keys) => { keys.forEach(key => objects.delete(key)); },
        sortedSetAdd: async (key, score, value) => { zset(key).set(value, score); },
        sortedSetRemove: async (key, value) => { [].concat(value).forEach(item => zset(key).delete(item)); },
        sortedSetCard: async key => zset(key).size,
        getSortedSetRange: async (key, start, stop) => range(ordered(key), start, stop),
        getSortedSetRevRange: async (key, start, stop) => range(ordered(key).reverse(), start, stop)
    },
    './src/file': {
        stripResized: name => name,
        saveFileToLocal: async () => 'public',
        allowedExtensions: () => lists.allowed.slice(),
        blockedExtensions: () => lists.blocked.slice()
    },
    './src/groups': {
        isMemberOfGroups: async (uid, names) => names.map(name => (members[name] || []).includes(uid))
    },
    './src/controllers/uploads': {
        uploadPost: async (req) => {
            await new Promise(resolve => setTimeout(resolve, 5));
            const file = mocks['./src/file'];
            if (req.save) return file.saveFileToLocal('1700000000000-' + req.files[0].name, 'files', req.files[0].path);
            seen = { allowed: file.allowedExtensions(), blocked: file.blockedExtensions() };
            return seen;
        }
    },
    './src/controllers/helpers': {
        formatApiResponse: (status, res, error) => ({ status, message: error.message })
    },
    './src/notifications': { create: async () => null },
    './src/user': { associateUpload: async () => {}, getUserField: async () => 'name' },
    './src/plugins': { hooks: { hasListeners: () => storagePlugin } },
    './src/posts': { exists: async () => false },
    './src/posts/cache': { reset() {} },
    './src/slugify': text => text.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, '-'),
    'file-type': { fileTypeFromFile: async () => fileType },
    nconf: { get: key => key === 'base_dir' ? root : path.join(root, 'uploads') },
    winston: { info() {}, warn() {}, error() {} }
};
const originalRequire = require.main.require;
require.main.require = id => mocks[id] || originalRequire.call(require.main, id);

const Store = require('../lib/store');
const Uploads = require('../lib/uploads');
const Access = require('../lib/access');
const Held = require('../lib/held');
const Player = require('../lib/player');
const uploads = mocks['./src/controllers/uploads'];
Uploads.install();
Uploads.install();

test.beforeEach(() => {
    sets.clear();
    objects.clear();
    sorted.clear();
    storagePlugin = false;
    fileType = undefined;
    lists.allowed = [];
    lists.blocked = [];
    Object.keys(members).forEach(name => delete members[name]);
});

const headers = {};
const send = (uid, name, cid) => uploads.uploadPost(
    { uid, files: [{ name }], body: { cid } },
    { set: (key, value) => { headers[key] = value; } }
);

test('an empty allowed list stays empty, so other files keep working', async () => {
    lists.blocked = ['.mp4', '.exe'];
    await Store.addUid(5);
    assert.deepEqual(await send(5, 'a.mp4'), { allowed: [], blocked: ['.exe'] });
    assert.deepEqual(await send(5, 'a.png'), { allowed: [], blocked: ['.mp4', '.exe'] });
});

test('video extensions are added to a non-empty allowed list', async () => {
    lists.allowed = ['.png'];
    await Store.addUid(5);
    await Store.setExtensions(['.mp4']);
    assert.deepEqual((await send(5, 'a.mp4')).allowed, ['.png', '.mp4']);
});

test('parallel uploads do not share the permission', async () => {
    lists.blocked = ['.mp4'];
    await Store.setSettings({ approval: 'off' });
    await Store.addUid(5);
    const [exempt, regular, guest] = await Promise.all([send(5, 'a.MP4'), send(6, 'a.mp4'), send(0, 'a.mp4')]);
    assert.deepEqual(exempt.blocked, []);
    assert.equal(regular.status, 403);
    assert.equal(guest.status, 403);
});

test('a refusal uses the custom message', async () => {
    lists.blocked = ['.mp4'];
    await Store.setSettings({ blockMessage: 'custom', approval: 'off' });
    assert.deepEqual(await send(6, 'a.mp4'), { status: 403, message: 'custom' });
    assert.equal(headers['x-video-permission'], 'open');
});

test('a permission can be limited by date and category', async () => {
    await Store.addUid(5, { expires: Date.now() - 1, cids: [] });
    assert.equal(await Access.canUpload(5, []), false);
    await Store.addUid(5, { expires: Date.now() + 60000, cids: [2, 3] });
    assert.equal(await Access.canUpload(5, [2]), true);
    assert.equal(await Access.canUpload(5, [2, 4]), false);
    assert.equal(await Access.canUpload(5, []), false);
});

test('a permission from version 1.3 has no limits', async () => {
    set('nodebb-plugin-video-exception:v1:users').add('5');
    assert.equal(await Access.canUpload(5, []), true);
});

test('blocking a user wins over a personal and a group permission', async () => {
    members.team = [5];
    await Store.addUid(5);
    await Store.addGroup('team');
    await Store.block(5);
    assert.equal(await Access.canUpload(5, []), false);
    await Store.unblock(5);
    assert.equal(await Access.canUpload(5, []), true);
});

test('removing a permission also removes its limits', async () => {
    await Store.addUid(5, { expires: 1, cids: [2] });
    await Store.removeUid(5);
    assert.deepEqual(await Store.getLimits('user', 5), { expires: 0, cids: [] });
});

test('the log keeps the latest 1000 entries', async () => {
    for (let i = 0; i < 1005; i += 1) await Store.addLog('uploads', { name: i });
    const { total, entries } = await Store.getLog('uploads', 1, 25);
    assert.equal(total, 1000);
    assert.equal(entries.length, 25);
    assert.equal(objects.size, 1000);
});

test('a video without permission is held outside the public folder until approved', async () => {
    lists.blocked = ['.mp4'];
    const source = path.join(root, 'incoming');
    fs.writeFileSync(source, 'video');
    let saved;
    const upload = name => uploads.uploadPost(
        { uid: 6, save: true, files: [{ name, path: source }], body: { cid: '2' } },
        { set: (key, value) => { headers[key] = value; } }
    );
    const save = Held.save;
    Held.save = async (...args) => { saved = await save(...args); return saved; };
    await upload('My Video.MP4');
    Held.save = save;

    assert.equal(headers['x-video-permission'], 'held');
    assert.match(saved.name, /^1700000000000-[0-9a-f]{12}-my-video\.mp4$/);
    assert.equal(fs.existsSync(path.join(root, 'uploads', 'files', saved.name)), false);
    const link = '<a href="/assets/uploads/files/' + saved.name + '">x</a>';
    const waiting = await Player.render(link, 'https://forum.example', true);
    assert.match(waiting, /ve-held/);
    assert.equal(waiting.includes(saved.name), false);

    assert.equal((await Held.approve(saved.name)).uid, 6);
    assert.equal(await Held.approve(saved.name), null);
    assert.equal(fs.readFileSync(path.join(root, 'uploads', 'files', saved.name), 'utf8'), 'video');
    assert.match(await Player.render(link, 'https://forum.example', true), /<video/);
});

test('a video is refused when a storage plugin would publish it', async () => {
    lists.blocked = ['.mp4'];
    storagePlugin = true;
    assert.equal((await send(6, 'a.mp4')).status, 403);
});

test('a declined video is deleted and leaves no player', async () => {
    const source = path.join(root, 'incoming');
    fs.writeFileSync(source, 'video');
    const { name } = await Held.save({ uid: 6 }, '1700000000000-<b>.mp4', source, '<b>.mp4');
    await Held.decline(name);
    assert.deepEqual(fs.readdirSync(Held.heldFolder()), []);
    const html = await Player.render('<a href="/assets/uploads/files/' + name + '">x</a>', 'https://forum.example', true);
    assert.equal(html.includes('<video') || html.includes('<b>'), false);
});

test('a player is added only to videos of this forum', async () => {
    const video = async html => ((await Player.render(html, 'https://forum.example/sub', true)).match(/<video/g) || []).length;
    assert.equal(await video('<a href="/sub/assets/uploads/files/a.mp4">a</a>'), 1);
    assert.equal(await video('<a rel="x" href="https://forum.example/sub/assets/uploads/files/a.webm">a</a>'), 1);
    assert.equal(await video('<a href="https://other.example/sub/assets/uploads/files/a.mp4">a</a>'), 0);
    assert.equal(await video('<a href="//other.example/sub/assets/uploads/files/a.mp4">a</a>'), 0);
    assert.equal(await video('<a href="/sub/assets/uploads/files/a.avi">a</a>'), 0);
    assert.equal(await video('<a href="/sub/assets/uploads/files/../../x.mp4">a</a>'), 0);
});

test('group members are allowed and a rename keeps the permission', async () => {
    members.old = [7];
    members.new = [7];
    await Store.addGroup('old', { expires: 0, cids: [2] });
    assert.equal(await Access.canUpload(7, [2]), true);
    assert.equal(await Access.canUpload(8, []), false);
    assert.equal(await Store.renameGroup('old', 'new'), true);
    assert.deepEqual(await Store.getGroups(), ['new']);
    assert.deepEqual(await Store.getLimits('group', 'new'), { expires: 0, cids: [2] });
    assert.equal(await Store.renameGroup('unrelated', 'other'), false);
    assert.deepEqual(await Store.getGroups(), ['new']);
});

test('only known video extensions are accepted', () => {
    assert.deepEqual(Store.parseExtensions('MP4, .mov  php .mp4'), { valid: ['.mp4', '.mov'], invalid: ['.php'] });
});

test('config.json is imported once, without groups that were deleted', async (t) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 've-')), 'config.json');
    t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
    const exists = async name => name === 'צוות וידאו';

    assert.equal(await Store.importLegacyFile(exists, file), null);
    fs.writeFileSync(file, JSON.stringify({
        allowedUserIds: [3, '4', 'x', -1], allowedGroups: ['צוות וידאו', 'gone'], videoExtensions: ['.mp4', '.exe']
    }));
    assert.deepEqual(await Store.importLegacyFile(exists, file), { users: 2, groups: 1, skipped: ['gone'] });
    assert.deepEqual(await Store.getUids(), [3, 4]);
    assert.deepEqual(await Store.getGroups(), ['צוות וידאו']);
    assert.deepEqual(await Store.getExtensions(), ['.mp4']);

    await Store.removeUid(3);
    assert.equal(await Store.importLegacyFile(exists, file), null);
    assert.deepEqual(await Store.getUids(), [4]);
});

test('a broken config.json changes nothing', async (t) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 've-')), 'config.json');
    t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
    fs.writeFileSync(file, '{');
    await assert.rejects(Store.importLegacyFile(async () => true, file));
    assert.deepEqual(await Store.getUids(), []);
    assert.equal(objects.size, 0);
});
