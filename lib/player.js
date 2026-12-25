'use strict';

const Store = require('./store');

// Formats that browsers can play. Other videos stay a download link.
const PLAYABLE = /\.(?:mp4|m4v|webm|ogv|mov)$/i;
const LINK = /<a\s[^>]*?href="([^"]*\/assets\/uploads\/files\/[^"]+)"[^>]*>[\s\S]*?<\/a>/gi;

const escapeHtml = text => String(text).replace(/[&<>"']/g, character => '&#' + character.charCodeAt(0) + ';');

// The stored file name, only for links to files on this forum.
function localName(url, site) {
    try {
        const target = new URL(url.replace(/&amp;/g, '&'), site.origin);
        const base = site.pathname.replace(/\/$/, '') + '/assets/uploads/files/';
        if (target.host !== site.host || !target.pathname.startsWith(base)) return '';
        return decodeURIComponent(target.pathname.slice(base.length));
    } catch {
        return '';
    }
}

async function render(html, siteUrl, withPlayer) {
    const site = new URL(siteUrl);
    const names = [...new Set([...html.matchAll(LINK)]
        .map(match => localName(match[1], site))
        .filter(Store.isVideoName))];
    if (!names.length) return html;
    const records = await Promise.all(names.map(Store.getHeld));
    const held = new Map(names.map((name, index) => [name, records[index]]));

    return html.replace(LINK, (link, url) => {
        const name = localName(url, site);
        if (!held.has(name)) return link;
        const record = held.get(name);
        if (record) {
            const text = record.status === 'pending' ? 'הסרטון ממתין לאישור מנהל' : 'הסרטון לא אושר';
            return '<span class="ve-held">' + text + ': <bdi>' + escapeHtml(record.title) + '</bdi></span>';
        }
        if (!withPlayer || !PLAYABLE.test(name)) return link;
        return '<video class="ve-player" controls playsinline preload="metadata" src="' + url + '"></video>' + link;
    });
}

module.exports = { render };
