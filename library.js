'use strict';

const nconf = require.main.require('nconf');
const winston = require.main.require('winston');
const categories = require.main.require('./src/categories');
const posts = require.main.require('./src/posts');
const groups = require.main.require('./src/groups');
const postCache = require.main.require('./src/posts/cache');
const routeHelpers = require.main.require('./src/routes/helpers');
const user = require.main.require('./src/user');
const Access = require('./lib/access');
const Held = require('./lib/held');
const Player = require('./lib/player');
const Requests = require('./lib/requests');
const Store = require('./lib/store');
const Uploads = require('./lib/uploads');

const MAX_QUERY = 80;
const MAX_MESSAGE = 300;
const LOG_PAGE = 25;
const USER_FIELDS = ['uid', 'username', 'userslug', 'picture'];
const plugin = module.exports;

let playerEnabled = true;

function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
}

function isSelectableGroup(name) {
    return !groups.isPrivilegeGroup(name) && !groups.ephemeralGroups.includes(name);
}

function describeLimits({ expires, cids }) {
    return [
        expires ? 'עד ' + new Date(expires).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }) : 'ללא תאריך סיום',
        cids.length ? cids.length === 1 ? 'קטגוריה אחת' : cids.length + ' קטגוריות' : 'כל הקטגוריות'
    ].join(', ');
}

async function readLimits(body) {
    const expires = body.expires ? Number(body.expires) : 0;
    if (expires && (!Number.isSafeInteger(expires) || expires <= Date.now())) fail(400, 'תאריך הסיום צריך להיות בעתיד.');
    const limits = Store.parseLimits({ expires, cids: Array.isArray(body.cids) ? body.cids.join(',') : '' });
    if (Array.isArray(body.cids) && limits.cids.length !== new Set(body.cids.map(String)).size) fail(400, 'נבחרה קטגוריה לא תקינה.');
    if (limits.cids.length && !(await categories.exists(limits.cids)).every(Boolean)) fail(400, 'אחת הקטגוריות שנבחרו לא קיימת.');
    return limits;
}

async function readUid(value) {
    if (!Store.isUid(value) || !await user.exists(Number(value))) fail(400, 'המשתמש לא נמצא.');
    return Number(value);
}

// Changing a permission must succeed even if a notification cannot be sent.
async function tryNotify(promise) {
    try {
        await promise;
    } catch (error) {
        winston.error('[video-exception] Notification failed: ' + (error.stack || error));
    }
}

async function record(actor, action, target, detail) {
    winston.info('[video-exception:audit] uid ' + actor + ' ' + action + ' ' + target + (detail ? ' (' + detail + ')' : ''));
    await Store.addLog('history', { actor, action, target, detail: detail || '' });
}

async function getUsers(uids) {
    const data = uids.length ? await user.getUsersFields(uids, USER_FIELDS) : [];
    return new Map(uids.map((uid, index) => [Number(uid), {
        uid: Number(uid),
        username: data[index] && data[index].username || 'משתמש ' + uid,
        userslug: data[index] && data[index].userslug || '',
        picture: data[index] && data[index].picture || ''
    }]));
}

plugin.init = async function () {
    // Runs before NodeBB mounts its routes, so they pick up the wrapped controller.
    Uploads.install();
    try {
        const imported = await Store.importLegacyFile(name => groups.exists(name));
        if (imported) {
            winston.info('[video-exception] Imported ' + imported.users + ' users and ' + imported.groups + ' groups from config.json');
            if (imported.skipped.length) {
                winston.warn('[video-exception] Groups that no longer exist were not imported: ' + imported.skipped.join(', '));
            }
        }
    } catch (error) {
        winston.error('[video-exception] config.json was not imported: ' + error.message);
    }
    playerEnabled = (await Store.getSettings()).player;
};

plugin.addAdminPage = async function ({ router }) {
    routeHelpers.setupAdminPageRoute(router, '/admin/plugins/video-exception', [], (req, res) => {
        res.render('admin/plugins/video-exception', { title: 'הרשאות העלאת סרטונים' });
    });
};

plugin.addAdminNavigation = function (header) {
    header.plugins = header.plugins || [];
    header.plugins.push({ route: '/plugins/video-exception', icon: 'fa-film', name: 'הרשאות סרטונים' });
    return header;
};

plugin.onUploadStored = Uploads.logStored;

plugin.parsePost = async function (data) {
    const { postData, type } = data;
    if (postData && typeof postData.content === 'string' && (!type || type === 'default')) {
        try {
            postData.content = await Player.render(postData.content, nconf.get('url'), playerEnabled);
        } catch (error) {
            winston.error('[video-exception] Post was shown without video handling: ' + (error.stack || error));
        }
    }
    return data;
};

