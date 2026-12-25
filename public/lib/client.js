'use strict';

(function () {
    const isUpload = settings => settings && /\/api\/post\/upload(?:\?|$)/.test(settings.url || '');

    function askPermission(text) {
        require(['bootbox', 'api', 'alerts'], function (bootbox, api, alerts) {
            const form = $('<div dir="rtl"></div>').append(
                $('<p></p>').text(text),
                $('<label for="ve-request-reason" class="form-label"></label>').text('למה דרושה לך ההרשאה? (לא חובה)'),
                $('<textarea id="ve-request-reason" class="form-control" rows="3" maxlength="300"></textarea>')
            );
            bootbox.dialog({
                title: 'בקשת הרשאה להעלאת סרטונים',
                message: form,
                onEscape: true,
                buttons: {
                    cancel: { label: 'ביטול', className: 'btn-light' },
                    send: {
                        label: 'שליחת בקשה',
                        className: 'btn-primary',
                        callback: function () {
                            const dialog = this;
                            api.post('/plugins/video-exception/request', { reason: form.find('textarea').val() }).then(function () {
                                dialog.modal('hide');
                                alerts.success('הבקשה נשלחה למנהלי הפורום. תקבל הודעה כשהיא תטופל.');
                            }, alerts.error);
                            return false;
                        }
                    }
                }
            });
        });
    }

    // The forum refused the video: offer a permission request.
    $(document).on('ajaxError', function (event, xhr, settings) {
        if (!isUpload(settings)) return;
        const state = xhr.getResponseHeader('x-video-permission');
        if (state === 'open') {
            askPermission(xhr.responseJSON && xhr.responseJSON.status && xhr.responseJSON.status.message || '');
        } else if (state === 'pending' || state === 'declined') {
            require(['alerts'], function (alerts) {
                alerts.info(state === 'pending' ? 'בקשת ההרשאה שלך כבר נשלחה וממתינה לטיפול.' :
                    'בקשת ההרשאה האחרונה שלך לא אושרה. אפשר לבקש שוב שבוע אחרי הדחייה.');
            });
        }
    });

    // The video was accepted and waits for an administrator.
    $(document).on('ajaxSuccess', function (event, xhr, settings) {
        if (!isUpload(settings) || xhr.getResponseHeader('x-video-permission') !== 'held') return;
        const canAsk = xhr.getResponseHeader('x-video-request') === 'open';
        require(['alerts'], function (alerts) {
            alerts.alert({
                alert_id: 'video-held',
                type: 'info',
                title: 'הסרטון ממתין לאישור',
                message: 'אפשר לפרסם את הפוסט כרגיל. הסרטון יוצג בו אחרי שמנהל יאשר אותו, ואין צורך להעלות שוב.' +
                    (canAsk ? ' לבקשת הרשאה קבועה לחץ כאן.' : ''),
                timeout: 12000,
                clickfn: canAsk ? function () { askPermission('עם הרשאה קבועה הסרטונים שלך יוצגו מיד, בלי להמתין לאישור.'); } : undefined
            });
        });
    });
}());
