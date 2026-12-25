// SPDX-License-Identifier: Apache-2.0
//
// Tells the user once when a limit is close, once when it is reached and
// once when it can be used again.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {limitName, percentage, renewal} from './format.js';

const FAR = 0;
const CLOSE = 1;
const REACHED = 2;

export class Notifier {
    constructor(settings, icon) {
        this._settings = settings;
        this._icon = icon;
        try {
            this._notified = JSON.parse(settings.get_string('notified-limits'));
        } catch {
            this._notified = {};
        }
    }

    /** @param {object} provider with fresh figures */
    check(provider) {
        const threshold = this._settings.get_int('notify-threshold') / 100;
        for (const limit of provider.data.limits) {
            const key = `${provider.id}/${limit.id}`;
            const before = this._notified[key] ?? {level: FAR, resetsAt: null};
            const renewed = before.resetsAt !== null && before.resetsAt <= Date.now();
            const lastLevel = renewed ? FAR : before.level;

            let level = FAR;
            if (limit.used >= 1)
                level = REACHED;
            else if (limit.used >= threshold)
                level = CLOSE;

            const title = `${provider.name}: ${limitName(limit)}`;
            if (level > lastLevel) {
                const text = level === REACHED
                    ? _('Limit reached')
                    // Translators: %s is a percentage, such as "83%".
                    : _('%s used').format(percentage(limit.used));
                this._notify(title, [text, renewal(limit.resetsAt)].filter(Boolean).join(', '));
            } else if (before.level === REACHED && level === FAR) {
                this._notify(title, _('Available again'));
            }

            if (level === FAR)
                delete this._notified[key];
            else
                this._notified[key] = {level, resetsAt: limit.resetsAt};
        }

        const json = JSON.stringify(this._notified);
        if (json !== this._settings.get_string('notified-limits'))
            this._settings.set_string('notified-limits', json);
    }

    _notify(title, body) {
        if (!this._settings.get_boolean('enable-notifications'))
            return;

        if (!this._source) {
            this._source = new MessageTray.Source({title: 'IA Tokens', icon: this._icon});
            this._source.connectObject('destroy', () => (this._source = null), this);
            Main.messageTray.add(this._source);
        }
        this._source.addNotification(new MessageTray.Notification({
            source: this._source, title, body,
        }));
    }

    destroy() {
        this._source?.disconnectObject(this);
        this._source?.destroy();
        this._source = null;
        this._settings = null;
    }
}
