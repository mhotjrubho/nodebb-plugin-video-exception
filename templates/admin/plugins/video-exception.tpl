<div id="video-exception-page" class="ve-page" dir="rtl" lang="he">
    <header class="ve-header">
        <h1>הרשאות העלאת סרטונים</h1>
        <p>המשתמשים והקבוצות שכאן יכולים להעלות סרטונים בפוסטים גם כשהם חסומים בהגדרות הפורום. מגבלת הגודל והרשאות ההעלאה הרגילות ממשיכות לחול.</p>
    </header>

    <div class="ve-message" id="ve-message" role="status" aria-live="polite" hidden></div>

    <div class="ve-columns">
        <section class="ve-card" data-kind="users">
            <div class="ve-card-heading">
                <h2>משתמשים</h2>
                <span class="ve-count"></span>
            </div>
            <label for="ve-users-search">הוספת משתמש</label>
            <input id="ve-users-search" class="ve-search" type="search" autocomplete="off" maxlength="80" placeholder="שם משתמש, לפחות שתי אותיות">
            <ul class="ve-results" aria-label="תוצאות חיפוש משתמשים" hidden></ul>
            <ul class="ve-list" aria-label="משתמשים מורשים"></ul>
        </section>

        <section class="ve-card" data-kind="groups">
            <div class="ve-card-heading">
                <h2>קבוצות</h2>
                <span class="ve-count"></span>
            </div>
            <label for="ve-groups-search">הוספת קבוצה</label>
            <input id="ve-groups-search" class="ve-search" type="search" autocomplete="off" maxlength="80" placeholder="שם קבוצה">
            <ul class="ve-results" aria-label="תוצאות חיפוש קבוצות" hidden></ul>
            <ul class="ve-list" aria-label="קבוצות מורשות"></ul>
        </section>
    </div>

    <form class="ve-card" id="ve-extensions-form">
        <div class="ve-card-heading">
            <h2>סיומות וידאו</h2>
        </div>
        <label for="ve-extensions">הסיומות שמותר למורשים להעלות, מופרדות בפסיקים</label>
        <div class="ve-extensions-row">
            <input id="ve-extensions" type="text" dir="ltr" autocomplete="off" spellcheck="false">
            <button class="ve-button ve-button-primary" type="submit">שמירת סיומות</button>
        </div>
    </form>
</div>
