// SPDX-License-Identifier: Apache-2.0
//
// Runs the command line tools and talks to them with one JSON message per
// line. Everything is asynchronous: GNOME Shell never waits for them.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async');

const SIGTERM = 15;

// Where these tools are usually installed. The PATH of the graphical session
// often lacks the folders that are only added in ~/.bashrc.
const HOME_DIRS = ['.local/bin', '.npm-global/bin', '.bun/bin', '.volta/bin', 'bin'];

function extraDirs() {
    return [
        ...HOME_DIRS.map(dir => GLib.build_filenamev([GLib.get_home_dir(), dir])),
        '/usr/local/bin',
    ];
}

/**
 * @param {string} name
 * @returns {string|null} full path of an installed program
 */
export function findProgram(name) {
    const inPath = GLib.find_program_in_path(name);
    if (inPath)
        return inPath;

    return extraDirs()
        .map(dir => GLib.build_filenamev([dir, name]))
        .find(path => GLib.file_test(path, GLib.FileTest.IS_EXECUTABLE)) ?? null;
}

/** The program ended without an answer. `output` is the last text it printed. */
export class NoAnswerError extends Error {
    constructor(program, output) {
        super(output || `${program} finished without giving an answer`);
        this.name = 'NoAnswerError';
        this.output = output;
    }
}

/**
 * Start a program, send it some messages and read its answers until
 * `onMessage` returns something. The program is always stopped at the end.
 *
 * @param {string[]} argv
 * @param {object} options
 * @param {object[]} [options.send] messages written at the start
 * @param {(message: object) => *} options.onMessage returns undefined to keep reading
 * @param {boolean} [options.readErrors] also read what it prints as errors
 * @param {Gio.Cancellable} [options.cancellable]
 * @returns {Promise<*>} what `onMessage` returned
 */
export async function converse(argv, {send = [], onMessage, readErrors = false, cancellable = null}) {
    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDIN_PIPE |
            Gio.SubprocessFlags.STDOUT_PIPE |
            (readErrors ? Gio.SubprocessFlags.STDERR_MERGE : Gio.SubprocessFlags.STDERR_SILENCE),
    });
    // A private folder without projects: these tools read the settings of
    // the folder they start in.
    launcher.set_cwd(GLib.get_user_runtime_dir());
    // Tools installed with npm also need to find node.
    launcher.setenv('PATH', [
        GLib.path_get_dirname(argv[0]),
        GLib.getenv('PATH') ?? '/usr/bin',
        ...extraDirs(),
    ].join(':'), true);

    const process = launcher.spawnv(argv);
    const stdin = process.get_stdin_pipe();
    const stdout = new Gio.DataInputStream({
        base_stream: process.get_stdout_pipe(),
        close_base_stream: true,
    });

    let output = '';
    try {
        if (send.length > 0) {
            const text = send.map(message => `${JSON.stringify(message)}\n`).join('');
            stdin.write_all(new TextEncoder().encode(text), null);
        } else {
            stdin.close(null);
        }

        for (;;) {
            // eslint-disable-next-line no-await-in-loop
            const [line] = await stdout.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
            if (line === null)
                throw new NoAnswerError(argv[0], output);

            const text = new TextDecoder().decode(line);
            let message;
            try {
                message = JSON.parse(text);
            } catch {
                output = text.trim() || output;
                continue; // Not a message: some tools also print notices.
            }

            const result = onMessage(message);
            if (result !== undefined)
                return result;
        }
    } finally {
        try {
            stdin.close(null);
        } catch {
            // It had already exited.
        }
        process.send_signal(SIGTERM);
    }
}
