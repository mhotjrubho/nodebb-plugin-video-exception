'use strict';

// NodeBB has no per-user hook for upload extensions. The post upload controller
// is wrapped to know who is uploading, and the two extension lists it reads are
// adjusted only while that upload is being handled.
const { AsyncLocalStorage } = require('async_hooks');

const winston = require.main.require('winston');
const file = require.main.require('./src/file');
const groups = require.main.require('./src/groups');
const uploads = require.main.require('./src/controllers/uploads');
const Store = require('./store');

const PATCHED = Symbol.for('nodebb-plugin-video-exception.patch');
const exemption = new AsyncLocalStorage();

async function isExempt(uid) {
    if (!(Number(uid) > 0)) return false;
    if (await Store.hasUid(uid)) return true;
    const names = await Store.getGroups();
    return names.length > 0 && (await groups.isMemberOfGroups(uid, names)).some(Boolean);
}

function install() {
    if (file[PATCHED]) return;
    Object.defineProperty(file, PATCHED, { value: true });

    const allowedExtensions = file.allowedExtensions.bind(file);
    const blockedExtensions = file.blockedExtensions.bind(file);
    const uploadPost = uploads.uploadPost.bind(uploads);

    file.allowedExtensions = function () {
        const allowed = allowedExtensions();
        const video = exemption.getStore();
        // An empty list means that every extension is allowed. Adding to it would
        // turn it into a video-only list and block images and other files.
        return video && allowed.length ? [...new Set([...allowed, ...video])] : allowed;
    };

    file.blockedExtensions = function () {
        const blocked = blockedExtensions();
        const video = exemption.getStore();
        return video ? blocked.filter(extension => !video.includes(extension)) : blocked;
    };

    uploads.uploadPost = async function (req, res) {
        let video = null;
        try {
            if (await isExempt(req.uid)) video = await Store.getExtensions();
        } catch (error) {
            // Without a clear answer the forum's normal rules apply.
            winston.error('[video-exception] Permission check failed: ' + (error.stack || error));
        }
        return video ? exemption.run(video, () => uploadPost(req, res)) : uploadPost(req, res);
    };
}

module.exports = { install, isExempt };
