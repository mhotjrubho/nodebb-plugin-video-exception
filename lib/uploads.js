'use strict';

// NodeBB has no per-user hook for upload extensions. The post upload controller
// is wrapped to know who is uploading, and the two extension lists it reads are
// adjusted only while that upload is being handled.
const { AsyncLocalStorage } = require('async_hooks');
const path = require('path');

const winston = require.main.require('winston');
const file = require.main.require('./src/file');
const helpers = require.main.require('./src/controllers/helpers');
const uploads = require.main.require('./src/controllers/uploads');
const Access = require('./access');
const Requests = require('./requests');
const Store = require('./store');

const PATCHED = Symbol.for('nodebb-plugin-video-exception.patch');
const exemption = new AsyncLocalStorage();

const extensionOf = name => path.extname(String(name || '')).toLowerCase();

function install() {
    if (file[PATCHED]) return;
    Object.defineProperty(file, PATCHED, { value: true });

    const allowedExtensions = file.allowedExtensions.bind(file);
    const blockedExtensions = file.blockedExtensions.bind(file);
    const uploadPost = uploads.uploadPost.bind(uploads);

    file.allowedExtensions = function () {
        const allowed = allowedExtensions();
        const context = exemption.getStore();
        // An empty list means that every extension is allowed. Adding to it would
        // turn it into a video-only list and block images and other files.
        return context && allowed.length ? [...new Set([...allowed, ...context.video])] : allowed;
    };

    file.blockedExtensions = function () {
        const blocked = blockedExtensions();
        const context = exemption.getStore();
        return context ? blocked.filter(extension => !context.video.includes(extension)) : blocked;
    };

    const isRestricted = (extension) => {
        const allowed = allowedExtensions();
        return (allowed.length > 0 && !allowed.includes(extension)) || blockedExtensions().includes(extension);
    };

    uploads.uploadPost = async function (req, res) {
        let context = null;
        let refusal = null;
        try {
            const video = await Store.getExtensions();
            const restricted = (Array.isArray(req.files) ? req.files : [])
                .map(item => extensionOf(item && item.name))
                .some(extension => video.includes(extension) && isRestricted(extension));
            // Uploads without a restricted video need nothing from this plugin.
            if (restricted) {
                // The composer sends the category twice when a file is dragged in.
                const cids = [].concat(req.body && req.body.cid || []).filter(Store.isUid).map(Number);
                if (await Access.canUpload(req.uid, cids)) {
                    context = { video, cid: cids[0] || '' };
                } else {
                    refusal = {
                        message: (await Store.getSettings()).blockMessage,
                        state: await Requests.getState(req.uid)
                    };
                }
            }
        } catch (error) {
            // Without a clear answer the forum's normal rules apply.
            winston.error('[video-exception] Permission check failed: ' + (error.stack || error));
        }
        if (refusal) {
            // The browser reads this header to offer a permission request.
            res.set('x-video-permission', refusal.state);
            return helpers.formatApiResponse(403, res, new Error(refusal.message));
        }
        return context ? exemption.run(context, () => uploadPost(req, res)) : uploadPost(req, res);
    };
}

// filter:uploadStored
async function logStored(data) {
    const context = exemption.getStore();
    const { uid, uploadedFile, storedFile } = data;
    if (context && context.video.includes(extensionOf(uploadedFile && uploadedFile.name))) {
        try {
            await Store.addLog('uploads', {
                uid,
                name: uploadedFile.name,
                size: Number(uploadedFile.size) || 0,
                url: storedFile.url,
                cid: context.cid
            });
        } catch (error) {
            winston.error('[video-exception] Upload was not logged: ' + (error.stack || error));
        }
    }
    return data;
}

module.exports = { install, logStored };
