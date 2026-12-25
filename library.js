'use strict';

const winston = require.main.require('winston');
const user = require.main.require('./src/user');
const groups = require.main.require('./src/groups');
const routeHelpers = require.main.require('./src/routes/helpers');
const Store = require('./lib/store');
const Uploads = require('./lib/uploads');

const MAX_QUERY = 80;
const plugin = module.exports;

function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
}

function audit(req, message) {
    winston.info('[video-exception:audit] uid ' + req.uid + ' ' + message);
}

function isSelectableGroup(name) {
    return !groups.isPrivilegeGroup(name) && !groups.ephemeralGroups.includes(name);
}

function readQuery(req) {
    const query = String(req.query.query || '').trim();
    if (query.length > MAX_QUERY) fail(400, 'מונח החיפוש ארוך מדי.');
    return query;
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
};

plugin.addAdminPage = async function ({ router }) {
    routeHelpers.setupAdminPageRoute(router, '/admin/plugins/video-exception', [], (req, res) => {
        res.render('admin/plugins/video-exception', { title: 'הרשאות העלאת סרטונים' });
    });
};

plugin.addAdminNavigation = function (header) {
    header.plugins = header.plugins || [];
    header.plugins.push({
        route: '/plugins/video-exception',
        icon: 'fa-film',
        name: 'הרשאות סרטונים'
    });
    return header;
};

// Permissions are stored by group name, so they have to follow the group.
plugin.onGroupRename = async function ({ old: oldName, new: newName }) {
    if (await Store.renameGroup(oldName, newName)) {
        winston.info('[video-exception] Permission moved from group "' + oldName + '" to "' + newName + '"');
    }
};

plugin.onGroupsDestroy = async function ({ groups: destroyed }) {
    await Promise.all((destroyed || []).filter(Boolean).map(group => Store.removeGroup(group.name)));
};

plugin.onUserDelete = async function ({ uid }) {
    await Store.removeUid(uid);
};

plugin.addApiRoutes = async function ({ router, middleware, helpers }) {
    const adminOnly = async (req, res, next) => {
        if (await user.isAdministrator(req.uid)) return next();
        return helpers.formatApiResponse(403, res, new Error('[[error:no-privileges]]'));
    };

    const route = (method, path, handler) => {
        routeHelpers.setupApiRoute(router, method, '/video-exception' + path, [middleware.ensureLoggedIn, adminOnly], async (req, res) => {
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
        const [uids, names, videoExtensions] = await Promise.all([
            Store.getUids(), Store.getGroups(), Store.getExtensions()
        ]);
        const [users, groupsData] = await Promise.all([
            uids.length ? user.getUsersFields(uids, ['uid', 'username', 'picture']) : [],
            names.length ? groups.getGroupsFields(names, ['name', 'displayName', 'memberCount']) : []
        ]);
        return {
            users: uids.map((uid, index) => ({
                uid,
                username: users[index] && users[index].username || 'משתמש ' + uid,
                picture: users[index] && users[index].picture || ''
            })),
            groups: names.map((name, index) => {
                const data = groupsData[index];
                const exists = Boolean(data && data.name);
                return {
                    name,
                    displayName: exists && data.displayName || name,
                    memberCount: exists ? Number(data.memberCount) || 0 : 0,
                    exists
                };
            }),
            videoExtensions
        };
    });

    route('get', '/users/search', async (req) => {
        const query = readQuery(req);
        if (query.length < 2) return { users: [] };
        const [result, allowed] = await Promise.all([
            user.search({ query, uid: req.uid, searchBy: 'username', paginate: false, hardCap: 100 }),
            Store.getUids()
        ]);
        return {
            users: result.users
                .filter(item => item && Number(item.uid) > 0 && !allowed.includes(Number(item.uid)))
                .slice(0, 15)
                .map(item => ({ uid: Number(item.uid), username: item.username, picture: item.picture || '' }))
        };
    });

    route('get', '/groups/search', async (req) => {
        const query = readQuery(req);
        if (!query) return { groups: [] };
        const [matches, allowed] = await Promise.all([
            groups.search(query, { sort: 'alpha', hideEphemeralGroups: true, filterHidden: false }),
            Store.getGroups()
        ]);
        return {
            groups: matches
                .filter(group => group && group.name && !Number(group.system))
                .filter(group => isSelectableGroup(group.name) && !allowed.includes(group.name))
                .slice(0, 15)
                .map(group => ({
                    name: group.name,
                    displayName: group.displayName || group.name,
                    memberCount: Number(group.memberCount) || 0
                }))
        };
    });

    route('post', '/users', async (req) => {
        const uid = Number(req.body.uid);
        if (!Number.isSafeInteger(uid) || uid < 1 || !await user.exists(uid)) {
            fail(400, 'יש לבחור משתמש מתוך תוצאות החיפוש.');
        }
        await Store.addUid(uid);
        audit(req, 'allowed video uploads for user ' + uid);
        return { uid, username: await user.getUserField(uid, 'username') };
    });

    route('delete', '/users/:uid', async (req) => {
        if (!await Store.hasUid(req.params.uid)) fail(404, 'המשתמש לא נמצא ברשימת המורשים.');
        await Store.removeUid(req.params.uid);
        audit(req, 'removed video uploads from user ' + req.params.uid);
        return {};
    });

    route('post', '/groups', async (req) => {
        const name = String(req.body.name || '').trim();
        const data = name && isSelectableGroup(name) && await groups.exists(name) &&
            await groups.getGroupFields(name, ['name', 'displayName', 'system']);
        if (!data || Number(data.system)) fail(400, 'יש לבחור קבוצה מתוך תוצאות החיפוש. קבוצות מערכת אינן נתמכות.');
        await Store.addGroup(name);
        audit(req, 'allowed video uploads for group "' + name + '"');
        return { name, displayName: data.displayName || name };
    });

    route('delete', '/groups/:name', async (req) => {
        if (!await Store.hasGroup(req.params.name)) fail(404, 'הקבוצה לא נמצאה ברשימת המורשות.');
        await Store.removeGroup(req.params.name);
        audit(req, 'removed video uploads from group "' + req.params.name + '"');
        return {};
    });

    route('put', '/extensions', async (req) => {
        const { valid, invalid } = Store.parseExtensions(req.body.extensions);
        if (invalid.length) fail(400, 'סיומות שאינן נתמכות: ' + invalid.join(', '));
        if (!valid.length) fail(400, 'יש להזין לפחות סיומת אחת.');
        await Store.setExtensions(valid);
        audit(req, 'set video extensions to ' + valid.join(', '));
        return { videoExtensions: valid };
    });
};
