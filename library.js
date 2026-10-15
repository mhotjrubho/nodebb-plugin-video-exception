'use strict';

const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');

const CONFIG_PATH = path.join(__dirname, 'config.json');
const REQUEST_CONTEXT = new AsyncLocalStorage();
const PATCH_MARKER = Symbol.for('nodebb-plugin-video-exception.patch.v1');

const DEFAULT_VIDEO_EXTENSIONS = [
  '.mp4', '.m4v', '.mkv', '.avi', '.mov', '.wmv', '.webm',
  '.flv', '.mpg', '.mpeg', '.3gp', '.3g2', '.ogv',
];

// Explicitly allow known video suffixes only. A typo such as ".php" must not
// turn this video-only exception into a general file-extension bypass.
const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  ...DEFAULT_VIDEO_EXTENSIONS,
  '.m1v', '.m2v', '.m2p', '.m2t', '.m2ts', '.mts', '.3gpp', '.3gpp2',
  '.vob', '.ts', '.rm', '.rmvb', '.asf', '.divx', '.xvid', '.f4v',
  '.qt', '.dv', '.mxf', '.wtv', '.mod', '.tod', '.amv', '.evo',
  '.dvr-ms', '.nsv', '.nut', '.roq', '.viv', '.yuv', '.y4m', '.mjpeg',
  '.mjpg', '.fli', '.flc', '.h264', '.h265', '.264', '.265',
]);

let cachedConfig = null;
let cachedMtimeMs = -1;
let loggedConfigError = false;

function safeDefaultConfig() {
  return {
    allowedUserIds: [],
    allowedGroups: [],
    videoExtensions: DEFAULT_VIDEO_EXTENSIONS.slice(),
  };
}

function normalizeExtensions(value) {
  if (!Array.isArray(value)) {
    return DEFAULT_VIDEO_EXTENSIONS.slice();
  }

  const extensions = value
    .filter(item => typeof item === 'string')
    .map((item) => {
      let ext = item.trim().toLowerCase();
      if (ext && !ext.startsWith('.')) {
        ext = `.${ext}`;
      }
      return ext;
    })
    .filter(ext => /^\.[a-z0-9]{1,12}$/.test(ext) && SUPPORTED_VIDEO_EXTENSIONS.has(ext));

  return [...new Set(extensions)];
}

function loadConfig() {
  let stat;
  try {
    stat = fs.statSync(CONFIG_PATH);
  } catch (err) {
    if (!loggedConfigError) {
      console.error(`[video-exception] Cannot read ${CONFIG_PATH}; no users will be exempted.`, err.message);
      loggedConfigError = true;
    }
    cachedConfig = safeDefaultConfig();
    cachedConfig.allowedUserIds = [];
    cachedMtimeMs = -1;
    return cachedConfig;
  }

  if (cachedConfig && stat.mtimeMs === cachedMtimeMs) {
    return cachedConfig;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const allowedUserIds = Array.isArray(parsed.allowedUserIds)
      ? [...new Set(parsed.allowedUserIds
        .map(value => Number(value))
        .filter(value => Number.isSafeInteger(value) && value > 0))]
      : [];

    const allowedGroups = Array.isArray(parsed.allowedGroups)
      ? [...new Set(parsed.allowedGroups
        .filter(value => typeof value === 'string')
        .map(value => value.trim())
        .filter(value => value.length > 0 && value.length <= 80))]
      : [];

    cachedConfig = {
      allowedUserIds,
      allowedGroups,
      videoExtensions: normalizeExtensions(parsed.videoExtensions),
    };
    cachedMtimeMs = stat.mtimeMs;
    loggedConfigError = false;
  } catch (err) {
    // Fail closed: a malformed config must never grant exceptions to anyone.
    cachedConfig = safeDefaultConfig();
    cachedConfig.allowedUserIds = [];
    cachedMtimeMs = stat.mtimeMs;
    if (!loggedConfigError) {
      console.error(`[video-exception] Invalid config.json; no users will be exempted. ${err.message}`);
      loggedConfigError = true;
    }
  }

  return cachedConfig;
}

function isTargetUploadRequest(req) {
  if (!req || req.method !== 'POST') {
    return false;
  }

  const url = String(req.originalUrl || req.url || '').split('?')[0];
  // Only the regular post-composer upload route is exempted.
  // This intentionally excludes avatars, cover photos, topic thumbnails, and ACP uploads.
  return /(?:^|\/)api\/post\/upload\/?$/.test(url);
}

