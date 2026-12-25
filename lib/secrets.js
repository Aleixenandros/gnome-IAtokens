// SPDX-License-Identifier: Apache-2.0
//
// The DeepSeek API key, in the GNOME keyring.

import Gio from 'gi://Gio';
import Secret from 'gi://Secret';

Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');
Gio._promisify(Secret, 'password_store', 'password_store_finish');
Gio._promisify(Secret, 'password_clear', 'password_clear_finish');

const ATTRIBUTES = {provider: 'deepseek'};

function schema() {
    return new Secret.Schema('org.gnome.shell.extensions.ia-tokens',
        Secret.SchemaFlags.NONE, {provider: Secret.SchemaAttributeType.STRING});
}

/** @returns {Promise<string|null>} */
export function loadKey(cancellable = null) {
    return Secret.password_lookup(schema(), ATTRIBUTES, cancellable);
}

/**
 * Save the key, or remove it if it is empty.
 *
 * @param {Gio.Settings} settings
 * @param {string} key
 */
export async function saveKey(settings, key) {
    if (key) {
        await Secret.password_store(schema(), ATTRIBUTES, Secret.COLLECTION_DEFAULT,
            'IA Tokens: DeepSeek', key, null);
    } else {
        await Secret.password_clear(schema(), ATTRIBUTES, null);
    }
    settings.set_int64('deepseek-key-serial', key ? Date.now() : 0);
}

/** Version 1 kept the key in plain text in the settings. */
export async function migrateKey(settings) {
    const key = settings.get_string('deepseek-api-key');
    if (!key)
        return;
    if (settings.get_int64('deepseek-key-serial') === 0)
        await saveKey(settings, key);
    settings.reset('deepseek-api-key');
}
