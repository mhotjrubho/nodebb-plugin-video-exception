'use strict';

const groups = require.main.require('./src/groups');
const Store = require('./store');

// Everything that decides whether a user may upload videos, with the reasons.
// The uploads and the admin page both use it, so they can never disagree.
async function describe(uid) {
    const result = { blocked: false, sources: [] };
    if (!(Number(uid) > 0)) return result;

    const [blocked, personal, names] = await Promise.all([
        Store.isBlocked(uid), Store.hasUid(uid), Store.getGroups()
    ]);
    result.blocked = Boolean(blocked);
    if (personal) result.sources.push({ kind: 'user', ...await Store.getLimits('user', uid) });
    if (names.length) {
        const member = await groups.isMemberOfGroups(uid, names);
        const joined = names.filter((name, index) => member[index]);
        const limits = await Promise.all(joined.map(name => Store.getLimits('group', name)));
        joined.forEach((name, index) => result.sources.push({ kind: 'group', name, ...limits[index] }));
    }
    const now = Date.now();
    result.sources.forEach((source) => { source.expired = Boolean(source.expires && source.expires <= now); });
    return result;
}

// cids are the categories named by the upload request.
async function canUpload(uid, cids) {
    const { blocked, sources } = await describe(uid);
    return !blocked && sources.some(source => !source.expired && (
        !source.cids.length || (cids.length > 0 && cids.every(cid => source.cids.includes(Number(cid))))
    ));
}

module.exports = { describe, canUpload };