function isExemptUserInCurrentRequest() {
  const context = REQUEST_CONTEXT.getStore();
  if (!context || !context.req || !context.isTargetUpload) {
    return false;
  }

  const uid = Number(context.req.uid);
  if (!Number.isSafeInteger(uid) || uid < 1) {
    return false;
  }

  const config = loadConfig();
  if (config.allowedUserIds.includes(uid)) {
    return true;
  }

  const userGroupNames = Array.isArray(context.userGroupNames) ? context.userGroupNames : [];
  return config.allowedGroups.some(name => userGroupNames.includes(name));
}

function installExtensionOverrides() {
  // Load NodeBB's own file module so the controller sees the same exported object.
  const file = require.main.require('./src/file');

  // Avoid wrapping the same module more than once during plugin initialization.
  if (file[PATCH_MARKER]) {
    return;
  }

  const originalAllowedExtensions = file.allowedExtensions.bind(file);
  const originalBlockedExtensions = file.blockedExtensions.bind(file);

  file.allowedExtensions = function allowedExtensionsWithUserExceptions() {
    const baseExtensions = originalAllowedExtensions();
    if (!isExemptUserInCurrentRequest()) {
      return baseExtensions;
    }

    const additions = loadConfig().videoExtensions;
    return [...new Set(baseExtensions.concat(additions))];
  };

  file.blockedExtensions = function blockedExtensionsWithUserExceptions() {
    const baseExtensions = originalBlockedExtensions();
    if (!isExemptUserInCurrentRequest()) {
      return baseExtensions;
    }

    const exceptions = new Set(loadConfig().videoExtensions);
    return baseExtensions.filter(extension => !exceptions.has(String(extension).toLowerCase()));
  };

  Object.defineProperty(file, PATCH_MARKER, {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false,
  });
}

