'use strict';

define('admin/plugins/video-exception', ['api', 'bootbox'], function (api, bootbox) {
    const BASE = '/plugins/video-exception';
    const DAY = 24 * 60 * 60 * 1000;
    const COMMON_EXTENSIONS = ['.mp4', '.m4v', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.flv', '.mpg', '.mpeg', '.3gp', '.3g2', '.ogv'];
    const ACTIONS = {
        'grant-user': 'נתן הרשאה למשתמש', 'approve-user': 'אישר את הבקשה של', 'decline-user': 'דחה את הבקשה של',
        'update-user': 'שינה את ההרשאה של', 'remove-user': 'הסיר את ההרשאה של',
        'grant-group': 'נתן הרשאה לקבוצה', 'update-group': 'שינה את הרשאת הקבוצה', 'remove-group': 'הסיר את הרשאת הקבוצה',
        'approve-video': 'אישר את הסרטון', 'decline-video': 'דחה את הסרטון',
        'block-user': 'חסם את', 'unblock-user': 'ביטל את החסימה של', settings: 'שינה הגדרות',
        'rename-group': 'שם הקבוצה השתנה וההרשאה עברה אל', 'delete-group': 'ההרשאה הוסרה כי נמחקה הקבוצה'
    };

    // Rebuilt on every visit; the module itself stays loaded.
    let page;
    let config;
    let shownExtensions;

    const find = selector => page.querySelector(selector);

    function el(tag, className, ...children) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        node.append(...children.filter(child => child !== null && child !== undefined && child !== ''));
        return node;
    }

    function icon(name) {
        const node = el('i', 'fa ' + name);
        node.setAttribute('aria-hidden', 'true');
        return node;
    }

    function link(text, path) {
        const name = el('bdi', '', text);
        if (!path) return name;
        const node = el('a', '', name);
        node.href = window.config.relative_path + path;
        node.target = '_blank';
        node.rel = 'noopener';
        return node;
    }

    const userLink = item => item ? link(item.username, item.userslug && '/user/' + item.userslug) : 'המערכת';
    const groupLink = item => link(item.displayName, item.slug && '/groups/' + item.slug);
    const formatDate = time => new Date(time).toLocaleDateString('he-IL');
    const formatTime = time => new Date(time).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
    const members = count => count === 1 ? 'חבר אחד' : count + ' חברים';

    function formatSize(bytes) {
        const size = bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
        const node = el('bdi', '', size);
        node.dir = 'ltr';
        return node;
    }

    function showMessage(text, isError) {
        const node = find('#ve-message');
        node.textContent = text;
        node.classList.toggle('is-error', Boolean(isError));
        node.hidden = !text;
    }

    const showError = error => showMessage(error && error.message || 'הבקשה נכשלה. נסה שוב.', true);

    function button(label, className, action, name) {
        const node = el('button', 've-button ' + (className || ''), label);
        node.type = 'button';
        if (name) node.setAttribute('aria-label', label + ': ' + name);
        node.addEventListener('click', async () => {
            node.disabled = true;
            try {
                await action();
            } catch (error) {
                showError(error);
            }
            node.disabled = false;
        });
        return node;
    }

    function avatar(item, isGroup) {
        const node = el('span', 've-avatar' + (isGroup ? ' is-group' : ''));
        node.setAttribute('aria-hidden', 'true');
        if (isGroup) {
            node.append(icon('fa-users'));
        } else if (item.picture) {
            const image = el('img');
            image.src = item.picture;
            image.alt = '';
            node.append(image);
        } else {
            node.append(Array.from(item.username)[0].toUpperCase());
        }
        return node;
    }

    function row(mark, title, details, buttons) {
        const text = el('div', 've-text', el('div', 've-title', title));
        const parts = [].concat(details || []).filter(Boolean);
        if (parts.length) {
            const line = el('div', 've-details');
            parts.forEach((part, index) => line.append(...(index ? [' · ', part] : [part])));
            text.append(line);
        }
        return el('li', 've-row', mark, text, buttons && buttons.length ? el('div', 've-actions', ...buttons) : null);
    }

    function fill(list, rows, empty) {
        list.replaceChildren(...(rows.length ? rows : [el('li', 've-empty', empty)]));
    }

    const categoryName = (cid) => {
        const category = config.categories.find(item => item.cid === cid);
        return category ? category.name : 'קטגוריה ' + cid;
    };

    function limitParts(item) {
        const parts = [];
        if (item.expires) {
            const expired = item.expires <= Date.now();
            parts.push(el('span', expired ? 've-tag is-off' : 've-tag', (expired ? 'פג ב־' : 'עד ') + formatDate(item.expires)));
        }
        if (item.cids.length) {
            const tag = el('span', 've-tag', item.cids.length === 1 ? 'קטגוריה: ' + categoryName(item.cids[0]) : item.cids.length + ' קטגוריות');
            tag.title = item.cids.map(categoryName).join(', ');
            parts.push(tag);
        }
        return parts;
    }

    // One dialog for a new permission, an edit and an approval.
    function editLimits(title, current, confirmLabel, save) {
        const expires = el('input', 'form-control');
        expires.type = 'date';
        expires.id = 've-expires';
        const toInput = (time) => {
            const date = new Date(time);
            return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
        };
        expires.min = toInput(Date.now());
        if (current && current.expires) expires.value = toInput(current.expires);

        const quick = el('div', 've-quick', ...[['שבוע', 7], ['חודש', 30], ['חצי שנה', 182], ['ללא הגבלה', 0]].map(([label, days]) => {
            const node = el('button', 've-button', label);
            node.type = 'button';
            node.addEventListener('click', () => { expires.value = days ? toInput(Date.now() + (days * DAY)) : ''; });
            return node;
        }));

        const chosen = current && current.cids || [];
        const known = new Set(config.categories.map(item => item.cid));
        // A selected category that was disabled since then stays visible.
        const all = [...config.categories, ...chosen.filter(cid => !known.has(cid)).map(cid => ({ cid, name: 'קטגוריה ' + cid, level: '' }))];
        const boxes = all.map((category) => {
            const box = el('input');
            box.type = 'checkbox';
            box.value = category.cid;
            box.checked = chosen.includes(category.cid);
            const label = el('label', 've-check', box, ' ' + category.name);
            label.style.paddingInlineStart = (category.level.split('&nbsp;').length - 1) * 4 + 'px';
            return label;
        });

        const dateLabel = el('label', 've-label', 'בתוקף עד סוף היום הזה (ריק = ללא הגבלה)');
        dateLabel.htmlFor = 've-expires';
        const errorLine = el('p', 've-dialog-error');
        errorLine.setAttribute('role', 'alert');
        const body = el('div', 've-dialog', dateLabel, expires, quick,
            el('p', 've-label', 'באילו קטגוריות? (בלי סימון = בכולן. תת־קטגוריה מסמנים בנפרד)'),
            el('div', 've-categories', ...boxes), errorLine);
        body.dir = 'rtl';

        const dialog = bootbox.dialog({
            title,
            message: body,
            onEscape: true,
            className: 've-modal',
            buttons: {
                cancel: { label: 'ביטול', className: 'btn-light' },
                save: {
                    label: confirmLabel,
                    className: 'btn-primary',
                    callback: () => {
                        const time = expires.value ? new Date(expires.value + 'T23:59:59').getTime() : 0;
                        const cids = boxes.map(label => label.firstChild).filter(box => box.checked).map(box => Number(box.value));
                        save({ expires: time, cids }).then(() => dialog.modal('hide'), (error) => {
                            errorLine.textContent = error.message;
                        });
                        return false;
                    }
                }
            }
        });
    }

    function saveUser(item, limits) {
        editLimits('הרשאה ל־' + item.username, limits, 'שמירה', async (next) => {
            await api.put(BASE + '/users/' + item.uid, next);
            await reload('ההרשאה של ' + item.username + ' נשמרה.');
        });
    }

    function saveGroup(item, limits) {
        editLimits('הרשאה לקבוצה ' + item.displayName, limits, 'שמירה', async (next) => {
            await api.put(BASE + '/groups/' + encodeURIComponent(item.name), next);
            await reload('ההרשאה של הקבוצה ' + item.displayName + ' נשמרה.');
        });
    }

    async function setBlocked(item, blocked) {
        await api[blocked ? 'put' : 'del'](BASE + '/blocked/' + item.uid, {});
        await reload(blocked ? item.username + ' לא יוכל להעלות סרטונים, גם אם הקבוצה שלו מורשית.' : 'החסימה של ' + item.username + ' בוטלה.');
    }

    function renderAccess() {
        const rows = [
            ...config.groups.map(item => row(avatar(item, true), groupLink(item),
                [item.exists ? members(item.memberCount) : 'הקבוצה לא קיימת', ...limitParts(item)], [
                    item.exists ? button('עריכה', '', () => saveGroup(item, item), item.displayName) : null,
                    button('הסרה', 've-danger', async () => {
                        await api.del(BASE + '/groups/' + encodeURIComponent(item.name), {});
                        await reload('ההרשאה של הקבוצה ' + item.displayName + ' הוסרה.');
                    }, item.displayName)
                ].filter(Boolean))),
            ...config.users.map(item => row(avatar(item), userLink(item), ['משתמש', ...limitParts(item)], [
                button('עריכה', '', () => saveUser(item, item), item.username),
                button('הסרה', 've-danger', async () => {
                    await api.del(BASE + '/users/' + item.uid, {});
                    await reload('ההרשאה האישית של ' + item.username + ' הוסרה.');
                }, item.username)
            ]))
        ];
        fill(find('#ve-access'), rows, 'עדיין אין מורשים. חפש משתמש או קבוצה כדי להוסיף.');
        find('#ve-blocked-section').hidden = !config.blocked.length;
        fill(find('#ve-blocked'), config.blocked.map(item => row(avatar(item), userLink(item), 'חסום גם אם הקבוצה שלו מורשית', [
            button('ביטול חסימה', '', () => setBlocked(item, false), item.username)
        ])), '');
    }

    function renderRequests() {
        fill(find('#ve-requests'), config.requests.map(item => row(avatar(item), userLink(item), [formatTime(item.at), item.reason], [
            button('אישור', 've-primary', () => editLimits('אישור הבקשה של ' + item.username, null, 'אישור', async (limits) => {
                await api.put(BASE + '/users/' + item.uid, limits);
                await reload('הבקשה של ' + item.username + ' אושרה.');
            }), item.username),
            button('דחייה', 've-danger', async () => {
                await api.del(BASE + '/requests/' + item.uid, {});
                await reload('הבקשה של ' + item.username + ' נדחתה.');
            }, item.username)
        ])), 'אין בקשות שממתינות לטיפול.');
    }

    const heldUrl = item => BASE + '/held/' + encodeURIComponent(item.name);

    async function approveVideo(item) {
        await api.put(heldUrl(item), {});
        await reload('הסרטון ' + item.title + ' אושר ומוצג בפורום.');
    }

    function declineVideo(item) {
        const reason = el('input', 'form-control');
        reason.type = 'text';
        reason.maxLength = 300;
        reason.id = 've-reason';
        const label = el('label', 've-label', 'סיבה שתישלח למשתמש (לא חובה)');
        label.htmlFor = 've-reason';
        const errorLine = el('p', 've-dialog-error');
        errorLine.setAttribute('role', 'alert');
        const body = el('div', 've-dialog', el('p', '', 'הקובץ יימחק מהשרת, ואי אפשר יהיה לשחזר אותו.'), label, reason, errorLine);
        body.dir = 'rtl';
        const dialog = bootbox.dialog({
            title: 'דחיית הסרטון ' + item.title,
            message: body,
            onEscape: true,
            className: 've-modal',
            buttons: {
                cancel: { label: 'ביטול', className: 'btn-light' },
                decline: {
                    label: 'דחייה ומחיקה',
                    className: 'btn-danger',
                    callback: () => {
                        api.del(heldUrl(item), { reason: reason.value }).then(() => {
                            dialog.modal('hide');
                            return reload('הסרטון ' + item.title + ' נדחה ונמחק.');
                        }).catch((error) => { errorLine.textContent = error.message; });
                        return false;
                    }
                }
            }
        });
    }

    function watchVideo(item) {
        const source = window.config.relative_path + '/api/v3' + heldUrl(item) + '/file';
        const video = el('video', 've-preview');
        video.controls = true;
        video.preload = 'metadata';
        video.src = source;
        const download = el('a', '', 'הורדת הקובץ');
        download.href = source;
        download.download = item.title;
        const body = el('div', 've-dialog', video, el('p', 've-label', 'אם הסרטון לא מתנגן, הדפדפן לא תומך בסוג הקובץ. ', download));
        body.dir = 'rtl';
        const dialog = bootbox.dialog({
            title: item.title,
            message: body,
            onEscape: true,
            size: 'large',
            className: 've-modal',
            buttons: {
                decline: { label: 'דחייה', className: 'btn-outline-danger', callback: () => { declineVideo(item); } },
                approve: { label: 'אישור', className: 'btn-primary', callback: () => { approveVideo(item).catch(showError); } }
            }
        });
        dialog.on('hide.bs.modal', () => video.pause());
    }

    function renderHeld() {
        fill(find('#ve-held'), config.held.map(item => row(avatar(item.user), el('bdi', '', item.title), [
            userLink(item.user), formatSize(item.size), item.cid ? categoryName(item.cid) : '', formatTime(item.at),
            item.pid ? link('לפוסט', '/post/' + item.pid) : 'עדיין לא בפוסט'
        ], [
            button('צפייה', '', () => watchVideo(item), item.title),
            button('אישור', 've-primary', () => approveVideo(item), item.title),
            button('דחייה', 've-danger', () => declineVideo(item), item.title)
        ])), 'אין סרטונים שממתינים לאישור.');
    }

    // Explains in words why the user can or cannot upload.
    function describeAccess({ blocked, sources }) {
        if (blocked) return [el('span', 've-tag is-off', 'חסום')];
        const valid = sources.filter(source => !source.expired);
        if (!valid.length) return [el('span', 've-tag is-off', sources.length ? 'ההרשאה פגה' : 'לא מורשה')];
        return [el('span', 've-tag is-on', 'מורשה'), ...valid.map((source) => {
            const node = el('span', '', source.kind === 'user' ? 'אישית' : 'דרך הקבוצה ');
            if (source.kind === 'group') node.append(el('bdi', '', source.name));
            limitParts(source).forEach(part => node.append(' ', part));
            return node;
        })];
    }

    function renderResults(result) {
        const rows = [
            ...result.users.map(item => row(avatar(item), userLink(item), describeAccess(item.access), item.access.blocked ? [
                button('ביטול חסימה', '', () => setBlocked(item, false), item.username)
            ] : [
                button(item.access.sources.some(source => source.kind === 'user') ? 'עריכה' : 'הוספה', 've-primary',
                    () => saveUser(item, item.access.sources.find(source => source.kind === 'user')), item.username),
                button('חסימה', 've-danger', () => setBlocked(item, true), item.username)
            ])),
            ...result.groups.map(item => row(avatar(item, true), groupLink(item), [members(item.memberCount), item.granted ? el('span', 've-tag is-on', 'מורשית') : null],
                [button(item.granted ? 'עריכה' : 'הוספה', 've-primary',
                    () => saveGroup(item, config.groups.find(group => group.name === item.name)), item.displayName)]))
        ];
        find('#ve-results').hidden = false;
        fill(find('#ve-results'), rows, 'לא נמצאו משתמשים או קבוצות בשם הזה.');
    }

    async function search() {
        const query = find('#ve-search').value.trim();
        if (query.length < 2) {
            find('#ve-results').hidden = true;
            return;
        }
        const result = await api.get(BASE + '/search', { query });
        // A slow answer to an older query must not replace a newer one.
        if (find('#ve-search').value.trim() === query) renderResults(result);
    }

    async function loadLog(type, number) {
        const log = await api.get(BASE + '/log', { type, page: number });
        const rows = log.entries.map((entry) => {
            if (type === 'uploads') {
                return row(null, link(entry.name, null), [userLink(entry.user), formatSize(entry.size), entry.category, formatTime(entry.at)], [
                    (() => {
                        const open = el('a', 've-button', 'צפייה');
                        open.href = entry.url;
                        open.target = '_blank';
                        open.rel = 'noopener';
                        open.setAttribute('aria-label', 'צפייה: ' + entry.name);
                        return open;
                    })()
                ]);
            }
            const title = el('span', '');
            if (entry.actor) title.append(userLink(entry.actor), ' ');
            title.append(ACTIONS[entry.action] || entry.action);
            if (entry.target) title.append(' ', userLink(entry.target));
            else if (entry.name) title.append(' ', el('bdi', '', entry.name));
            return row(null, title, [formatTime(entry.at), entry.action === 'rename-group' ? 'השם הקודם: ' + entry.detail : entry.detail]);
        });
        fill(find('#ve-' + type), rows, type === 'uploads' ? 'עדיין לא הועלו סרטונים מאז שהיומן הופעל.' : 'עדיין אין שינויים בהרשאות.');
        const pager = find('#ve-panel-' + type + ' .ve-pager');
        pager.hidden = log.pages < 2;
        const previous = button('הקודם', '', () => loadLog(type, log.page - 1));
        const next = button('הבא', '', () => loadLog(type, log.page + 1));
        previous.hidden = log.page <= 1;
        next.hidden = log.page >= log.pages;
        pager.replaceChildren(previous, 'עמוד ' + log.page + ' מתוך ' + log.pages, next);
    }

    function renderSettings() {
        const { videoExtensions, player, requests, approval, blockMessage } = config.settings;
        // An extension that was just turned off stays visible, so it can be turned on again.
        shownExtensions = [...new Set([...COMMON_EXTENSIONS, ...shownExtensions, ...videoExtensions])];
        find('#ve-extensions').replaceChildren(...shownExtensions.map((extension) => {
            const on = videoExtensions.includes(extension);
            const name = el('bdi', '', extension);
            name.dir = 'ltr';
            const node = button(name, 've-extension' + (on ? ' is-on' : ''), () => saveSettings({
                videoExtensions: on ? videoExtensions.filter(item => item !== extension) : videoExtensions.concat(extension)
            }));
            node.dataset.extension = extension;
            node.setAttribute('aria-pressed', String(on));
            return node;
        }));
        find('#ve-player').checked = player;
        find('#ve-requests-enabled').checked = requests;
        find('#ve-approval').checked = approval;
        if (document.activeElement !== find('#ve-block-message')) find('#ve-block-message').value = blockMessage;
    }

    async function saveSettings(change) {
        config.settings = (await api.put(BASE + '/settings', change)).settings;
        renderSettings();
        showMessage('ההגדרות נשמרו.');
    }

    function renderTotals() {
        page.querySelectorAll('[data-total]').forEach((node) => {
            node.textContent = config[node.dataset.total].length;
        });
        const waiting = config.requests.length + config.held.length;
        find('.ve-badge').textContent = waiting;
        find('.ve-badge').hidden = !waiting;
    }

    async function reload(message) {
        config = await api.get(BASE + '/config', {});
        renderTotals();
        renderAccess();
        renderRequests();
        renderHeld();
        renderSettings();
        await Promise.all([search(), ...['uploads', 'history'].filter(type => !find('#ve-panel-' + type).hidden).map(type => loadLog(type, 1))]);
        showMessage(message || '');
    }

    function selectTab(tab) {
        page.querySelectorAll('[role=tab]').forEach((item) => {
            const selected = item === tab;
            item.setAttribute('aria-selected', String(selected));
            item.tabIndex = selected ? 0 : -1;
            document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
        });
        showMessage('');
        const type = tab.id.replace('ve-tab-', '');
        if (type === 'uploads' || type === 'history') loadLog(type, 1).catch(showError);
    }

    function init() {
        page = document.getElementById('video-exception-page');
        shownExtensions = [];
        const tabs = [...page.querySelectorAll('[role=tab]')];
        tabs.forEach((tab, index) => {
            tab.tabIndex = index ? -1 : 0;
            tab.addEventListener('click', () => selectTab(tab));
            tab.addEventListener('keydown', (event) => {
                const step = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
                if (!step) return;
                const next = tabs[(index + step + tabs.length) % tabs.length];
                next.focus();
                selectTab(next);
            });
        });

        let timer;
        find('#ve-search').addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => search().catch(showError), 250);
        });
        find('.ve-refresh').addEventListener('click', () => reload().catch(showError));
        find('#ve-player').addEventListener('change', event => saveSettings({ player: event.target.checked }).catch(showError));
        find('#ve-requests-enabled').addEventListener('change', event => saveSettings({ requests: event.target.checked }).catch(showError));
        find('#ve-approval').addEventListener('change', event => saveSettings({ approval: event.target.checked }).catch(showError));
        find('#ve-message-form').addEventListener('submit', (event) => {
            event.preventDefault();
            saveSettings({ blockMessage: find('#ve-block-message').value }).catch(showError);
        });
        find('#ve-extension-form').addEventListener('submit', (event) => {
            event.preventDefault();
            const input = event.target.querySelector('input');
            if (!input.value.trim()) return;
            saveSettings({ videoExtensions: config.settings.videoExtensions.concat(input.value) })
                .then(() => { input.value = ''; }, showError);
        });
        reload().then(() => {
            if (config.requests.length + config.held.length) selectTab(find('#ve-tab-requests'));
        }).catch(showError);
    }

    return { init };
});
