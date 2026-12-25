<div id="video-exception-page" class="ve-page" dir="rtl" lang="he">
    <header class="ve-bar">
        <h1><i class="fa fa-film" aria-hidden="true"></i> הרשאות סרטונים</h1>
        <ul class="ve-totals">
            <li><strong data-total="users">0</strong> משתמשים</li>
            <li><strong data-total="groups">0</strong> קבוצות</li>
            <li><strong data-total="blocked">0</strong> חסומים</li>
        </ul>
        <button type="button" class="ve-refresh" aria-label="רענון" title="רענון"><i class="fa fa-rotate-left" aria-hidden="true"></i></button>
    </header>

    <div class="ve-tabs" role="tablist">
        <button type="button" role="tab" id="ve-tab-access" aria-controls="ve-panel-access" aria-selected="true">מורשים</button>
        <button type="button" role="tab" id="ve-tab-requests" aria-controls="ve-panel-requests" aria-selected="false">ממתינים <span class="ve-badge" hidden>0</span></button>
        <button type="button" role="tab" id="ve-tab-uploads" aria-controls="ve-panel-uploads" aria-selected="false">יומן העלאות</button>
        <button type="button" role="tab" id="ve-tab-history" aria-controls="ve-panel-history" aria-selected="false">היסטוריה</button>
        <button type="button" role="tab" id="ve-tab-settings" aria-controls="ve-panel-settings" aria-selected="false">הגדרות</button>
    </div>

    <div id="ve-message" class="ve-message" role="status" aria-live="polite" hidden></div>

    <section id="ve-panel-access" class="ve-panel" role="tabpanel" aria-labelledby="ve-tab-access">
        <label for="ve-search" class="ve-label">הוספה, חסימה או בדיקה של משתמש או קבוצה</label>
        <input id="ve-search" type="search" autocomplete="off" maxlength="80" placeholder="הקלד לפחות שתי אותיות">
        <ul id="ve-results" class="ve-list ve-results" aria-label="תוצאות חיפוש" hidden></ul>
        <ul id="ve-access" class="ve-list" aria-label="משתמשים וקבוצות מורשים"></ul>
        <div id="ve-blocked-section" hidden>
            <h2>חסומים</h2>
            <ul id="ve-blocked" class="ve-list" aria-label="משתמשים חסומים"></ul>
        </div>
    </section>

    <section id="ve-panel-requests" class="ve-panel" role="tabpanel" aria-labelledby="ve-tab-requests" hidden>
        <h2>סרטונים לאישור</h2>
        <ul id="ve-held" class="ve-list"></ul>
        <h2>בקשות הרשאה</h2>
        <ul id="ve-requests" class="ve-list"></ul>
    </section>

    <section id="ve-panel-uploads" class="ve-panel" role="tabpanel" aria-labelledby="ve-tab-uploads" hidden>
        <ul id="ve-uploads" class="ve-list"></ul>
        <nav class="ve-pager" aria-label="עמודים ביומן ההעלאות" hidden></nav>
    </section>

    <section id="ve-panel-history" class="ve-panel" role="tabpanel" aria-labelledby="ve-tab-history" hidden>
        <ul id="ve-history" class="ve-list"></ul>
        <nav class="ve-pager" aria-label="עמודים בהיסטוריה" hidden></nav>
    </section>

    <section id="ve-panel-settings" class="ve-panel" role="tabpanel" aria-labelledby="ve-tab-settings" hidden>
        <h2>סיומות מותרות</h2>
        <div id="ve-extensions" class="ve-extensions" role="group" aria-label="סיומות וידאו"></div>
        <form id="ve-extension-form" class="ve-inline">
            <input type="text" dir="ltr" autocomplete="off" spellcheck="false" maxlength="12" placeholder=".mts" aria-label="סיומת וידאו נוספת">
            <button type="submit" class="ve-button">הוספת סיומת</button>
        </form>

        <h2>למשתמשים בפורום</h2>
        <label class="ve-check"><input type="checkbox" id="ve-player"> להציג נגן וידאו בתוך הפוסט</label>
        <label class="ve-check"><input type="checkbox" id="ve-approval"> מי שאין לו הרשאה יכול להעלות סרטון, והוא יוצג אחרי אישור מנהל</label>
        <label class="ve-check"><input type="checkbox" id="ve-requests-enabled"> לאפשר למשתמשים לבקש הרשאה קבועה</label>
        <form id="ve-message-form">
            <label for="ve-block-message" class="ve-label">ההודעה למי שההעלאה שלו נחסמה</label>
            <textarea id="ve-block-message" rows="2" maxlength="300"></textarea>
            <button type="submit" class="ve-button ve-primary">שמירת הודעה</button>
        </form>
    </section>
</div>
