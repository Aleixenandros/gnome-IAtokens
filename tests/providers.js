// SPDX-License-Identifier: Apache-2.0
//
// Run with: gjs -m tests/providers.js
// With --live it also asks the tools installed on this computer.

import GLib from 'gi://GLib';
import System from 'system';

import {CLI_PROVIDERS, parseAntigravity, parseClaude, parseCodex, parseDeepSeek} from '../lib/providers.js';
import {converse} from '../lib/process.js';

let failures = 0;

async function test(name, callback) {
    try {
        await callback();
        print(`ok    ${name}`);
    } catch (error) {
        failures++;
        print(`FAIL  ${name}\n      ${error.message}`);
    }
}

function equal(actual, expected) {
    const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
    if (a !== b)
        throw new Error(`expected ${b}\n      got      ${a}`);
}

async function throwsCode(callback, code) {
    try {
        await callback();
    } catch (error) {
        equal(error.code, code);
        return;
    }
    throw new Error(`expected an error with code ${code}`);
}

await test('Claude: limits, scope and order', () => {
    const {plan, limits} = parseClaude({
        subscription_type: 'max',
        rate_limits_available: true,
        rate_limits: {limits: [
            {kind: 'weekly_scoped', group: 'weekly', percent: 7, resets_at: '2027-01-01T10:00:00+00:00',
                scope: {model: {display_name: 'Fable'}, surface: null}},
            {kind: 'weekly_all', group: 'weekly', percent: 41, resets_at: '2027-01-01T10:00:00+00:00', scope: null},
            {kind: 'session', group: 'session', percent: 12, resets_at: null, scope: null},
        ]},
    });
    equal(plan, 'Max');
    equal(limits, [
        {id: 'session', minutes: 300, scope: null, used: 0.12, resetsAt: null},
        {id: 'weekly_all', minutes: 10080, scope: null, used: 0.41, resetsAt: 1798797600000},
        {id: 'weekly_scoped:Fable', minutes: 10080, scope: 'Fable', used: 0.07, resetsAt: 1798797600000},
    ]);
});

await test('Claude: without the list of limits', () => {
    const {limits} = parseClaude({
        subscription_type: 'pro',
        rate_limits_available: true,
        rate_limits: {five_hour: null, seven_day: {utilization: 50, resets_at: null}},
    });
    equal(limits.map(l => [l.id, l.used]), [['weekly_all', 0.5]]);
});

await test('Claude: signed out', () => throwsCode(() => parseClaude({
    subscription_type: null, rate_limits_available: false, rate_limits: null,
}), 'signed-out'));

await test('Codex: exhausted week and unused 5 hours', () => {
    const codex = {
        limitId: 'codex', limitName: null, planType: 'plus',
        primary: {usedPercent: 0, windowDurationMins: 300, resetsAt: 1798241782},
        secondary: {usedPercent: 100, windowDurationMins: 10080, resetsAt: 1798366627},
    };
    const {plan, limits} = parseCodex({rateLimits: codex, rateLimitsByLimitId: {codex}});
    equal(plan, 'Plus');
    equal(limits, [
        {id: 'codex:primary', minutes: 300, scope: null, used: 0, resetsAt: null},
        {id: 'codex:secondary', minutes: 10080, scope: null, used: 1, resetsAt: 1798366627000},
    ]);
});

await test('Codex: no limits at all', () => {
    equal(parseCodex({rateLimits: {primary: null, secondary: null}}).limits, []);
});

await test('Antigravity: groups, remaining to used', () => {
    const {limits} = parseAntigravity({status: 'SUCCESS', command: {data: {groups: [
        {name: 'Gemini Models', buckets: [
            {id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.75, reset_time: '2026-12-30T09:38:28Z'},
            {id: 'gemini-5h', window: '5h', remaining_fraction: 1},
        ]},
        {name: 'Claude and GPT models', buckets: [
            {id: '3p-weekly', window: 'weekly', reset_time: '2026-12-29T20:23:06Z'},
        ]},
    ]}}});
    equal(limits.map(l => [l.id, l.scope, l.used]), [
        ['gemini-5h', 'Gemini', 0],
        ['gemini-weekly', 'Gemini', 0.25],
        ['3p-weekly', 'Claude + GPT', 1],
    ]);
});

await test('Antigravity: error', () =>
    throwsCode(() => parseAntigravity({status: 'ERROR', error: 'nope'}), 'failed'));

await test('DeepSeek: picks the currency with money', () => {
    equal(parseDeepSeek({is_available: true, balance_infos: [
        {currency: 'CNY', total_balance: '0.00'},
        {currency: 'USD', total_balance: '4.20'},
    ]}).balance, {amount: 4.2, currency: 'USD', available: true});
});

await test('Process: exits without answering', async () => {
    let message = '';
    try {
        await converse(['/usr/bin/true'], {send: [{a: 1}], onMessage: () => undefined});
    } catch (error) {
        message = error.message;
    }
    if (!message)
        throw new Error('expected an error');
});

await test('Process: skips lines that are not JSON', async () => {
    equal(await converse(['/usr/bin/printf', 'hello\\n{"a": 1}\\n'], {onMessage: m => m.a}), 1);
});

if (System.programArgs.includes('--live')) {
    await Promise.all(CLI_PROVIDERS.map(provider => test(`Live: ${provider.name}`, async () => {
        const program = provider.find();
        if (!program)
            throw new Error('not installed');
        const start = GLib.get_monotonic_time();
        const data = await provider.fetch(program, null);
        const seconds = (GLib.get_monotonic_time() - start) / 1e6;
        print(`      ${provider.name} (${data.plan}) ${seconds.toFixed(1)} s`);
        for (const limit of data.limits)
            print(`        ${JSON.stringify(limit)}`);
        if (data.limits.length === 0)
            throw new Error('no limits');
    })));
}

print(failures ? `${failures} failed` : 'All passed');
System.exit(failures ? 1 : 0);
