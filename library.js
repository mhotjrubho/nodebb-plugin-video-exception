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

    cachedConfig = {
      allowedUserIds,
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

  return loadConfig().allowedUserIds.includes(uid);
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

async function init({ app }) {
  if (!app || typeof app.use !== 'function') {
    throw new Error('[video-exception] NodeBB did not provide an Express app to static:app.preload.');
  }

  installExtensionOverrides();

  // static:app.preload runs after NodeBB's request setup and before its routes are mounted.
  // AsyncLocalStorage keeps each upload's request isolated, including concurrent uploads.
  app.use((req, res, next) => {
    if (!isTargetUploadRequest(req)) {
      return next();
    }

    return REQUEST_CONTEXT.run({ req, isTargetUpload: true }, next);
  });

  console.log('[video-exception] Loaded. Video extensions remain blocked for users not in config.json.');
}

module.exports = {
  init,
};
