# NodeBB Video Upload Exceptions

Version 1.2.0. Intended for NodeBB 4.16.x.

The plugin keeps video file extensions blocked globally and allows an exception for selected individual users and selected groups.

## Admin interface

After installing and activating the plugin, open the NodeBB Admin Control Panel and choose **Video Upload Exceptions** in the plugins menu.

The Hebrew ACP interface provides:

- A search-as-you-type user picker. Select a real user from the results; no manual UID lookup is needed.
- A search-as-you-type group picker. Choose an existing group from the results.
- Separate lists of currently authorized users and groups, counts, refresh, and remove buttons.
- Responsive RTL styling designed to fit NodeBB's ACP.
- Group permissions apply to current and future members of that group.

Only administrators may view or change these settings. Built-in/system groups are excluded from selection to avoid accidentally granting a video exception to all registered users or other global groups.

## Install from GitHub

1. Back up the current NodeBB plugin directory.
2. Install/update: `npm install git+https://github.com/mhotjrubho/nodebb-plugin-video-exception.git --save`
3. Run `./nodebb build`, then restart NodeBB.
4. Open **Extend → Plugins**, activate **Video Upload Exceptions** if necessary, and open its ACP page.
5. Test with one authorized user, one member of an authorized group, and one regular user before relying on the exception.

Before any command that may stop or restart the forum, stop NodeBB first using `./nodebb stop`.

## Configuration behavior

The plugin's `config.json` stores `allowedUserIds`, `allowedGroups`, and `videoExtensions`. Normal management should be done in the ACP; manual editing is not required. Existing v1.0/v1.1 configurations with `allowedUserIds` continue to load.

The exception is intended only for the regular post-composer upload route. It does not change global upload settings, maximum file sizes, or ordinary upload privileges. Avatar, cover-photo, topic-thumbnail, and ACP uploads remain outside the exception.

The implementation wraps functions from NodeBB's internal `src/file` module because NodeBB 4.16.x does not expose a dedicated per-user extension-check hook for this case. Re-test after NodeBB upgrades, as internal APIs can change.
