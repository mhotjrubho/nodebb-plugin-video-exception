'use strict';

define('admin/plugins/video-exception', ['api'], function (api) {
    const BASE = '/plugins/video-exception';
    const SEARCH_DELAY = 250;

    const KINDS = {
        users: {
            minQuery: 2,
            none: 'לא נמצאו משתמשים נוספים בשם הזה.',
            empty: 'עדיין אין משתמשים מורשים.',
            id: item => item.uid,
            title: item => item.username,
            detail: () => '',
            body: item => ({ uid: item.uid }),
            added: name => 'המשתמש ' + name + ' יכול עכשיו להעלות סרטונים.',
            removed: name => 'ההרשאה האישית של ' + name + ' הוסרה.'
        },
        groups: {
            minQuery: 1,
            none: 'לא נמצאו קבוצות נוספות בשם הזה.',
            empty: 'עדיין אין קבוצות מורשות.',
            id: item => item.name,
            title: item => item.displayName,
            detail: item => item.exists === false ? 'הקבוצה לא קיימת' :
                item.memberCount === 1 ? 'חבר אחד' : item.memberCount + ' חברים',
            body: item => ({ name: item.name }),
            added: name => 'חברי הקבוצה ' + name + ' יכולים עכשיו להעלות סרטונים.',
            removed: name => 'ההרשאה של הקבוצה ' + name + ' הוסרה.'
        }
    };

    let page;

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function showMessage(text, isError) {
        const node = page.querySelector('#ve-message');
        node.textContent = text;
        node.classList.toggle('is-error', Boolean(isError));
        node.hidden = !text;
    }

    function showError(error) {
        showMessage(error && error.message || 'הבקשה נכשלה. נסה שוב.', true);
    }

    function avatar(kind, item) {
        const node = element('span', 've-avatar');
        node.setAttribute('aria-hidden', 'true');
        if (item.picture) {
            const image = element('img');
            image.src = item.picture;
            image.alt = '';
            node.appendChild(image);
        } else if (kind === 'groups') {
            node.appendChild(element('i', 'fa fa-users'));
        } else {
            node.textContent = Array.from(KINDS[kind].title(item))[0].toUpperCase();
        }
        return node;
    }

    function row(kind, item, button) {
        const node = element('li', 've-row');
        const text = element('span', 've-row-text');
        // The wrapper keeps the page direction; only the name inside is isolated.
        const title = element('span', 've-row-title');
        title.appendChild(element('bdi', '', KINDS[kind].title(item)));
        text.appendChild(title);
        const detail = KINDS[kind].detail(item);
        if (detail) text.appendChild(element('span', 've-row-detail', detail));
        node.append(avatar(kind, item), text, button);
        return node;
    }

    function actionButton(label, name, className, action) {
        const button = element('button', 've-button ' + className, label);
        button.type = 'button';
        button.setAttribute('aria-label', label + ': ' + name);
        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                await action();
            } catch (error) {
                button.disabled = false;
                showError(error);
            }
        });
        return button;
    }

    function renderList(card, kind, items) {
        card.querySelector('.ve-count').textContent = items.length || '';
        const list = card.querySelector('.ve-list');
        if (!items.length) {
            list.replaceChildren(element('li', 've-note', KINDS[kind].empty));
            return;
        }
        list.replaceChildren(...items.map((item) => {
            const name = KINDS[kind].title(item);
            return row(kind, item, actionButton('הסרה', name, 've-button-remove', async () => {
                await api.del(BASE + '/' + kind + '/' + encodeURIComponent(KINDS[kind].id(item)), {});
                await load();
                showMessage(KINDS[kind].removed(name));
            }));
        }));
    }

    function renderResults(card, kind, items) {
        const results = card.querySelector('.ve-results');
        results.hidden = false;
        if (!items.length) {
            results.replaceChildren(element('li', 've-note', KINDS[kind].none));
            return;
        }
        results.replaceChildren(...items.map((item) => {
            const name = KINDS[kind].title(item);
            return row(kind, item, actionButton('הוספה', name, 've-button-add', async () => {
                await api.post(BASE + '/' + kind, KINDS[kind].body(item));
                closeResults(card);
                await load();
                showMessage(KINDS[kind].added(name));
            }));
        }));
    }

    function closeResults(card) {
        card.querySelector('.ve-search').value = '';
        card.querySelector('.ve-results').hidden = true;
    }

    function bindSearch(card) {
        const { kind } = card.dataset;
        const input = card.querySelector('.ve-search');
        let timer;
        input.addEventListener('input', () => {
            clearTimeout(timer);
            const query = input.value.trim();
            if (query.length < KINDS[kind].minQuery) {
                card.querySelector('.ve-results').hidden = true;
                return;
            }
            timer = setTimeout(async () => {
                try {
                    const result = await api.get(BASE + '/' + kind + '/search', { query });
                    // A slow answer to an older query must not replace a newer one.
                    if (input.value.trim() === query) renderResults(card, kind, result[kind]);
                } catch (error) {
                    showError(error);
                }
            }, SEARCH_DELAY);
        });
    }

    async function load() {
        const config = await api.get(BASE + '/config', {});
        page.querySelectorAll('.ve-card[data-kind]').forEach((card) => {
            renderList(card, card.dataset.kind, config[card.dataset.kind]);
        });
        const input = page.querySelector('#ve-extensions');
        if (document.activeElement !== input) input.value = config.videoExtensions.join(', ');
    }

    async function saveExtensions(event) {
        event.preventDefault();
        const button = event.target.querySelector('button');
        button.disabled = true;
        try {
            const extensions = page.querySelector('#ve-extensions');
            const result = await api.put(BASE + '/extensions', { extensions: extensions.value });
            extensions.value = result.videoExtensions.join(', ');
            showMessage('הסיומות נשמרו.');
        } catch (error) {
            showError(error);
        } finally {
            button.disabled = false;
        }
    }

    function init() {
        // The module stays loaded between visits, but the page is rebuilt each time.
        page = document.getElementById('video-exception-page');
        page.querySelectorAll('.ve-card[data-kind]').forEach(bindSearch);
        page.querySelector('#ve-extensions-form').addEventListener('submit', saveExtensions);
        load().catch(showError);
    }

    return { init };
});
