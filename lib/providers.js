// SPDX-License-Identifier: Apache-2.0
//
// Where the figures come from. Each provider asks an official source and
// returns the same structure:
//
//   plan      name of the plan, or null
//   limits    [{id, minutes, scope, used, resetsAt}]
//               minutes   length of the period (300 = 5 hours), or null
//               scope     models it applies to, or null for all of them
//               used      from 0 to 1
//               resetsAt  Unix time in milliseconds, or null
//   balance   {amount, currency, available} or null
//
// This module does not import anything from GNOME Shell: the preferences and
// the tests use it too.

import GLib from 'gi://GLib';
import Soup from 'gi://Soup';
import Gio from 'gi://Gio';

import {converse, findProgram} from './process.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

const FIVE_HOURS = 5 * 60;
const WEEK = 7 * 24 * 60;

/** `code` is one of: signed-out, bad-key, failed. */
export class UsageError extends Error {
    constructor(code, message = code) {
        super(message);
        this.name = 'UsageError';
        this.code = code;
    }
}

const clamp = value => Math.min(Math.max(value, 0), 1);

function parseTime(text) {
    const time = Date.parse(text ?? '');
    return Number.isNaN(time) ? null : time;
}

function capitalize(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : null;
}

/** Limits for the same models together, the shortest period first. */
function sortLimits(limits) {
    const scopes = [...new Set(limits.map(limit => limit.scope))];
    scopes.sort((a, b) => (a !== null) - (b !== null));
    return limits.sort((a, b) =>
        scopes.indexOf(a.scope) - scopes.indexOf(b.scope) ||
        (a.minutes ?? Infinity) - (b.minutes ?? Infinity) || 0);
}

/**
 * @param {object} answer what Claude Code answers to `get_usage`
 */
export function parseClaude(answer) {
    if (!answer.rate_limits_available)
        throw new UsageError('signed-out');
    if (!answer.rate_limits)
        throw new UsageError('failed', 'Claude Code did not return any limits');

    const {limits, five_hour: session, seven_day: weekly} = answer.rate_limits;
    const periods = {session: FIVE_HOURS, weekly: WEEK};
    const entries = limits ?? [
        session && {kind: 'session', group: 'session', percent: session.utilization, resets_at: session.resets_at},
        weekly && {kind: 'weekly_all', group: 'weekly', percent: weekly.utilization, resets_at: weekly.resets_at},
    ];

    return {
        plan: capitalize(answer.subscription_type),
        limits: sortLimits(entries
            .filter(entry => typeof entry?.percent === 'number')
            .map(entry => {
                const scope = entry.scope?.model?.display_name ?? entry.scope?.surface ?? null;
                return {
                    id: [entry.kind, scope].filter(Boolean).join(':'),
                    minutes: periods[entry.group] ?? null,
                    scope,
                    used: clamp(entry.percent / 100),
                    resetsAt: parseTime(entry.resets_at),
                };
            })),
        balance: null,
    };
}

/**
 * @param {object} result what Codex answers to `account/rateLimits/read`
 */
export function parseCodex(result) {
    const buckets = Object.values(result.rateLimitsByLimitId ?? {});
    if (buckets.length === 0 && result.rateLimits)
        buckets.push(result.rateLimits);

    const limits = [];
    for (const bucket of buckets) {
        const isMain = !bucket.limitId || bucket.limitId === 'codex';
        for (const slot of ['primary', 'secondary']) {
            const window = bucket[slot];
            if (typeof window?.usedPercent !== 'number')
                continue;
            limits.push({
                id: `${bucket.limitId ?? 'codex'}:${slot}`,
                minutes: window.windowDurationMins ?? null,
                scope: isMain ? null : bucket.limitName ?? bucket.limitId,
                used: clamp(window.usedPercent / 100),
                // Until it is used, the period has not started and Codex
                // returns a time that keeps moving forward.
                resetsAt: window.usedPercent > 0 && window.resetsAt
                    ? window.resetsAt * 1000 : null,
            });
        }
    }

    return {
        plan: capitalize(result.rateLimits?.planType),
        limits: sortLimits(limits),
        balance: null,
    };
}

/**
 * @param {object} answer output of `agy usage --json`
 */
