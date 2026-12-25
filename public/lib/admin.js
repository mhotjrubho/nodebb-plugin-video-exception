'use strict';

define('admin/plugins/video-exception', ['api'], function (api) {
  const COMMON_EXTENSIONS = [
    '.mp4', '.m4v', '.mkv', '.avi', '.mov', '.wmv', '.webm',
    '.flv', '.mpg', '.mpeg', '.3gp', '.3g2', '.ogv'
  ];

  // Set in init: this module stays loaded, but the page is rebuilt on every visit.
  let $message;
  let $users;
  let $groups;
  let extensions = [];
  let shownExtensions = [];
  const timers = { users: null, groups: null };

  function unwrap(data) {
    return data && data.response ? data.response : (data || {});
  }

  function errorText(err) {
    if (!err) {
      return 'אירעה שגיאה לא צפויה.';
    }
    if (typeof err === 'string') {
      return err;
    }
    if (err.response && err.response.error) {
      return err.response.error.message || err.response.error;
    }
    return err.message || err.responseText || 'הבקשה נכשלה. בדוק את יומן השגיאות של NodeBB.';
  }

  function showMessage(message, type) {
    $message
      .removeClass('d-none alert-success alert-danger alert-warning alert-info')
      .addClass(`alert-${type || 'info'}`)
      .text(message);
    $message[0].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function hideMessage() {
    $message.addClass('d-none').text('');
  }

  function setEmpty($container, icon, message, error) {
    $container.empty().append(
      $('<div>', { class: `ve-empty-state${error ? ' ve-error' : ''}` })
        .append($('<i>', { class: `fa ${icon}`, 'aria-hidden': 'true' }))
        .append($('<span>').text(message))
    );
  }

  function avatarInitial(name) {
    const clean = String(name || '').trim();
    return clean ? Array.from(clean)[0].toUpperCase() : '?';
  }

  function setBusy($button, busy, busyText) {
    if (busy) {
      $button.data('old-html', $button.html());
      $button.prop('disabled', true).html(`<span class="ve-spinner" aria-hidden="true"></span> ${busyText || 'שומר…'}`);
    } else {
      const previous = $button.data('old-html');
      if (previous) {
        $button.html(previous);
      }
      $button.prop('disabled', false);
    }
  }

  function renderUserSearchResults(items) {
    const $results = $('#video-exception-user-results').empty();
    $('#video-exception-user-search').attr('aria-expanded', items.length > 0 ? 'true' : 'false');

    if (!items.length) {
      setEmpty($results, 'fa-user-slash', 'לא נמצאו משתמשים מתאימים. נסה חיפוש אחר.');
      return;
    }

    items.forEach((user) => {
      const username = String(user.username || 'משתמש');
      const $button = $('<button>', {
        type: 'button',
        class: 've-result-item video-exception-grant-user',
        role: 'option',
        'aria-label': `הענק הרשאת סרטונים למשתמש ${username}`,
      }).attr('data-uid', String(user.uid));

      const $main = $('<span>', { class: 've-result-main' });
      $('<span>', { class: 've-result-avatar', text: avatarInitial(username), 'aria-hidden': 'true' }).appendTo($main);
      const $name = $('<span>', { class: 've-result-name' });
      $('<span>').text(username).appendTo($name);
      $('<span>', { class: 've-result-subtitle', text: 'משתמש בפורום' }).appendTo($name);
      $name.appendTo($main);
      $main.appendTo($button);

      $('<span>', { class: 've-result-action' })
        .append($('<i>', { class: 'fa fa-plus', 'aria-hidden': 'true' }))
        .append(document.createTextNode(' הוסף'))
        .appendTo($button);
      $results.append($button);
    });
  }

  function renderGroupSearchResults(items) {
    const $results = $('#video-exception-group-results').empty();
    $('#video-exception-group-search').attr('aria-expanded', items.length > 0 ? 'true' : 'false');

    if (!items.length) {
      setEmpty($results, 'fa-users-slash', 'לא נמצאו קבוצות מתאימות. נסה חיפוש אחר.');
      return;
    }

    items.forEach((group) => {
      const name = String(group.name || '');
      const displayName = String(group.displayName || name);
      const $button = $('<button>', {
        type: 'button',
        class: 've-result-item video-exception-grant-group',
        role: 'option',
        'aria-label': `הענק הרשאת סרטונים לקבוצה ${displayName}`,
      }).attr('data-group-name', name);

      const $main = $('<span>', { class: 've-result-main' });
      $('<span>', { class: 've-result-avatar', text: 'ק', 'aria-hidden': 'true' }).appendTo($main);
      const $name = $('<span>', { class: 've-result-name' });
      $('<span>').text(displayName).appendTo($name);
      $('<span>', {
        class: 've-result-subtitle',
        text: `${Number(group.memberCount) || 0} חברים · הרשאה לכל חברי הקבוצה`,
      }).appendTo($name);
      $name.appendTo($main);
      $main.appendTo($button);

      $('<span>', { class: 've-result-action' })
        .append($('<i>', { class: 'fa fa-plus', 'aria-hidden': 'true' }))
        .append(document.createTextNode(' הוסף'))
        .appendTo($button);
      $results.append($button);
    });
  }

  function renderUsers(users) {
    $users.empty();
    $('#video-exception-user-count, #video-exception-user-badge').text(String(users.length));

    if (!users.length) {
      $users.append(
        $('<div>', { class: 've-list-empty' })
          .append($('<i>', { class: 'fa fa-user-check', 'aria-hidden': 'true' }))
          .append($('<strong>').text('אין משתמשים מורשים עדיין'))
          .append($('<span>').text('אפשר להוסיף משתמש דרך החיפוש שמעל הרשימה.'))
      );
      return;
    }

    users.forEach((user) => {
      const username = String(user.username || 'משתמש לא ידוע');
      const $row = $('<div>', { class: 've-grant-row' });
      $('<span>', { class: 've-grant-avatar', text: avatarInitial(username), 'aria-hidden': 'true' }).appendTo($row);
      const $meta = $('<div>', { class: 've-grant-meta' });
      $('<span>', { class: 've-grant-name', text: username }).appendTo($meta);
      $('<span>', { class: 've-grant-description', text: 'הרשאה אישית' }).appendTo($meta);
      $meta.appendTo($row);
      $('<button>', {
        type: 'button',
        class: 've-remove-button video-exception-remove-user',
        title: `הסר הרשאה מ-${username}`,
        'aria-label': `הסר הרשאה מ-${username}`,
      }).attr('data-uid', String(user.uid))
        .append($('<i>', { class: 'fa fa-trash-can', 'aria-hidden': 'true' }))
        .append(document.createTextNode(' הסר'))
        .appendTo($row);
      $users.append($row);
    });
  }

  function renderGroups(groups) {
    $groups.empty();
    $('#video-exception-group-count, #video-exception-group-badge').text(String(groups.length));

    if (!groups.length) {
      $groups.append(
        $('<div>', { class: 've-list-empty' })
          .append($('<i>', { class: 'fa fa-users', 'aria-hidden': 'true' }))
          .append($('<strong>').text('אין קבוצות מורשות עדיין'))
          .append($('<span>').text('אפשר להוסיף קבוצה דרך החיפוש שמעל הרשימה.'))
      );
      return;
    }

    groups.forEach((group) => {
      const name = String(group.name || '');
      const displayName = String(group.displayName || name);
      const $row = $('<div>', { class: 've-grant-row' });
      $('<span>', { class: 've-grant-avatar ve-picker-group', text: '' })
        .append($('<i>', { class: 'fa fa-users', 'aria-hidden': 'true' }))
        .appendTo($row);
      const $meta = $('<div>', { class: 've-grant-meta' });
      $('<span>', { class: 've-grant-name', text: displayName }).appendTo($meta);
      const countText = group.exists === false
        ? 'הקבוצה לא נמצאה בפורום'
        : `${Number(group.memberCount) || 0} חברים · ההרשאה חלה גם על חברים חדשים`;
      $('<span>', { class: 've-grant-description', text: countText }).appendTo($meta);
      $meta.appendTo($row);
      $('<button>', {
        type: 'button',
        class: 've-remove-button video-exception-remove-group',
        title: `הסר הרשאה מהקבוצה ${displayName}`,
        'aria-label': `הסר הרשאה מהקבוצה ${displayName}`,
      }).attr('data-group-name', name)
        .append($('<i>', { class: 'fa fa-trash-can', 'aria-hidden': 'true' }))
        .append(document.createTextNode(' הסר'))
        .appendTo($row);
      $groups.append($row);
    });
  }

  function loadConfig() {
    api.get('/plugins/video-exception/config', {}, (err, data) => {
      if (err) {
        showMessage(errorText(err), 'danger');
        return;
      }
      const result = unwrap(data);
      renderUsers(Array.isArray(result.users) ? result.users : []);
      renderGroups(Array.isArray(result.groups) ? result.groups : []);
      renderExtensions(Array.isArray(result.videoExtensions) ? result.videoExtensions : []);
    });
  }

  function renderExtensions(active) {
    extensions = active;
    // An extension that was just turned off stays visible, so it can be turned on again.
    shownExtensions = [...new Set([...COMMON_EXTENSIONS, ...shownExtensions, ...active])];
    $('#video-exception-extension-count').text(String(active.length));
    $('#video-exception-extensions').empty().append(shownExtensions.map((extension) => {
      const on = active.includes(extension);
      return $('<button>', {
        type: 'button',
        class: `ve-extension${on ? ' is-on' : ''}`,
        'aria-pressed': String(on),
        'data-extension': extension,
      })
        .append($('<i>', { class: `fa ${on ? 'fa-check' : 'fa-plus'}`, 'aria-hidden': 'true' }))
        .append($('<bdi>', { dir: 'ltr' }).text(extension));
    }));
  }

  function saveExtensions(next, message, done) {
    hideMessage();
    const $controls = $('#video-exception-extensions button, #video-exception-extension-form button').prop('disabled', true);
    api.put('/plugins/video-exception/extensions', { extensions: next }, (err, data) => {
      $controls.prop('disabled', false);
      if (err) {
        showMessage(errorText(err), 'danger');
        return;
      }
      renderExtensions(unwrap(data).videoExtensions);
      showMessage(message, 'success');
      if (done) {
        done();
      }
    });
  }

  function searchUsers(query) {
    const $results = $('#video-exception-user-results');
    if (query.length < 2) {
      setEmpty($results, 'fa-magnifying-glass', 'הקלד לפחות שתי אותיות כדי לחפש משתמש.');
      $('#video-exception-user-search').attr('aria-expanded', 'false');
      return;
    }
    $results.html('<div class="ve-list-loading"><span class="ve-spinner"></span> מחפש משתמשים…</div>');
    api.get('/plugins/video-exception/users/search', { query }, (err, data) => {
      if (String($('#video-exception-user-search').val() || '').trim() !== query) {
        return;
      }
      if (err) {
        setEmpty($results, 'fa-triangle-exclamation', 'טעינת המשתמשים נכשלה.', true);
        showMessage(errorText(err), 'danger');
        return;
      }
      const result = unwrap(data);
      renderUserSearchResults(Array.isArray(result.users) ? result.users : []);
    });
  }

  function searchGroups(query) {
    const $results = $('#video-exception-group-results');
    if (!query) {
      setEmpty($results, 'fa-users', 'הקלד שם קבוצה כדי לראות קבוצות מתאימות.');
      $('#video-exception-group-search').attr('aria-expanded', 'false');
      return;
    }
    $results.html('<div class="ve-list-loading"><span class="ve-spinner"></span> מחפש קבוצות…</div>');
    api.get('/plugins/video-exception/groups/search', { query }, (err, data) => {
      if (String($('#video-exception-group-search').val() || '').trim() !== query) {
        return;
      }
      if (err) {
        setEmpty($results, 'fa-triangle-exclamation', 'טעינת הקבוצות נכשלה.', true);
        showMessage(errorText(err), 'danger');
        return;
      }
      const result = unwrap(data);
      renderGroupSearchResults(Array.isArray(result.groups) ? result.groups : []);
    });
  }

  function resetSearch(type) {
    if (type === 'user') {
      $('#video-exception-user-search').val('').trigger('focus');
      setEmpty($('#video-exception-user-results'), 'fa-magnifying-glass', 'הקלד לפחות שתי אותיות כדי לחפש משתמש.');
    } else {
      $('#video-exception-group-search').val('').trigger('focus');
      setEmpty($('#video-exception-group-results'), 'fa-users', 'הקלד שם קבוצה כדי לראות קבוצות מתאימות.');
    }
  }

  function grantUser(uid, $button) {
    hideMessage();
    setBusy($button, true, 'מוסיף…');
    api.post('/plugins/video-exception/users', { uid: Number(uid) }, (err, data) => {
      if (err) {
        setBusy($button, false);
        showMessage(errorText(err), 'danger');
        return;
      }
      const result = unwrap(data);
      showMessage(`ההרשאה ניתנה למשתמש ${result.username || ''}.`, 'success');
      resetSearch('user');
      loadConfig();
    });
  }

  function grantGroup(name, $button) {
    hideMessage();
    setBusy($button, true, 'מוסיף…');
    api.post('/plugins/video-exception/groups', { name }, (err, data) => {
      if (err) {
        setBusy($button, false);
        showMessage(errorText(err), 'danger');
        return;
      }
      const result = unwrap(data);
      showMessage(`ההרשאה ניתנה לקבוצה ${result.displayName || result.name || name}.`, 'success');
      resetSearch('group');
      loadConfig();
    });
  }

  function init() {
    $message = $('#video-exception-message');
    $users = $('#video-exception-users');
    $groups = $('#video-exception-groups');
    shownExtensions = [];
    loadConfig();
    setEmpty($('#video-exception-user-results'), 'fa-magnifying-glass', 'הקלד לפחות שתי אותיות כדי לחפש משתמש.');
    setEmpty($('#video-exception-group-results'), 'fa-users', 'הקלד שם קבוצה כדי לראות קבוצות מתאימות.');

    $('#video-exception-refresh').on('click', () => {
      hideMessage();
      loadConfig();
    });

    $('#video-exception-user-search').on('input', function () {
      const query = String($(this).val() || '').trim();
      clearTimeout(timers.users);
      timers.users = setTimeout(() => searchUsers(query), 260);
    });

    $('#video-exception-group-search').on('input', function () {
      const query = String($(this).val() || '').trim();
      clearTimeout(timers.groups);
      timers.groups = setTimeout(() => searchGroups(query), 260);
    });

    $('#video-exception-user-results').on('click', '.video-exception-grant-user', function () {
      const uid = Number($(this).attr('data-uid'));
      if (Number.isSafeInteger(uid) && uid > 0) {
        grantUser(uid, $(this));
      }
    });

    $('#video-exception-group-results').on('click', '.video-exception-grant-group', function () {
      const name = String($(this).attr('data-group-name') || '').trim();
      if (name) {
        grantGroup(name, $(this));
      }
    });

    $('#video-exception-extensions').on('click', '.ve-extension', function () {
      const extension = $(this).attr('data-extension');
      if (extensions.includes(extension)) {
        saveExtensions(extensions.filter(item => item !== extension), `הסיומת ${extension} כובתה.`);
      } else {
        saveExtensions(extensions.concat(extension), `הסיומת ${extension} הופעלה.`);
      }
    });

    $('#video-exception-extension-form').on('submit', (event) => {
      event.preventDefault();
      const $input = $('#video-exception-extension-input');
      const extension = String($input.val() || '').trim();
      if (extension) {
        saveExtensions(extensions.concat(extension), `הסיומת ${extension} נוספה.`, () => $input.val(''));
      }
    });

    $users.on('click', '.video-exception-remove-user', function () {
      const uid = String($(this).attr('data-uid') || '').trim();
      if (!/^\d+$/.test(uid)) {
        showMessage('לא ניתן לזהות את המשתמש להסרה.', 'danger');
        return;
      }
      const $button = $(this);
      setBusy($button, true, 'מסיר…');
      api.del(`/plugins/video-exception/users/${encodeURIComponent(uid)}`, {}, (err) => {
        if (err) {
          setBusy($button, false);
          showMessage(errorText(err), 'danger');
          return;
        }
        showMessage('ההרשאה האישית הוסרה.', 'success');
        loadConfig();
      });
    });

    $groups.on('click', '.video-exception-remove-group', function () {
      const name = String($(this).attr('data-group-name') || '').trim();
      if (!name) {
        showMessage('לא ניתן לזהות את הקבוצה להסרה.', 'danger');
        return;
      }
      const $button = $(this);
      setBusy($button, true, 'מסיר…');
      api.del(`/plugins/video-exception/groups/${encodeURIComponent(name)}`, {}, (err) => {
        if (err) {
          setBusy($button, false);
          showMessage(errorText(err), 'danger');
          return;
        }
        showMessage('הרשאת הקבוצה הוסרה. חבריה כפופים שוב להגדרות הכלליות, אלא אם יש להם הרשאה אישית.', 'success');
        loadConfig();
      });
    });
  }

  return { init };
});
