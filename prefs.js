// SPDX-License-Identifier: Apache-2.0

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {CLI_PROVIDERS, fetchDeepSeek} from './lib/providers.js';
import {loadKey, saveKey} from './lib/secrets.js';

function shortPath(path) {
    const home = GLib.get_home_dir();
    return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

export default class IATokensPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // libadwaita only keeps the window: the settings must live as long.
        window._settings = settings;

        const page = new Adw.PreferencesPage();
        page.add(this._servicesGroup(settings));
        page.add(this._deepSeekGroup(window, settings));
        page.add(this._displayGroup(settings));
        page.add(this._notificationsGroup(settings));
        window.add(page);
    }

    _switch(settings, key, title, subtitle = '') {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _spin(settings, key, title, subtitle, [lower, upper, step]) {
        const row = new Adw.SpinRow({
            title, subtitle,
            adjustment: new Gtk.Adjustment({lower, upper, step_increment: step}),
        });
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _servicesGroup(settings) {
        const group = new Adw.PreferencesGroup({
            title: _('Plans'),
            description: _('The limits are requested from each tool, using the account you are signed in with. This does not use any tokens.'),
        });
        for (const provider of CLI_PROVIDERS) {
            const path = provider.find();
            const row = this._switch(settings, provider.setting, provider.tool, path
                ? shortPath(path)
                // Translators: %s is a command, such as "codex".
                : _('Not installed: the “%s” command was not found').format(provider.program));
            row.sensitive = path !== null;
            group.add(row);
        }
        return group;
    }

    _deepSeekGroup(window, settings) {
        const group = new Adw.PreferencesGroup({
            title: 'DeepSeek',
            description: _('Shows the balance of your account. The key is saved in the GNOME keyring. Leave it empty to remove it.'),
        });
        const row = new Adw.PasswordEntryRow({title: _('API key'), show_apply_button: true});
        group.add(row);

        const toast = title => window.add_toast(new Adw.Toast({title, use_markup: false}));
        if (settings.get_int64('deepseek-key-serial') !== 0) {
            loadKey().then(key => {
                // Setting the text would show the apply button.
                row.show_apply_button = false;
                row.text = key ?? '';
                row.show_apply_button = true;
            }).catch(error => toast(error.message));
        }

        row.connect('apply', async () => {
            const key = row.text.trim();
            try {
                if (key)
                    await fetchDeepSeek(key);
                await saveKey(settings, key);
                toast(key ? _('Key saved') : _('Key removed'));
            } catch (error) {
                toast(error.code === 'bad-key'
                    ? _('DeepSeek does not accept this key, so it was not saved')
                    : _('The key was not saved: %s').format(error.message));
            }
        });
        return group;
    }

    _displayGroup(settings) {
        const group = new Adw.PreferencesGroup({title: _('Display')});
        group.add(this._switch(settings, 'show-percentage', _('Percentages in the top bar'),
            _('Next to the bar of each plan, which shows its most used limit')));
        group.add(this._switch(settings, 'show-pace', _('Pace mark'),
            _('A line on each bar at how much of the period has passed. If the bar goes past it, at this rate the limit will run out before it renews')));
        group.add(this._spin(settings, 'refresh-interval', _('Minutes between updates'),
            _('Opening the menu also updates the figures'), [5, 240, 5]));
        return group;
    }

    _notificationsGroup(settings) {
        const group = new Adw.PreferencesGroup({title: _('Notifications')});
        group.add(this._switch(settings, 'enable-notifications', _('Notify about the limits'),
            _('When a limit is close, when it is reached and when it is available again')));
        group.add(this._spin(settings, 'notify-threshold', _('A limit is close from (%)'),
            _('Its bar also changes colour'), [50, 99, 5]));
        return group;
    }
}
