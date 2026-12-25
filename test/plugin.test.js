'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Minimal stand-ins for the NodeBB modules that the plugin uses.
const sets = new Map();
const objects = new Map();
const set = key => sets.get(key) || sets.set(key, new Set()).get(key);
const lists = { allowed: [], blocked: [] };
const members = {};
let seen;

const mocks = {
    './src/database': {
        getSetMembers: async key => [...set(key)],
        isSetMember: async (key, value) => set(key).has(String(value)),
        setAdd: async (key, value) => { set(key).add(String(value)); },
        setRemove: async (key, value) => { set(key).delete(String(value)); },
        getObject: async key => objects.get(key) || null,
        setObject: async (key, data) => { objects.set(key, { ...objects.get(key), ...data }); }
    },
    './src/file': {
        allowedExtensions: () => lists.allowed.slice(),
        blockedExtensions: () => lists.blocked.slice()
    },
    './src/groups': {
        isMemberOfGroups: async (uid, names) => names.map(name => (members[name] || []).includes(uid))
    },
    './src/controllers/uploads': {
        uploadPost: async () => {
            await new Promise(resolve => setTimeout(resolve, 5));
            const file = mocks['./src/file'];
            seen = { allowed: file.allowedExtensions(), blocked: file.blockedExtensions() };
            return seen;
        }
    },
    winston: { info() {}, warn() {}, error() {} }
};
const originalRequire = require.main.require;
require.main.require = id => mocks[id] || originalRequire.call(require.main, id);

const Store = require('../lib/store');
const Uploads = require('../lib/uploads');
const uploads = mocks['./src/controllers/uploads'];
Uploads.install();
Uploads.install();

test.beforeEach(() => {
    sets.clear();
    objects.clear();
    lists.allowed = [];
    lists.blocked = [];
    Object.keys(members).forEach(name => delete members[name]);
});

test('an empty allowed list stays empty, so other files keep working', async () => {
    lists.blocked = ['.mp4', '.exe'];
    await Store.addUid(5);
    const result = await uploads.uploadPost({ uid: 5 }, {});
    assert.deepEqual(result, { allowed: [], blocked: ['.exe'] });
});

test('video extensions are added to a non-empty allowed list', async () => {
    lists.allowed = ['.png'];
    await Store.addUid(5);
    await Store.setExtensions(['.mp4']);
    assert.deepEqual((await uploads.uploadPost({ uid: 5 }, {})).allowed, ['.png', '.mp4']);
});

test('parallel uploads do not share the permission', async () => {
    lists.blocked = ['.mp4'];
    await Store.addUid(5);
    const [exempt, regular, guest] = await Promise.all([5, 6, 0].map(uid => uploads.uploadPost({ uid }, {})));
    assert.deepEqual(exempt.blocked, []);
    assert.deepEqual(regular.blocked, ['.mp4']);
    assert.deepEqual(guest.blocked, ['.mp4']);
});

test('group members are allowed and a rename keeps the permission', async () => {
    members.old = [7];
    members.new = [7];
    await Store.addGroup('old');
    assert.equal(await Uploads.isExempt(7), true);
    assert.equal(await Uploads.isExempt(8), false);
    assert.equal(await Store.renameGroup('old', 'new'), true);
    assert.deepEqual(await Store.getGroups(), ['new']);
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
