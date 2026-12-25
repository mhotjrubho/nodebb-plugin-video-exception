'use strict';

// NodeBB has no per-user hook for upload extensions. The post upload controller
// is wrapped to know who is uploading, and the two extension lists it reads are
// adjusted only while that upload is being handled.
const { AsyncLocalStorage } = require('async_hooks');
const path = require('path');

const winston = require.main.require('winston');
const file = require.main.require('./src/file');
const plugins = require.main.require('./src/plugins');
const user = require.main.require('./src/user');
const helpers = require.main.require('./src/controllers/helpers');
const uploads = require.main.require('./src/controllers/uploads');
const Access = require('./access');
const Held = require('./held');
const Requests = require('./requests');
const Store = require('./store');

const PATCHED = Symbol.for('nodebb-plugin-video-exception.patch');
const exemption = new AsyncLocalStorage();

const typeFromFile = (filePath) => {
    const { fileTypeFromFile } = require.main.require('file-type');
    return fileTypeFromFile(filePath);
};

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

    // While a video is uploaded for approval, it is stored outside the public folder.
    const saveFileToLocal = file.saveFileToLocal.bind(file);
    file.saveFileToLocal = async function (filename, folder, tempPath, ...rest) {
        const context = exemption.getStore();
        if (!context || !context.hold) return saveFileToLocal(filename, folder, tempPath, ...rest);
        if (context.video.includes(extensionOf(filename))) {
            const original = context.files.find(item => item.path === tempPath);
            const saved = await Held.save(context, filename, tempPath, original && original.name);
            context.held.push(saved.name);
            return saved;
        }
        // The video extensions are open for this request, so a video that is
        // named like another file has to be stopped here.
        const type = await typeFromFile(tempPath);
        if (type && context.video.includes('.' + type.ext)) throw new Error('[[error:blocked-file-type, .' + type.ext + ']]');
        return saveFileToLocal(filename, folder, tempPath, ...rest);
    };

    // NodeBB registers only files that exist in the public folder. A held video is registered when approved.
    const associateUpload = user.associateUpload.bind(user);
    user.associateUpload = async function (uid, relativePath) {
        const context = exemption.getStore();
        if (context && context.hold && context.held.includes(path.basename(String(relativePath)))) return;
        return associateUpload(uid, relativePath);
    };

    // Storage plugins save files by themselves, so a video cannot be held back from them.
    const canHold = () => !plugins.hooks.hasListeners('filter:uploadFile');

    const isRestricted = (extension) => {
        const allowed = allowedExtensions();
        return (allowed.length > 0 && !allowed.includes(extension)) || blockedExtensions().includes(extension);
    };

    uploads.uploadPost = async function (req, res) {
        let context = null;
        let refusal = null;
        try {
            const video = await Store.getExtensions();
            const files = Array.isArray(req.files) ? req.files : [];
            const count = files.map(item => extensionOf(item && item.name))
                .filter(extension => video.includes(extension) && isRestricted(extension)).length;
            // Uploads without a restricted video need nothing from this plugin.
            if (count) {
                // The composer sends the category twice when a file is dragged in.
                const cids = [].concat(req.body && req.body.cid || []).filter(Store.isUid).map(Number);
                context = { video, cid: cids[0] || '', uid: req.uid };
                if (!await Access.canUpload(req.uid, cids)) {
                    const [settings, access, state] = await Promise.all([
                        Store.getSettings(), Access.describe(req.uid), Requests.getState(req.uid)
                    ]);
                    const mayHold = settings.approval && req.uid > 0 && !access.blocked && canHold();
                    if (mayHold && await Held.hasRoom(req.uid, count)) {
                        Object.assign(context, { hold: true, held: [], files });
                        res.set('x-video-request', state);
                    } else {
                        context = null;
                        refusal = mayHold ? {
                            message: 'אפשר להמתין לאישור של עד ' + Held.MAX_PENDING + ' סרטונים בו־זמנית.', state: 'closed'
                        } : { message: settings.blockMessage, state };
                    }
                }
            }
        } catch (error) {
            // Without a clear answer the forum's normal rules apply.
            context = null;
            refusal = null;
            winston.error('[video-exception] Permission check failed: ' + (error.stack || error));
        }
        if (refusal) {
            // The browser reads this header to offer a permission request.
            res.set('x-video-permission', refusal.state);
            return helpers.formatApiResponse(403, res, new Error(refusal.message));
        }
        if (!context) return uploadPost(req, res);
        if (context.hold) res.set('x-video-permission', 'held');
        const result = await exemption.run(context, () => uploadPost(req, res));
        if (context.hold && context.held.length) {
            Requests.notifyHeld(req.uid, context.held).catch(error => winston.error('[video-exception] Notification failed: ' + (error.stack || error)));
        }
        return result;
    };
}

// filter:uploadStored
async function logStored(data) {
    const context = exemption.getStore();
    const { uid, uploadedFile, storedFile } = data;
    if (context && !context.hold && context.video.includes(extensionOf(uploadedFile && uploadedFile.name))) {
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