function persistConfig(config) {
  const safeConfig = {
    allowedUserIds: [...new Set((Array.isArray(config.allowedUserIds) ? config.allowedUserIds : [])
      .map(value => Number(value))
      .filter(value => Number.isSafeInteger(value) && value > 0))],
    allowedGroups: [...new Set((Array.isArray(config.allowedGroups) ? config.allowedGroups : [])
      .filter(value => typeof value === 'string')
      .map(value => value.trim())
      .filter(value => value.length > 0 && value.length <= 80))],
    videoExtensions: normalizeExtensions(config.videoExtensions),
  };

  const tempPath = `${CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(safeConfig, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tempPath, CONFIG_PATH);

  cachedConfig = safeConfig;
  cachedMtimeMs = fs.statSync(CONFIG_PATH).mtimeMs;
  loggedConfigError = false;
  return safeConfig;
}

function getUserModule() {
  return require.main.require('./src/user');
}

function getGroupsModule() {
  return require.main.require('./src/groups');
}

async function ensureAdminPage(req, res, next) {
  try {
    const user = getUserModule();
    if (!req.uid || Number(req.uid) < 1 || !(await user.isAdministrator(req.uid))) {
      return res.status(403).send('אין הרשאה לצפות בעמוד הזה.');
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

function makeEnsureAdminApi(helpers) {
  return async function ensureAdminApi(req, res, next) {
    try {
      const user = getUserModule();
      if (!req.uid || Number(req.uid) < 1 || !(await user.isAdministrator(req.uid))) {
        return helpers.formatApiResponse(403, res, new Error('[[error:no-privileges]]'));
      }
      return next();
    } catch (err) {
      console.error('[video-exception] Failed to verify admin permission:', err);
      return helpers.formatApiResponse(500, res, new Error('Unable to verify administrator permission'));
    }
  };
}

function addAdminPage({ router }) {
  const routeHelpers = require.main.require('./src/routes/helpers');
  routeHelpers.setupAdminPageRoute(
    router,
    '/admin/plugins/video-exception',
    [ensureAdminPage],
    (req, res) => res.render('admin/plugins/video-exception', {
      title: 'ניהול הרשאות העלאת סרטונים',
    })
  );
}

function addAdminNavigation(header) {
  if (!header) {
    return header;
  }

  if (!Array.isArray(header.plugins)) {
    header.plugins = [];
  }

  const route = '/plugins/video-exception';
  if (!header.plugins.some(item => item && item.route === route)) {
    header.plugins.push({
      route,
      icon: 'fa-film',
      name: 'Video Upload Exceptions',
    });
  }

  return header;
}

function addApiRoutes({ router, middleware, helpers }) {
  const routeHelpers = require.main.require('./src/routes/helpers');
  const user = getUserModule();
  const groups = getGroupsModule();
  const ensureAdminApi = makeEnsureAdminApi(helpers);
  const apiMiddlewares = [middleware.ensureLoggedIn, ensureAdminApi];

  routeHelpers.setupApiRoute(router, 'get', '/video-exception/config', apiMiddlewares, async (req, res) => {
    const config = loadConfig();
    const uids = config.allowedUserIds.slice();
    const usernames = uids.length ? await user.getUsernamesByUids(uids) : [];
    const users = uids.map((uid, index) => ({
      uid,
      username: usernames[index] || `משתמש #${uid}`,
    }));

    const groupRecords = await Promise.all(config.allowedGroups.map(async (name) => {
      try {
        const details = await groups.getGroupFields(name, ['name', 'displayName', 'memberCount', 'slug']);
        return details ? {
          name,
          displayName: details.displayName || details.name || name,
          memberCount: Number(details.memberCount) || 0,
          slug: details.slug || '',
          exists: true,
        } : { name, displayName: name, memberCount: 0, slug: '', exists: false };
      } catch (err) {
        return { name, displayName: name, memberCount: 0, slug: '', exists: false };
      }
    }));

    return helpers.formatApiResponse(200, res, {
      users,
      groups: groupRecords,
      videoExtensions: config.videoExtensions,
    });
  });

  routeHelpers.setupApiRoute(router, 'get', '/video-exception/users/search', apiMiddlewares, async (req, res) => {
    const query = String((req.query && req.query.query) || '').trim();
    if (query.length < 2) {
      return helpers.formatApiResponse(200, res, { users: [] });
    }
    if (query.length > 80) {
      return helpers.formatApiResponse(400, res, new Error('מונח החיפוש ארוך מדי.'));
    }

    const result = await user.search({
      query,
      uid: Number(req.uid) || 0,
      searchBy: 'username',
      page: 1,
      resultsPerPage: 15,
      paginate: true,
      hardCap: 100,
    });
    const alreadyAllowed = new Set(loadConfig().allowedUserIds.map(String));
    const matches = (Array.isArray(result.users) ? result.users : [])
      .filter(item => item && /^\d+$/.test(String(item.uid)) && Number(item.uid) > 0)
      .filter(item => !alreadyAllowed.has(String(item.uid)))
      .slice(0, 15)
      .map(item => ({
        uid: Number(item.uid),
        username: String(item.username || ''),
        picture: String(item.picture || ''),
      }));

    return helpers.formatApiResponse(200, res, { users: matches });
  });

  routeHelpers.setupApiRoute(router, 'get', '/video-exception/groups/search', apiMiddlewares, async (req, res) => {
    const query = String((req.query && req.query.query) || '').trim();
    if (!query) {
      return helpers.formatApiResponse(200, res, { groups: [] });
    }
    if (query.length > 80) {
      return helpers.formatApiResponse(400, res, new Error('מונח החיפוש ארוך מדי.'));
    }

    const matches = await groups.search(query, {
      sort: 'alpha',
      hideEphemeralGroups: true,
      filterHidden: false,
    });
    const alreadyAllowed = new Set(loadConfig().allowedGroups);
    const filtered = matches
      .filter(group => group && group.name)
      .filter(group => !alreadyAllowed.has(group.name))
      .filter(group => !groups.ephemeralGroups.includes(group.name))
      .filter(group => !groups.isPrivilegeGroup(group.name) && !Number(group.system))
      .slice(0, 15)
      .map(group => ({
        name: String(group.name),
        displayName: String(group.displayName || group.name),
        memberCount: Number(group.memberCount) || 0,
      }));

    return helpers.formatApiResponse(200, res, { groups: filtered });
  });

  routeHelpers.setupApiRoute(router, 'post', '/video-exception/users', apiMiddlewares, async (req, res) => {
    const uid = Number(req.body && req.body.uid);
    if (!Number.isSafeInteger(uid) || uid < 1 || !(await user.exists(uid))) {
      return helpers.formatApiResponse(400, res, new Error('יש לבחור משתמש תקין מתוך תוצאות החיפוש.'));
    }

    const config = loadConfig();
    if (config.allowedUserIds.includes(uid)) {
      return helpers.formatApiResponse(409, res, new Error('המשתמש כבר מורשה להעלות סרטונים.'));
    }

    const updated = persistConfig({
      allowedUserIds: config.allowedUserIds.concat(uid),
      allowedGroups: config.allowedGroups,
      videoExtensions: config.videoExtensions,
    });

    return helpers.formatApiResponse(200, res, {
      ok: true,
      uid,
      username: await user.getUserField(uid, 'username'),
      totalAllowed: updated.allowedUserIds.length,
    });
  });

  routeHelpers.setupApiRoute(router, 'delete', '/video-exception/users/:uid', apiMiddlewares, async (req, res) => {
    const uid = Number(req.params.uid);
    if (!Number.isSafeInteger(uid) || uid < 1) {
      return helpers.formatApiResponse(400, res, new Error('בחירת המשתמש אינה תקינה.'));
    }

    const config = loadConfig();
    const nextIds = config.allowedUserIds.filter(allowedUid => allowedUid !== uid);
    if (nextIds.length === config.allowedUserIds.length) {
      return helpers.formatApiResponse(404, res, new Error('המשתמש לא נמצא ברשימת המורשים.'));
    }

    persistConfig({
      allowedUserIds: nextIds,
      allowedGroups: config.allowedGroups,
      videoExtensions: config.videoExtensions,
    });

    return helpers.formatApiResponse(200, res, { ok: true });
  });

  routeHelpers.setupApiRoute(router, 'post', '/video-exception/groups', apiMiddlewares, async (req, res) => {
    const name = String((req.body && req.body.name) || '').trim();
    if (!name || name.length > 80) {
      return helpers.formatApiResponse(400, res, new Error('יש לבחור קבוצה תקינה מתוך תוצאות החיפוש.'));
    }

    if (!(await groups.exists(name)) || groups.isPrivilegeGroup(name) || groups.ephemeralGroups.includes(name)) {
      return helpers.formatApiResponse(400, res, new Error('הקבוצה אינה קיימת או שאינה מתאימה להרשאה זו.'));
    }

    const details = await groups.getGroupFields(name, ['name', 'displayName', 'system']);
    if (!details || Number(details.system)) {
      return helpers.formatApiResponse(400, res, new Error('לא ניתן להגדיר הרשאה לקבוצת מערכת.'));
    }

    const config = loadConfig();
    if (config.allowedGroups.includes(name)) {
      return helpers.formatApiResponse(409, res, new Error('הקבוצה כבר מורשית להעלות סרטונים.'));
    }

    const updated = persistConfig({
      allowedUserIds: config.allowedUserIds,
      allowedGroups: config.allowedGroups.concat(name),
      videoExtensions: config.videoExtensions,
    });

    return helpers.formatApiResponse(200, res, {
      ok: true,
      name,
      displayName: details.displayName || details.name || name,
      totalAllowed: updated.allowedGroups.length,
    });
  });

  routeHelpers.setupApiRoute(router, 'delete', '/video-exception/groups/:name', apiMiddlewares, async (req, res) => {
    const name = String(req.params.name || '').trim();
    if (!name) {
      return helpers.formatApiResponse(400, res, new Error('בחירת הקבוצה אינה תקינה.'));
    }

    const config = loadConfig();
    const nextGroups = config.allowedGroups.filter(groupName => groupName !== name);
    if (nextGroups.length === config.allowedGroups.length) {
      return helpers.formatApiResponse(404, res, new Error('הקבוצה לא נמצאה ברשימת המורשים.'));
    }

    persistConfig({
      allowedUserIds: config.allowedUserIds,
      allowedGroups: nextGroups,
      videoExtensions: config.videoExtensions,
    });

    return helpers.formatApiResponse(200, res, { ok: true });
  });
}

