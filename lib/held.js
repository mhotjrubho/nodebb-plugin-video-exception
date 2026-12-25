'use strict';

// Videos that wait for an administrator. They are kept outside the public uploads
// folder and move to the address that is already in the post once approved.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const nconf = require.main.require('nconf');
const file = require.main.require('./src/file');
const postCache = require.main.require('./src/posts/cache');
const posts = require.main.require('./src/posts');
const slugify = require.main.require('./src/slugify');
const user = require.main.require('./src/user');
const Store = require('./store');

const MAX_PENDING = 5;

const heldFolder = () => path.join(nconf.get('base_dir'), 'video-exception-held');
const publicPath = name => path.join(nconf.get('upload_path'), 'files', name);
const heldPath = name => path.join(heldFolder(), name);

// Stands in for file.saveFileToLocal while a video is uploaded for approval.
async function save({ uid, cid }, filename, tempPath, originalName) {
    const clean = file.stripResized(filename.split('.').map(part => slugify(part)).join('.'));
    // The random part makes the name unique and the future address impossible to guess.
    const name = clean.replace(/^(\d+)-/, '$1-' + crypto.randomBytes(6).toString('hex') + '-');
    if (path.basename(name) !== name || !/^\d+-[0-9a-f]{12}-/.test(name)) throw new Error('[[error:invalid-path]]');

    await fs.promises.mkdir(heldFolder(), { recursive: true, mode: 0o700 });
    await fs.promises.copyFile(tempPath, heldPath(name), fs.constants.COPYFILE_EXCL);
    const { size } = await fs.promises.stat(heldPath(name));
    const title = String(originalName || name).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 255);
    await Store.addHeld(name, { uid, cid, size, title });
    return { url: '/assets/uploads/files/' + name, path: heldPath(name), name };
}

async function move(from, to) {
    try {
        await fs.promises.rename(from, to);
    } catch (error) {
        if (error.code !== 'EXDEV') throw error;
        // The uploads folder is on another disk. The final name appears only when the copy is complete.
        const partial = heldPath(path.basename(to) + '.moving');
        await fs.promises.rename(from, partial);
        await fs.promises.copyFile(partial, to, fs.constants.COPYFILE_EXCL);
        await fs.promises.unlink(partial);
    }
}

// Returns the record, or null when another administrator was faster.
async function approve(name) {
    const record = await Store.getHeld(name);
    if (!record || record.status !== 'pending') return null;
    try {
        await fs.promises.mkdir(path.dirname(publicPath(name)), { recursive: true });
        await move(heldPath(name), publicPath(name));
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
    await Store.removeHeld(name);
    postCache.reset();
    // NodeBB skipped these steps because the file did not exist yet.
    await user.associateUpload(record.uid, 'files/' + name);
    if (record.pid && await posts.exists(record.pid)) await posts.uploads.sync(record.pid);
    return record;
}

async function decline(name) {
    const record = await Store.getHeld(name);
    if (!record || record.status !== 'pending') return null;
    await Store.declineHeld(name);
    await fs.promises.rm(heldPath(name), { force: true });
    postCache.reset();
    return record;
}

async function removeByUser(uid) {
    const records = (await Store.listHeld()).filter(record => record.uid === Number(uid));
    for (const record of records) await decline(record.name);
}

async function hasRoom(uid, count) {
    return (await Store.listHeld()).filter(record => record.uid === Number(uid)).length + count <= MAX_PENDING;
}

// Remembers which post shows the video, for the link in the admin page and the approval.
async function attachToPost(pid, content) {
    const names = [...String(content || '').matchAll(/\/assets\/uploads\/files\/([^\s")@?#]+)/g)].map((match) => {
        try {
            return decodeURIComponent(match[1]);
        } catch {
            return match[1];
        }
    });
    for (const name of new Set(names)) {
        const record = await Store.getHeld(name);
        if (record && record.status === 'pending' && !record.pid) await Store.setHeldPost(name, pid);
    }
}

module.exports = { MAX_PENDING, heldFolder, save, approve, decline, removeByUser, hasRoom, attachToPost };
