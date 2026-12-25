'use strict';

// Permissions live in the forum database. Versions up to 1.2.0 kept them in
// config.json inside the plugin folder, which npm replaces on every update.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const db = require.main.require('./src/database');

const PREFIX = 'nodebb-plugin-video-exception:v1';
const USERS_KEY = PREFIX + ':users';
const GROUPS_KEY = PREFIX + ':groups';
const BLOCKED_KEY = PREFIX + ':blocked';
const REQUESTS_KEY = PREFIX + ':requests';
const HELD_KEY = PREFIX + ':held';
const SETTINGS_KEY = PREFIX + ':settings';
const LOG_LIMIT = 1000;
const LEGACY_FILE = path.join(__dirname, '..', 'config.json');

const DEFAULT_MESSAGE = 'אין לך הרשאה להעלות סרטונים בפורום.';

const DEFAULT_EXTENSIONS = [
    '.mp4', '.m4v', '.mkv', '.avi', '.mov', '.wmv', '.webm',
    '.flv', '.mpg', '.mpeg', '.3gp', '.3g2', '.ogv'
];

// Only known video suffixes are accepted, so a typo such as ".php" can never
// turn the video exception into a general way around the upload rules.
const SUPPORTED_EXTENSIONS = new Set([
    ...DEFAULT_EXTENSIONS,
    '.m1v', '.m2v', '.m2p', '.m2t', '.m2ts', '.mts', '.3gpp', '.3gpp2',
    '.vob', '.ts', '.rm', '.rmvb', '.asf', '.divx', '.xvid', '.f4v',
    '.qt', '.dv', '.mxf', '.wtv', '.mod', '.tod', '.amv', '.evo',
    '.dvr-ms', '.nsv', '.nut', '.roq', '.viv', '.yuv', '.y4m', '.mjpeg',
    '.mjpg', '.fli', '.flc', '.h264', '.h265', '.264', '.265'
]);

const isUid = value => /^[1-9]\d{0,14}$/.test(String(value));

const isVideoName = name => SUPPORTED_EXTENSIONS.has(path.extname(String(name || '')).toLowerCase());

function parseExtensions(input) {
    const items = (Array.isArray(input) ? input : String(input || '').split(/[\s,]+/))
        .map(item => String(item).trim().toLowerCase())
        .filter(Boolean)
        .map(item => item.startsWith('.') ? item : '.' + item);
    const unique = [...new Set(items)];
    return {
        valid: unique.filter(item => SUPPORTED_EXTENSIONS.has(item)),
        invalid: unique.filter(item => !SUPPORTED_EXTENSIONS.has(item))
    };
}

const grantKey = (kind, id) => PREFIX + ':grant:' + kind + ':' + id;
const requestKey = uid => PREFIX + ':request:' + uid;
const logKey = type => PREFIX + ':log:' + type;

// Dates and category lists are stored as strings, the same way in every database.
function parseLimits(data) {
    const expires = Number(data && data.expires);
    return {
        expires: Number.isSafeInteger(expires) && expires > 0 ? expires : 0,
        cids: [...new Set(String(data && data.cids || '').split(',').filter(isUid).map(Number))]
    };
}

async function setGrant(key, kind, id, limits) {
    // Limits are written first, so a restricted permission is never briefly unlimited.
    await db.setObject(grantKey(kind, id), {
        expires: String(limits && limits.expires || ''),
        cids: (limits && limits.cids || []).join(',')
    });
    await db.setAdd(key, String(id));
}

async function removeGrant(key, kind, id) {
    await db.setRemove(key, String(id));
    await db.delete(grantKey(kind, id));
}

const getLimits = async (kind, id) => parseLimits(await db.getObject(grantKey(kind, id)));

async function getUids() {
    return (await db.getSetMembers(USERS_KEY)).filter(isUid).map(Number).sort((a, b) => a - b);
}

async function getGroups() {
    return (await db.getSetMembers(GROUPS_KEY)).map(String).sort();
}

const hasUid = uid => db.isSetMember(USERS_KEY, String(uid));
const addUid = (uid, limits) => setGrant(USERS_KEY, 'user', uid, limits);
const removeUid = uid => removeGrant(USERS_KEY, 'user', uid);
const hasGroup = name => db.isSetMember(GROUPS_KEY, name);
const addGroup = (name, limits) => setGrant(GROUPS_KEY, 'group', name, limits);
const removeGroup = name => removeGrant(GROUPS_KEY, 'group', name);

async function renameGroup(oldName, newName) {
    if (!await hasGroup(oldName)) return false;
    await addGroup(newName, await getLimits('group', oldName));
    await removeGroup(oldName);
    return true;
}

async function getBlocked() {
    return (await db.getSetMembers(BLOCKED_KEY)).filter(isUid).map(Number).sort((a, b) => a - b);
}

const isBlocked = uid => db.isSetMember(BLOCKED_KEY, String(uid));
const block = uid => db.setAdd(BLOCKED_KEY, String(uid));
const unblock = uid => db.setRemove(BLOCKED_KEY, String(uid));

const getRequest = uid => db.getObject(requestKey(uid));

async function addRequest(uid, reason) {
    const now = Date.now();
    await db.setObject(requestKey(uid), { status: 'pending', reason, at: String(now) });
    await db.sortedSetAdd(REQUESTS_KEY, now, String(uid));
}

async function getRequests() {
    const uids = (await db.getSortedSetRange(REQUESTS_KEY, 0, -1)).map(String);
    const requests = await Promise.all(uids.map(getRequest));
    return uids.map((uid, index) => ({
        uid: Number(uid),
        reason: String(requests[index] && requests[index].reason || ''),
        at: Number(requests[index] && requests[index].at) || 0
    }));
}

