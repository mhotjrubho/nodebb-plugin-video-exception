'use strict';

const notifications = require.main.require('./src/notifications');
const user = require.main.require('./src/user');
const Access = require('./access');
const Store = require('./store');

const RETRY_AFTER = 7 * 24 * 60 * 60 * 1000;
const ADMIN_PAGE = '/admin/plugins/video-exception';

// open: may ask. The other states explain why the request button is not offered.
async function getState(uid) {
    if (!(Number(uid) > 0)) return 'closed';
    const [settings, access, request] = await Promise.all([
        Store.getSettings(), Access.describe(uid), Store.getRequest(uid)
    ]);
    if (access.blocked || !settings.requests) return 'closed';
    if (request && request.status === 'pending') return 'pending';
    if (request && request.status === 'declined' && Date.now() - Number(request.at) < RETRY_AFTER) return 'declined';
    // A valid permission for other categories is not a reason to ask again.
    if (access.sources.some(source => !source.expired)) return 'category';
    return 'open';
}

function create(nid, bodyShort, path, from) {
    return notifications.create({ nid: 'video-exception:' + nid, bodyShort, path, from, importance: 5 });
}

async function notify(uid, nid, bodyShort, from, path = '/') {
    const notification = await create(nid + ':' + uid + ':' + Date.now(), bodyShort, path, from);
    if (notification) await notifications.push(notification, [uid]);
}

const plain = text => String(text).replace(/[&<>"'[\]]/g, character => '&#' + character.charCodeAt(0) + ';');

async function submit(uid, reason) {
    await Store.addRequest(uid, reason);
    const username = await user.getUserField(uid, 'username');
    // One notification per user: a repeated request replaces the previous one.
    const notification = await create('request:' + uid, plain(username) + ' מבקש הרשאה להעלות סרטונים', ADMIN_PAGE, uid);
    if (notification) await notifications.pushGroup(notification, 'administrators');
}

function notifyGranted(uid, limits, actor) {
    const until = limits.expires ? ' עד ' + new Date(limits.expires).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '';
    const where = limits.cids.length ? ', בקטגוריות מסוימות' : '';
    return notify(uid, 'granted', 'קיבלת הרשאה להעלות סרטונים בפוסטים' + until + where, actor);
}

function notifyDeclined(uid, actor) {
    return notify(uid, 'declined', 'בקשתך להעלות סרטונים לא אושרה', actor);
}

async function notifyHeld(uid, names) {
    const username = await user.getUserField(uid, 'username');
    const notification = await create('held:' + names[0],
        plain(username) + (names.length > 1 ? ' העלה ' + names.length + ' סרטונים שממתינים לאישור' : ' העלה סרטון שממתין לאישור'), ADMIN_PAGE, uid);
    if (notification) await notifications.pushGroup(notification, 'administrators');
}

function notifyVideo(record, approved, reason, actor) {
    const text = 'הסרטון ' + plain(record.title) + (approved ? ' אושר ומוצג בפורום' : ' לא אושר' + (reason ? '. הסיבה: ' + plain(reason) : ''));
    return notify(record.uid, approved ? 'video-approved' : 'video-declined', text, actor, record.pid ? '/post/' + record.pid : '/');
}

module.exports = { notifyHeld, notifyVideo, getState, submit, notifyGranted, notifyDeclined };
