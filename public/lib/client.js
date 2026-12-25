'use strict';

// Offers a permission request when the forum refuses a video upload.
$(document).on('ajaxError', function (event, xhr, settings) {
    if (!settings || !/\/api\/post\/upload(?:\?|$)/.test(settings.url || '')) return;
    const state = xhr.getResponseHeader('x-video-permission');
    if (state !== 'open' && state !== 'pending' && state !== 'declined') return;

    require(['bootbox', 'api', 'alerts'], function (bootbox, api, alerts) {
        if (state === 'pending') return alerts.info('בקשת ההרשאה שלך כבר נשלחה וממתינה לטיפול.');
        if (state === 'declined') return alerts.info('בקשת ההרשאה האחרונה שלך לא אושרה. אפשר לבקש שוב שבוע אחרי הדחייה.');

        const form = $('<div dir="rtl" class="ve-request"></div>').append(
            $('<p></p>').text(xhr.responseJSON && xhr.responseJSON.status && xhr.responseJSON.status.message || ''),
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
});
