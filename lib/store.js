'use strict';

// Permissions live in the forum database. Versions up to 1.2.0 kept them in
// config.json inside the plugin folder, which npm replaces on every update.
const fs = require('fs');
const path = require('path');

const db = require.main.require('./src/database');

const PREFIX = 'nodebb-plugin-video-exception:v1';
const USERS_KEY = PREFIX + ':users';
const GROUPS_KEY = PREFIX + ':groups';
const SETTINGS_KEY = PREFIX + ':settings';
const LEGACY_FILE = path.join(__dirname, '..', 'config.json');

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

async function getUids() {
    return (await db.getSetMembers(USERS_KEY)).filter(isUid).map(Number).sort((a, b) => a - b);
}

async function getGroups() {
    return (await db.getSetMembers(GROUPS_KEY)).map(String).sort();
}

const hasUid = uid => db.isSetMember(USERS_KEY, String(uid));
const addUid = uid => db.setAdd(USERS_KEY, String(uid));
const removeUid = uid => db.setRemove(USERS_KEY, String(uid));
const hasGroup = name => db.isSetMember(GROUPS_KEY, name);
const addGroup = name => db.setAdd(GROUPS_KEY, name);
const removeGroup = name => db.setRemove(GROUPS_KEY, name);

async function renameGroup(oldName, newName) {
    if (!await hasGroup(oldName)) return false;
    await addGroup(newName);
    await removeGroup(oldName);
    return true;
}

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
    parseExtensions,
    getUids, hasUid, addUid, removeUid,
    getGroups, hasGroup, addGroup, removeGroup, renameGroup,
    getExtensions, setExtensions,
    importLegacyFile
};
