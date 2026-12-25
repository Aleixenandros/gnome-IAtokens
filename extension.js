// SPDX-License-Identifier: Apache-2.0
//
// IA Tokens: how much of your AI plan limits you have used.

import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {UsageIndicator} from './lib/indicator.js';
import {UsageMonitor} from './lib/monitor.js';
import {Notifier} from './lib/notifier.js';

export default class IATokensExtension extends Extension {
    enable() {
        const settings = this.getSettings();
        const icon = new Gio.FileIcon({
            file: this.dir.resolve_relative_path('icons/ia-tokens-symbolic.svg'),
        });
        this._monitor = new UsageMonitor(settings);
        this._notifier = new Notifier(settings, icon);
        this._monitor.connectObject('updated',
            (_monitor, provider) => this._notifier.check(provider), this);

        this._indicator = new UsageIndicator({
            settings,
            icon,
            monitor: this._monitor,
            openPreferences: () => this.openPreferences(),
        });
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator.destroy();
        this._indicator = null;
        this._monitor.disconnectObject(this);
        this._monitor.destroy();
        this._monitor = null;
        this._notifier.destroy();
        this._notifier = null;
    }
}
