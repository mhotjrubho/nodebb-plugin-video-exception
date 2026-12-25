'use strict';

// Formats that browsers can play. Other videos stay a download link.
const LINK = /<a\s[^>]*?href="((?:https?:\/\/[^"\/]+)?[^"]*?\/assets\/uploads\/files\/[^"?#]+\.(?:mp4|m4v|webm|ogv|mov))"[^>]*>[\s\S]*?<\/a>/gi;

function addPlayers(html, siteUrl) {
    const site = new URL(siteUrl);
    return html.replace(LINK, (link, url) => {
        // Only files stored on this forum.
        let target;
        try {
            target = new URL(url.replace(/&amp;/g, '&'), site.origin);
        } catch {
            return link;
        }
        const base = site.pathname.replace(/\/$/, '') + '/assets/uploads/files/';
        if (target.host !== site.host || !target.pathname.startsWith(base)) return link;
        return '<video class="ve-player" controls playsinline preload="metadata" src="' + url + '"></video>' + link;
    });
}

module.exports = { addPlayers };