plugin.onPostChange = async function ({ post }) {
    try {
        await Held.attachToPost(post.pid, await posts.getPostField(post.pid, 'content'));
    } catch (error) {
        winston.error('[video-exception] Video was not linked to its post: ' + (error.stack || error));
    }
};

// Permissions are stored by group name, so they have to follow the group.
plugin.onGroupRename = async function ({ old: oldName, new: newName }) {
    if (await Store.renameGroup(oldName, newName)) await record(0, 'rename-group', newName, oldName);
};

plugin.onGroupsDestroy = async function ({ groups: destroyed }) {
    for (const group of (destroyed || []).filter(Boolean)) {
        if (await Store.hasGroup(group.name)) {
            await Store.removeGroup(group.name);
            await record(0, 'delete-group', group.name);
        }
    }
};

plugin.onUserDelete = async function ({ uid }) {
    await Store.forgetUser(uid);
    await Held.removeByUser(uid);
};

plugin.addApiRoutes = async function ({ router, middleware, helpers }) {
    const adminOnly = async (req, res, next) => {
        if (await user.isAdministrator(req.uid)) return next();
        return helpers.formatApiResponse(403, res, new Error('[[error:no-privileges]]'));
    };

    const route = (method, path, handler, guards = [adminOnly]) => {
        routeHelpers.setupApiRoute(router, method, '/video-exception' + path, [middleware.ensureLoggedIn, ...guards], async (req, res) => {
            try {
                return helpers.formatApiResponse(200, res, await handler(req));
            } catch (error) {
                if (error.status) return helpers.formatApiResponse(error.status, res, error);
                winston.error('[video-exception] ' + (error.stack || error));
                return helpers.formatApiResponse(500, res, new Error('אירעה שגיאה פנימית. הפרטים נרשמו ביומן השרת.'));
            }
        });
    };

    route('get', '/config', async () => {
        const [uids, names, blocked, requests, held, settings, tree] = await Promise.all([
            Store.getUids(), Store.getGroups(), Store.getBlocked(), Store.getRequests(), Store.listHeld(), Store.getSettings(),
            categories.buildForSelectAll(['cid', 'name', 'level', 'disabled'])
        ]);
        const [users, groupsData, userLimits, groupLimits] = await Promise.all([
            getUsers([...new Set([...uids, ...blocked, ...requests.map(item => item.uid), ...held.map(item => item.uid)])]),
            names.length ? groups.getGroupsFields(names, ['name', 'displayName', 'slug', 'memberCount']) : [],
            Promise.all(uids.map(uid => Store.getLimits('user', uid))),
            Promise.all(names.map(name => Store.getLimits('group', name)))
        ]);
        return {
            users: uids.map((uid, index) => ({ ...users.get(uid), ...userLimits[index] })),
            groups: names.map((name, index) => {
                const data = groupsData[index];
                const exists = Boolean(data && data.name);
                return {
                    name,
                    exists,
                    displayName: exists && data.displayName || name,
                    slug: exists && data.slug || '',
                    memberCount: exists ? Number(data.memberCount) || 0 : 0,
                    ...groupLimits[index]
                };
            }),
            blocked: blocked.map(uid => users.get(uid)),
            requests: requests.map(item => ({ ...item, ...users.get(item.uid) })),
            held: held.map(item => ({ ...item, user: users.get(item.uid) })),
            settings,
            categories: tree.filter(item => Number(item.cid) > 0 && !item.disabled)
                .map(item => ({ cid: Number(item.cid), name: item.name, level: String(item.level || '') }))
        };
    });

    // Users are returned with their current status, so the search is also the way to check a user.
    route('get', '/search', async (req) => {
        const query = String(req.query.query || '').trim();
        if (query.length > MAX_QUERY) fail(400, 'מונח החיפוש ארוך מדי.');
        if (query.length < 2) return { users: [], groups: [] };
        const [found, matches, allowed] = await Promise.all([
            user.search({ query, uid: req.uid, searchBy: 'username', paginate: false, hardCap: 100 }),
            groups.search(query, { sort: 'alpha', hideEphemeralGroups: true, filterHidden: false }),
            Store.getGroups()
        ]);
        const uids = found.users.filter(item => item && Number(item.uid) > 0).slice(0, 8).map(item => Number(item.uid));
        const [users, access] = await Promise.all([getUsers(uids), Promise.all(uids.map(Access.describe))]);
        return {
            users: uids.map((uid, index) => ({ ...users.get(uid), access: access[index] })),
            groups: matches
                .filter(group => group && group.name && !Number(group.system) && isSelectableGroup(group.name))
                .slice(0, 8)
                .map(group => ({
                    name: group.name,
                    displayName: group.displayName || group.name,
                    slug: group.slug || '',
                    memberCount: Number(group.memberCount) || 0,
                    granted: allowed.includes(group.name)
                }))
        };
    });

    route('put', '/users/:uid', async (req) => {
        const uid = await readUid(req.params.uid);
        const limits = await readLimits(req.body);
        const existed = await Store.hasUid(uid);
        const pending = await Store.getRequest(uid);
        await Store.addUid(uid, limits);
        if (pending) await Store.closeRequest(uid);
        await record(req.uid, existed ? 'update-user' : pending && pending.status === 'pending' ? 'approve-user' : 'grant-user', uid, describeLimits(limits));
        if (!existed && !await Store.isBlocked(uid)) await tryNotify(Requests.notifyGranted(uid, limits, req.uid));
        return {};
    });

    route('delete', '/users/:uid', async (req) => {
        if (!await Store.hasUid(req.params.uid)) fail(404, 'המשתמש לא נמצא ברשימת המורשים.');
        await Store.removeUid(req.params.uid);
        await record(req.uid, 'remove-user', req.params.uid);
        return {};
    });

    route('put', '/groups/:name', async (req) => {
        const { name } = req.params;
        const data = isSelectableGroup(name) && await groups.exists(name) &&
            await groups.getGroupFields(name, ['name', 'system']);
        if (!data || Number(data.system)) fail(400, 'הקבוצה לא נמצאה, או שהיא קבוצת מערכת שאינה נתמכת.');
        const limits = await readLimits(req.body);
        const existed = await Store.hasGroup(name);
        await Store.addGroup(name, limits);
        await record(req.uid, existed ? 'update-group' : 'grant-group', name, describeLimits(limits));
        return {};
    });

    route('delete', '/groups/:name', async (req) => {
        if (!await Store.hasGroup(req.params.name)) fail(404, 'הקבוצה לא נמצאה ברשימת המורשות.');
        await Store.removeGroup(req.params.name);
        await record(req.uid, 'remove-group', req.params.name);
        return {};
    });

    route('put', '/blocked/:uid', async (req) => {
        const uid = await readUid(req.params.uid);
        await Store.block(uid);
        await Store.closeRequest(uid);
        await record(req.uid, 'block-user', uid);
        return {};
    });

    route('delete', '/blocked/:uid', async (req) => {
        if (!await Store.isBlocked(req.params.uid)) fail(404, 'המשתמש לא נמצא ברשימת החסומים.');
        await Store.unblock(req.params.uid);
        await record(req.uid, 'unblock-user', req.params.uid);
        return {};
    });

    route('delete', '/requests/:uid', async (req) => {
        const request = Store.isUid(req.params.uid) && await Store.getRequest(req.params.uid);
        if (!request || request.status !== 'pending') fail(404, 'הבקשה כבר טופלה.');
        await Store.closeRequest(req.params.uid, true);
        await record(req.uid, 'decline-user', req.params.uid);
        await tryNotify(Requests.notifyDeclined(Number(req.params.uid), req.uid));
        return {};
    });

    // The only way to watch a video before it is approved.
    routeHelpers.setupApiRoute(router, 'get', '/video-exception/held/:name/file', [middleware.ensureLoggedIn, adminOnly], async (req, res) => {
        const record = await Store.getHeld(req.params.name);
        if (!record || record.status !== 'pending') {
            return helpers.formatApiResponse(404, res, new Error('הסרטון כבר טופל.'));
        }
        res.set({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox' });
        await new Promise((resolve, reject) => {
            res.sendFile(record.name, { root: Held.heldFolder(), cacheControl: false }, (error) => {
                // Players close the connection whenever they have enough data.
                if (!error || res.headersSent) return resolve();
                if (error.status !== 404) return reject(error);
                resolve(helpers.formatApiResponse(404, res, new Error('קובץ הסרטון לא נמצא בשרת.')));
            });
        });
    });

    route('put', '/held/:name', async (req) => {
        const video = await Held.approve(req.params.name);
        if (!video) fail(404, 'הסרטון כבר טופל, או שהקובץ לא נמצא בשרת.');
        const username = await user.getUserField(video.uid, 'username');
        await record(req.uid, 'approve-video', video.title, 'הועלה על ידי ' + username);
        await Store.addLog('uploads', {
            uid: video.uid,
            name: video.title,
            size: video.size,
            url: nconf.get('relative_path') + '/assets/uploads/files/' + video.name,
            cid: video.cid || ''
        });
        await tryNotify(Requests.notifyVideo(video, true, '', req.uid));
        return {};
    });

    route('delete', '/held/:name', async (req) => {
        const reason = String(req.body && req.body.reason || '').trim();
        if (reason.length > MAX_MESSAGE) fail(400, 'הסיבה ארוכה מדי. אפשר עד ' + MAX_MESSAGE + ' תווים.');
        const video = await Held.decline(req.params.name);
        if (!video) fail(404, 'הסרטון כבר טופל.');
        await record(req.uid, 'decline-video', video.title, 'הועלה על ידי ' + await user.getUserField(video.uid, 'username'));
        await tryNotify(Requests.notifyVideo(video, false, reason, req.uid));
        return {};
    });

    route('get', '/log', async (req) => {
        const type = req.query.type === 'history' ? 'history' : 'uploads';
        const page = Math.max(1, Math.min(1000, Number.parseInt(req.query.page, 10) || 1));
        const { entries, total } = await Store.getLog(type, page, LOG_PAGE);
        const uids = entries.flatMap(entry => [
            entry.uid, entry.actor, String(entry.action || '').endsWith('-user') ? entry.target : 0
        ]).filter(Store.isUid).map(Number);
        const cids = [...new Set(entries.map(entry => entry.cid).filter(Store.isUid).map(Number))];
        const [users, categoryData] = await Promise.all([
            getUsers([...new Set(uids)]),
            cids.length ? categories.getCategoriesFields(cids, ['cid', 'name']) : []
        ]);
        const names = new Map(categoryData.filter(Boolean).map(item => [Number(item.cid), item.name]));
        return {
            page,
            pages: Math.max(1, Math.ceil(total / LOG_PAGE)),
            total,
            entries: entries.map(entry => type === 'uploads' ? {
                at: Number(entry.at),
                user: users.get(Number(entry.uid)),
                name: entry.name,
                size: Number(entry.size) || 0,
                url: entry.url,
                category: names.get(Number(entry.cid)) || ''
            } : {
                at: Number(entry.at),
                actor: users.get(Number(entry.actor)) || null,
                action: entry.action,
                target: String(entry.action).endsWith('-user') ? users.get(Number(entry.target)) || null : null,
                name: String(entry.target || ''),
                detail: String(entry.detail || '')
            })
        };
    });

    route('put', '/settings', async (req) => {
        const { body } = req;
        const changed = [];
        const next = {};
        if (body.videoExtensions !== undefined) {
            const { valid, invalid } = Store.parseExtensions(body.videoExtensions);
            if (invalid.length) fail(400, 'סיומות שאינן נתמכות: ' + invalid.join(', '));
            if (!valid.length) fail(400, 'חייבת להישאר לפחות סיומת אחת.');
            next.videoExtensions = valid.join(',');
            changed.push('סיומות: ' + valid.join(' '));
        }
        if (body.blockMessage !== undefined) {
            const message = String(body.blockMessage).trim();
            if (message.length > MAX_MESSAGE) fail(400, 'ההודעה ארוכה מדי. אפשר עד ' + MAX_MESSAGE + ' תווים.');
            next.blockMessage = message;
            changed.push('הודעת חסימה');
        }
        if (typeof body.player === 'boolean') {
            next.player = body.player ? 'on' : 'off';
            changed.push('נגן: ' + (body.player ? 'פעיל' : 'כבוי'));
        }
        if (typeof body.requests === 'boolean') {
            next.requests = body.requests ? 'on' : 'off';
            changed.push('בקשות: ' + (body.requests ? 'פעיל' : 'כבוי'));
        }
        if (typeof body.approval === 'boolean') {
            next.approval = body.approval ? 'on' : 'off';
            changed.push('אישור סרטונים: ' + (body.approval ? 'פעיל' : 'כבוי'));
        }
        if (!changed.length) fail(400, 'לא נשלחה הגדרה לשינוי.');
        await Store.setSettings(next);
        if (next.player) {
            playerEnabled = body.player;
            postCache.reset();
        }
        await record(req.uid, 'settings', '', changed.join(', '));
        return { settings: await Store.getSettings() };
    });

    // The only route that is open to regular users.
    route('post', '/request', async (req) => {
        const state = await Requests.getState(req.uid);
        if (state === 'pending') fail(400, 'הבקשה שלך כבר נשלחה וממתינה לטיפול.');
        if (state !== 'open') fail(403, 'אי אפשר לשלוח בקשה כרגע.');
        const reason = String(req.body.reason || '').trim();
        if (reason.length > MAX_MESSAGE) fail(400, 'ההסבר ארוך מדי. אפשר עד ' + MAX_MESSAGE + ' תווים.');
        await Requests.submit(req.uid, reason);
        return {};
    }, []);
};
