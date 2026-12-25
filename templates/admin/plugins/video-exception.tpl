<div id="video-exception-page" class="ve-page" dir="rtl">
  <header class="ve-hero">
    <div class="ve-hero-icon" aria-hidden="true"><i class="fa fa-shield-halved"></i></div>
    <div class="ve-hero-content">
      <div class="ve-eyebrow">הגדרות העלאת קבצים</div>
      <h1>ניהול הרשאות לסרטונים</h1>
      <p>בחר משתמשים או קבוצות שיוכלו להעלות סרטונים בפוסטים. כל השאר יישארו כפופים לחסימה הכללית של NodeBB.</p>
    </div>
    <button id="video-exception-refresh" type="button" class="btn ve-refresh">
      <i class="fa fa-rotate-left"></i><span>רענון</span>
    </button>
  </header>

  <div class="ve-stats" aria-label="סיכום הרשאות">
    <div class="ve-stat-card">
      <span class="ve-stat-icon ve-stat-users"><i class="fa fa-user-check"></i></span>
      <div><span class="ve-stat-label">משתמשים מורשים</span><strong id="video-exception-user-count">0</strong></div>
    </div>
    <div class="ve-stat-card">
      <span class="ve-stat-icon ve-stat-groups"><i class="fa fa-users"></i></span>
      <div><span class="ve-stat-label">קבוצות מורשות</span><strong id="video-exception-group-count">0</strong></div>
    </div>
    <div class="ve-stat-card">
      <span class="ve-stat-icon ve-stat-video"><i class="fa fa-film"></i></span>
      <div><span class="ve-stat-label">סיומות מאושרות בחריג</span><strong id="video-exception-extension-count">0</strong></div>
    </div>
  </div>

  <div id="video-exception-message" class="alert d-none" role="status" aria-live="polite"></div>

  <section class="ve-panel">
    <div class="ve-section-heading">
      <div>
        <span class="ve-section-kicker">ניהול הרשאות</span>
        <h2>למי לאפשר העלאת סרטונים?</h2>
        <p>חפש ובחר משתמש או קבוצה קיימים. אין צורך להכיר מזהי UID.</p>
      </div>
    </div>

    <div class="ve-picker-grid">
      <section class="ve-picker-card" aria-labelledby="ve-user-heading">
        <div class="ve-picker-title">
          <span class="ve-picker-icon ve-picker-user"><i class="fa fa-user-plus"></i></span>
          <div><h3 id="ve-user-heading">משתמש ספציפי</h3><p>הרשאה לחשבון אחד בלבד</p></div>
        </div>
        <label for="video-exception-user-search" class="form-label">חיפוש משתמש</label>
        <div class="ve-search-wrap">
          <i class="fa fa-magnifying-glass" aria-hidden="true"></i>
          <input id="video-exception-user-search" type="search" class="form-control" autocomplete="off" maxlength="80" placeholder="הקלד שם משתמש…" aria-controls="video-exception-user-results" aria-expanded="false" />
        </div>
        <div class="ve-helper">הקלד לפחות שתי אותיות ובחר משתמש מתוך תוצאות החיפוש.</div>
        <div id="video-exception-user-results" class="ve-results" role="listbox" aria-label="תוצאות חיפוש משתמשים">
          <div class="ve-empty-state"><i class="fa fa-magnifying-glass"></i><span>תוצאות החיפוש יוצגו כאן</span></div>
        </div>
      </section>

      <section class="ve-picker-card" aria-labelledby="ve-group-heading">
        <div class="ve-picker-title">
          <span class="ve-picker-icon ve-picker-group"><i class="fa fa-users"></i></span>
          <div><h3 id="ve-group-heading">קבוצה שלמה</h3><p>כל חברי הקבוצה, גם בעתיד</p></div>
        </div>
        <label for="video-exception-group-search" class="form-label">חיפוש קבוצה</label>
        <div class="ve-search-wrap">
          <i class="fa fa-magnifying-glass" aria-hidden="true"></i>
          <input id="video-exception-group-search" type="search" class="form-control" autocomplete="off" maxlength="80" placeholder="הקלד שם קבוצה…" aria-controls="video-exception-group-results" aria-expanded="false" />
        </div>
        <div class="ve-helper">בחר קבוצה מרשימת הקבוצות הקיימות בפורום.</div>
        <div id="video-exception-group-results" class="ve-results" role="listbox" aria-label="תוצאות חיפוש קבוצות">
          <div class="ve-empty-state"><i class="fa fa-users"></i><span>תוצאות החיפוש יוצגו כאן</span></div>
        </div>
      </section>
    </div>
  </section>

  <section class="ve-panel ve-access-panel">
    <div class="ve-section-heading ve-list-heading">
      <div>
        <span class="ve-section-kicker">רשימת גישה</span>
        <h2>מי מורשה כרגע?</h2>
        <p>אפשר להסיר הרשאה בכל עת. ההגדרה מתעדכנת מיד.</p>
      </div>
      <span class="ve-live-label"><i class="fa fa-check" aria-hidden="true"></i> כל שינוי נשמר מיד</span>
    </div>

    <div class="ve-grants-grid">
      <section class="ve-grant-section">
        <div class="ve-grant-header">
          <span class="ve-grant-heading-icon ve-picker-user"><i class="fa fa-user-check"></i></span>
          <h3>משתמשים</h3>
          <span id="video-exception-user-badge" class="ve-count-badge">0</span>
        </div>
        <div id="video-exception-users" class="ve-grant-list">
          <div class="ve-list-loading"><span class="ve-spinner"></span> טוען משתמשים מורשים…</div>
        </div>
      </section>

      <section class="ve-grant-section">
        <div class="ve-grant-header">
          <span class="ve-grant-heading-icon ve-picker-group"><i class="fa fa-users"></i></span>
          <h3>קבוצות</h3>
          <span id="video-exception-group-badge" class="ve-count-badge">0</span>
        </div>
        <div id="video-exception-groups" class="ve-grant-list">
          <div class="ve-list-loading"><span class="ve-spinner"></span> טוען קבוצות מורשות…</div>
        </div>
      </section>
    </div>
  </section>

  <section class="ve-panel">
    <div class="ve-section-heading">
      <div>
        <span class="ve-section-kicker">הגדרות</span>
        <h2>אילו סוגי סרטונים מותרים?</h2>
        <p>לחץ על סיומת כדי להפעיל או לכבות אותה. ההגדרה חלה על כל המורשים.</p>
      </div>
    </div>

    <div id="video-exception-extensions" class="ve-extensions" role="group" aria-label="סיומות וידאו"></div>

    <form id="video-exception-extension-form" class="ve-extension-form">
      <label for="video-exception-extension-input" class="form-label">הוספת סיומת אחרת</label>
      <div class="ve-extension-row">
        <input id="video-exception-extension-input" type="text" class="form-control" dir="ltr" autocomplete="off" spellcheck="false" maxlength="12" placeholder=".mts" />
        <button type="submit" class="btn ve-extension-add"><i class="fa fa-plus" aria-hidden="true"></i> הוסף</button>
      </div>
      <div class="ve-helper">אפשר להוסיף סיומות וידאו מוכרות בלבד.</div>
    </form>
  </section>

  <footer class="ve-footnote">
    <i class="fa fa-circle-info" aria-hidden="true"></i>
    <p><strong>שימו לב:</strong> ההרשאה מתייחסת להעלאת סרטונים בפוסטים בלבד. היא אינה משנה את הגדרות גודל הקובץ או את הרשאות ההעלאה הרגילות. הקבוצות המובנות של המערכת לא מוצעות לבחירה, כדי למנוע פתיחה לא מכוונת לכלל המשתמשים.</p>
  </footer>
</div>