export function parseAntigravity(answer) {
    const groups = answer.command?.data?.groups;
    if (answer.status !== 'SUCCESS' || !groups)
        throw new UsageError('failed', answer.error ?? answer.response ?? 'Unexpected answer from Antigravity');

    const periods = {'5h': FIVE_HOURS, 'weekly': WEEK};
    const limits = [];
    for (const group of groups) {
        const scope = group.name.replace(/ models$/i, '').replace(' and ', ' + ');
        for (const bucket of group.buckets ?? []) {
            const resetsAt = parseTime(bucket.reset_time);
            // Zero may be left out of the JSON. If there is a renewal time,
            // a missing value means that nothing is left.
            const remaining = bucket.remaining_fraction ?? (resetsAt ? 0 : null);
            if (remaining === null)
                continue;
            limits.push({
                id: bucket.id,
                minutes: periods[bucket.window] ?? null,
                scope,
                used: clamp(1 - remaining),
                resetsAt,
            });
        }
    }
    return {plan: null, limits: sortLimits(limits), balance: null};
}

/**
 * @param {object} answer what DeepSeek returns from /user/balance
 */
export function parseDeepSeek(answer) {
    const infos = answer.balance_infos ?? [];
    // Accounts can have a balance in dollars and another one in yuan.
    const info = infos.find(entry => Number(entry.total_balance) > 0) ?? infos[0];
    if (!info)
        throw new UsageError('failed', 'DeepSeek did not return a balance');
    return {
        plan: null,
        limits: [],
        balance: {
            amount: Number(info.total_balance),
            currency: info.currency,
            available: answer.is_available === true,
        },
    };
}

function fetchClaude(program, cancellable) {
    // The same request that /usage makes. It does not start a conversation,
    // so it does not use any tokens. Without settings, hooks do not run.
    return converse([
        program, '--print', '--verbose',
        '--input-format', 'stream-json', '--output-format', 'stream-json',
        '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '',
    ], {
        cancellable,
        send: [
            {type: 'control_request', request_id: 'init', request: {subtype: 'initialize'}},
            {type: 'control_request', request_id: 'usage', request: {subtype: 'get_usage'}},
        ],
        onMessage: ({type, response}) => {
            if (type !== 'control_response' || response?.request_id !== 'usage')
                return undefined;
            if (response.subtype !== 'success')
                throw new UsageError('failed', response.error);
            return parseClaude(response.response);
        },
    });
}

function fetchCodex(program, cancellable) {
    return converse([program, 'app-server'], {
        cancellable,
        send: [
            {id: 1, method: 'initialize', params: {
                clientInfo: {name: 'ia-tokens', title: 'IA Tokens', version: '2'},
            }},
            {method: 'initialized'},
            {id: 2, method: 'account/rateLimits/read'},
        ],
        onMessage: ({id, result, error}) => {
            if (id !== 2)
                return undefined;
            if (error) {
                const signedOut = /authentication|log ?in/i.test(error.message);
                throw new UsageError(signedOut ? 'signed-out' : 'failed', error.message);
            }
            return parseCodex(result);
        },
    });
}

async function fetchAntigravity(program, cancellable) {
    try {
        return await converse([program, 'usage', '--json'],
            {cancellable, readErrors: true, onMessage: parseAntigravity});
    } catch (error) {
        if (/sign in|log ?in/i.test(error.output ?? ''))
            throw new UsageError('signed-out', error.output);
        throw error;
    }
}

/**
 * @param {string} key API key
 * @param {Gio.Cancellable} [cancellable]
 */
export async function fetchDeepSeek(key, cancellable = null) {
    const session = new Soup.Session({timeout: 20});
    const message = Soup.Message.new('GET', 'https://api.deepseek.com/user/balance');
    message.request_headers.append('Authorization', `Bearer ${key}`);

    const bytes = await session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, cancellable);
    const status = message.get_status();
    if (status === Soup.Status.UNAUTHORIZED)
        throw new UsageError('bad-key');
    if (status !== Soup.Status.OK)
        throw new UsageError('failed', `DeepSeek: HTTP ${status}`);
    return parseDeepSeek(JSON.parse(new TextDecoder().decode(bytes.get_data())));
}

/** Providers that work through a command line tool, in display order. */
export const CLI_PROVIDERS = [
    {id: 'claude', name: 'Claude', program: 'claude', tool: 'Claude Code', setting: 'show-claude', fetch: fetchClaude},
    {id: 'codex', name: 'Codex', program: 'codex', tool: 'Codex', setting: 'show-codex', fetch: fetchCodex},
    {id: 'antigravity', name: 'Antigravity', program: 'agy', tool: 'Antigravity', setting: 'show-antigravity', fetch: fetchAntigravity},
].map(provider => ({
    ...provider,
    find: () => findProgram(provider.program),
}));
