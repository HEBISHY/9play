import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    apply9PlayPublishChannel,
    apply9PlayVersion,
    build9PlayVersion,
    parseArguments,
} from './9play-version.mjs';

describe('build9PlayVersion', () => {
    it('stamps the workflow run number as the patch', () => {
        assert.equal(
            build9PlayVersion({ baseVersion: '0.26.0', runNumber: '21' }),
            '0.26.21'
        );
        assert.equal(
            build9PlayVersion({ baseVersion: '0.26.0', runNumber: 22 }),
            '0.26.22'
        );
    });

    it('orders above the last fixed-version install and earlier runs', () => {
        // The transition that matters: installs stamped `0.26.0` by the old
        // scheme must be offered the first stamped release, and each later
        // run must be offered to the previous one. Plain numeric patch
        // comparison is the whole ordering for these shapes.
        const patch = (version) => Number(version.split('.')[2]);
        const first = build9PlayVersion({
            baseVersion: '0.26.0',
            runNumber: '21',
        });
        const second = build9PlayVersion({
            baseVersion: '0.26.0',
            runNumber: '22',
        });

        assert.ok(patch(first) > patch('0.26.0'));
        assert.ok(patch(second) > patch(first));
        // A minor bump resets the patch to the run number and still wins.
        assert.equal(
            build9PlayVersion({ baseVersion: '0.27.0', runNumber: '23' }),
            '0.27.23'
        );
    });

    it('refuses a non-zero base patch instead of guessing an ordering', () => {
        assert.throws(
            () => build9PlayVersion({ baseVersion: '0.26.1', runNumber: '21' }),
            /Bump the minor/
        );
    });

    it('rejects junk bases and run numbers', () => {
        assert.throws(
            () =>
                build9PlayVersion({
                    baseVersion: '0.26.0-9play.20',
                    runNumber: '21',
                }),
            /X\.Y\.0/
        );
        for (const runNumber of [undefined, '', '0', '-1', '2.5', 'x']) {
            assert.throws(
                () => build9PlayVersion({ baseVersion: '0.26.0', runNumber }),
                /positive integer/
            );
        }
    });
});

describe('apply9PlayVersion', () => {
    it('replaces only the version line', () => {
        const text = '{\n    "name": "iptvnator",\n    "version": "0.26.0"\n}\n';

        assert.equal(
            apply9PlayVersion(text, '0.26.21'),
            '{\n    "name": "iptvnator",\n    "version": "0.26.21"\n}\n'
        );
    });
});

describe('apply9PlayPublishChannel', () => {
    it('pins the feed to HEBISHY/9play on the latest channel', () => {
        const text = JSON.stringify({
            publish: [
                {
                    provider: 'github',
                    owner: 'HEBISHY',
                    repo: '9play',
                    channel: 'nightly',
                    releaseType: 'prerelease',
                },
            ],
        });

        assert.deepEqual(JSON.parse(apply9PlayPublishChannel(text)).publish, [
            {
                provider: 'github',
                owner: 'HEBISHY',
                repo: '9play',
                channel: 'latest',
            },
        ]);
    });

    it('refuses a config without a github publish provider', () => {
        assert.throws(
            () => apply9PlayPublishChannel('{"publish": []}'),
            /github publish provider/
        );
    });
});

describe('parseArguments', () => {
    it('parses the workflow invocation', () => {
        assert.deepEqual(parseArguments(['--apply', '--run-number', '21']), {
            apply: true,
            runNumber: '21',
        });
        assert.deepEqual(parseArguments([]), { apply: false });
        assert.equal(parseArguments(['--nope']), null);
        assert.equal(parseArguments(['--run-number']), null);
    });
});
