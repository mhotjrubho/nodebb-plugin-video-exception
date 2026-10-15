# NodeBB Video Upload Exceptions

A small NodeBB plugin for NodeBB 4.16.x. It allows selected user IDs to upload the video extensions listed in `config.json` through the regular post composer while leaving the global extension settings unchanged for everyone else.

## Configure allowed users

Edit `config.json`:

```json
{
  "allowedUserIds": [12, 48],
  "videoExtensions": [
    ".mp4", ".m4v", ".mkv", ".avi", ".mov", ".wmv",
    ".webm", ".flv", ".mpg", ".mpeg", ".3gp", ".3g2", ".ogv"
  ]
}
```

Replace `12` and `48` with the numeric NodeBB UIDs of the specific users. Keep `allowedUserIds` empty to allow nobody an exception. Extensions can be written with or without the leading dot.

The config file is re-read automatically when it changes, so changing the user list normally does not require a restart.

## Install

1. Back up your NodeBB installation and configuration first.
2. Create `node_modules/nodebb-plugin-video-exception` in the NodeBB installation and place `package.json`, `plugin.json`, `library.js`, and `config.json` there.
3. In the NodeBB Admin Control Panel, open **Extend → Plugins** (menu wording may vary), find **Video Upload Exceptions**, and activate it.
4. Rebuild/restart NodeBB according to your normal deployment process.
5. Test with one authorized account and one ordinary account before relying on it.

## Important details

- This plugin does not add video types globally. It creates an exception only for `POST /api/post/upload` requests by the configured UIDs.
- Avatar, cover-photo, topic-thumbnail, and ACP upload routes are not exempted.
- Other NodeBB file-size and upload permission checks remain in place.
- Keep the video extensions blocked in NodeBB's global settings. Do not add videos to a global allow-list unless that is your intended policy.
- NodeBB core does not expose a dedicated per-user hook for the extension check in the tested 4.16.1 source. This plugin therefore wraps the two extension-list functions in NodeBB's internal `src/file` module. Re-test after NodeBB upgrades; internal implementation changes may require updating the plugin.