async function init({ app }) {
  if (!app || typeof app.use !== 'function') {
    throw new Error('[video-exception] NodeBB did not provide an Express app to static:app.preload.');
  }

  installExtensionOverrides();

  // static:app.preload runs after NodeBB's request setup and before its routes are mounted.
  // Fetch group membership before the synchronous src/file extension checks execute.
  // AsyncLocalStorage keeps each upload's request isolated, including concurrent uploads.
  app.use(async (req, res, next) => {
    if (!isTargetUploadRequest(req)) {
      return next();
    }

    const uid = Number(req.uid);
    let userGroupNames = [];
    const configuredGroups = loadConfig().allowedGroups;

    if (Number.isSafeInteger(uid) && uid > 0 && configuredGroups.length) {
      try {
        const groups = getGroupsModule();
        const membershipFlags = await groups.isMemberOfGroups(uid, configuredGroups);
        userGroupNames = configuredGroups.filter((name, index) => Boolean(membershipFlags[index]));
      } catch (err) {
        // Fail closed for the group-based exception but allow NodeBB to handle the upload normally.
        console.error('[video-exception] Could not load group membership; group exception skipped:', err.message);
      }
    }

    return REQUEST_CONTEXT.run({ req, isTargetUpload: true, userGroupNames }, next);
  });

  console.log('[video-exception] Loaded. Only configured users and groups receive the video exception.');
}

module.exports = {
  init,
  addAdminPage,
  addApiRoutes,
  addAdminNavigation,
};