async function closeRequest(uid, declined) {
    await db.sortedSetRemove(REQUESTS_KEY, String(uid));
    if (declined) {
        await db.setObject(requestKey(uid), { status: 'declined', at: String(Date.now()) });
    } else {
        await db.delete(requestKey(uid));
    }
}

async function forgetUser(uid) {
    await Promise.all([removeUid(uid), unblock(uid), closeRequest(uid)]);
}

const heldKey = name => HELD_KEY + ':' + name;

async function getHeld(name) {
    const data = await db.getObject(heldKey(name));
    return data && data.status ? {
        name,
        status: String(data.status),
        title: String(data.title || name),
        uid: Number(data.uid),
        cid: Number(data.cid) || 0,
        pid: Number(data.pid) || 0,
        size: Number(data.size) || 0,
        at: Number(data.at) || 0
    } : null;
}

async function addHeld(name, { uid, cid, size, title }) {
    const now = Date.now();
    await db.setObject(heldKey(name), {
        status: 'pending', uid: String(uid), cid: String(cid || ''), size: String(size), title, at: String(now)
    });
    await db.sortedSetAdd(HELD_KEY, now, name);
}

async function listHeld() {
    const names = await db.getSortedSetRange(HELD_KEY, 0, -1);
    return (await Promise.all(names.map(getHeld))).filter(record => record && record.status === 'pending');
}

const setHeldPost = (name, pid) => db.setObject(heldKey(name), { pid: String(pid) });

async function removeHeld(name) {
    await db.sortedSetRemove(HELD_KEY, name);
    await db.delete(heldKey(name));
}

// The record stays, so the post can keep saying that the video was not approved.
async function declineHeld(name) {
    await db.sortedSetRemove(HELD_KEY, name);
    await db.setObject(heldKey(name), { status: 'declined' });
}

async function addLog(type, entry) {
    const now = Date.now();
    const id = now + '-' + crypto.randomBytes(4).toString('hex');
    const data = { at: String(now) };
    Object.keys(entry).forEach((name) => { data[name] = String(entry[name]); });
    await db.setObject(logKey(type) + ':' + id, data);
    await db.sortedSetAdd(logKey(type), now, id);

    const extra = await db.sortedSetCard(logKey(type)) - LOG_LIMIT;
    if (extra > 0) {
        const old = await db.getSortedSetRange(logKey(type), 0, extra - 1);
        await db.sortedSetRemove(logKey(type), old);
        await db.deleteAll(old.map(item => logKey(type) + ':' + item));
    }
}

async function getLog(type, page, perPage) {
    const start = (page - 1) * perPage;
    const [ids, total] = await Promise.all([
        db.getSortedSetRevRange(logKey(type), start, start + perPage - 1),
        db.sortedSetCard(logKey(type))
    ]);
    const entries = await db.getObjects(ids.map(id => logKey(type) + ':' + id));
    return { entries: entries.filter(Boolean), total };
}

async function getSettings() {
    const settings = await db.getObject(SETTINGS_KEY) || {};
    return {
        videoExtensions: await getExtensions(),
        blockMessage: String(settings.blockMessage || '') || DEFAULT_MESSAGE,
        player: String(settings.player || 'on') === 'on',
        requests: String(settings.requests || 'on') === 'on',
        approval: String(settings.approval || 'on') === 'on'
    };
}

const setSettings = settings => db.setObject(SETTINGS_KEY, settings);

async function getExtensions() {
    const settings = await db.getObject(SETTINGS_KEY);
    const { valid } = parseExtensions(settings && settings.videoExtensions);
    return valid.length ? valid : DEFAULT_EXTENSIONS.slice();
}

async function setExtensions(extensions) {
    await db.setObject(SETTINGS_KEY, { videoExtensions: extensions.join(',') });
}

// Copies an existing config.json into the database, once. Groups that no longer
// exist are skipped: a new group with the same name must not inherit the permission.
async function importLegacyFile(groupExists, file = LEGACY_FILE) {
    const settings = await db.getObject(SETTINGS_KEY);
    if (settings && settings.legacyImported) return null;

    let raw;
    try {
        raw = await fs.promises.readFile(file, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }

    const legacy = JSON.parse(raw);
    const uids = (Array.isArray(legacy.allowedUserIds) ? legacy.allowedUserIds : []).filter(isUid);
    const names = (Array.isArray(legacy.allowedGroups) ? legacy.allowedGroups : [])
        .filter(name => typeof name === 'string' && name.trim())
        .map(name => name.trim());
    const groups = [];
    const skipped = [];
    for (const name of names) (await groupExists(name) ? groups : skipped).push(name);
    const { valid } = parseExtensions(Array.isArray(legacy.videoExtensions) ? legacy.videoExtensions : []);

    for (const uid of uids) await addUid(uid);
    for (const name of groups) await addGroup(name);
    if (valid.length) await setExtensions(valid);
    await db.setObject(SETTINGS_KEY, { legacyImported: new Date().toISOString() });
    return { users: uids.length, groups: groups.length, skipped };
}

module.exports = {
    isUid, isVideoName, parseExtensions, parseLimits, getLimits,
    getUids, hasUid, addUid, removeUid,
    getGroups, hasGroup, addGroup, removeGroup, renameGroup,
    getBlocked, isBlocked, block, unblock,
    getRequest, getRequests, addRequest, closeRequest, forgetUser,
    getHeld, addHeld, listHeld, setHeldPost, removeHeld, declineHeld,
    addLog, getLog,
    getExtensions, setExtensions, getSettings, setSettings,
    importLegacyFile
};
