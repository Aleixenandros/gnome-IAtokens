// SPDX-License-Identifier: Apache-2.0
//
// Figures and times as text.

import {gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// From here a limit is shown in red.
const CRITICAL = 0.95;

function periodName(minutes) {
    if (!minutes)
        return _('Limit');
    if (minutes === 7 * 24 * 60)
        return _('Weekly');
    if (minutes >= 28 * 24 * 60 && minutes <= 31 * 24 * 60)
        return _('Monthly');
    if (minutes % (24 * 60) === 0) {
        const days = minutes / (24 * 60);
        return ngettext('%d day', '%d days', days).format(days);
    }
    const hours = Math.round(minutes / 60);
    return ngettext('%d hour', '%d hours', hours).format(hours);
}

export function limitName(limit) {
    return [limit.scope, periodName(limit.minutes)].filter(Boolean).join(' · ');
}

export function percentage(used) {
    // 99.6 % is not a reached limit: do not round it up to 100.
    const value = used < 1 ? Math.min(Math.round(used * 100), 99) : 100;
    // Translators: a percentage, such as "43%".
    return _('%d%%').format(value);
}

/** Style class for how close a limit is, empty when it is far. */
export function levelClass(used, threshold) {
    if (used >= CRITICAL)
        return 'critical';
    return used >= threshold ? 'warning' : '';
}

function clock(time) {
    return new Date(time).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
}

/** When a limit renews: a countdown for today, the day for later. */
export function renewal(resetsAt) {
    const left = resetsAt ? resetsAt - Date.now() : 0;
    if (left <= 0)
        return '';

    if (left < DAY) {
        const minutes = Math.max(Math.round(left / MINUTE), 1);
        const hours = Math.floor(minutes / 60);
        const text = hours > 0
            // Translators: hours and minutes left, such as "2 h 10 min".
            ? _('%d h %d min').format(hours, minutes % 60)
            // Translators: minutes left, such as "12 min".
            : _('%d min').format(minutes);
        // Translators: %s is the time left, such as "2 h 10 min".
        return _('renews in %s').format(text);
    }

    const day = left < 6 * DAY ? {weekday: 'short'} : {day: 'numeric', month: 'short'};
    // Translators: %s is a day and a time, such as "Fri, 11:00".
    return _('renews %s').format(new Date(resetsAt).toLocaleString(undefined,
        {...day, hour: 'numeric', minute: '2-digit'}));
}

/** How much of the period has passed, from 0 to 1, or null if unknown. */
export function pace(limit) {
    if (!limit.resetsAt || !limit.minutes)
        return null;
    const length = limit.minutes * MINUTE;
    const elapsed = length - (limit.resetsAt - Date.now());
    return elapsed >= 0 && elapsed <= length ? elapsed / length : null;
}

export function money({amount, currency}) {
    return new Intl.NumberFormat(undefined, {style: 'currency', currency}).format(amount);
}

export function age(time) {
    const minutes = Math.floor((Date.now() - time) / MINUTE);
    if (minutes < 1)
        return _('Updated just now');
    if (minutes < 60)
        return ngettext('Updated %d minute ago', 'Updated %d minutes ago', minutes).format(minutes);
    return _('Updated at %s').format(clock(time));
}

export function errorText(provider) {
    switch (provider.error.code) {
    case 'signed-out':
        // Translators: %s is a program, such as "Claude Code".
        return _('Sign in to %s with your plan to see its limits').format(provider.tool);
    case 'bad-key':
        return _('The API key is not valid. Change it in the settings');
    default:
        return provider.data
            ? _('Could not update. These are the last figures received')
            : _('Could not get the figures. It will be tried again soon');
    }
}
