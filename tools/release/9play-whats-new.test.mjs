import assert from 'node:assert/strict';
import test from 'node:test';

import {
    arabicLinesFromNote,
    buildWhatsNew,
} from './9play-whats-new.mjs';

const note = `---
type: fix
scope: ui
---

Poster titles are larger.

- عنوان تحت البوستر بقى ثمانية عريض ومكبّر، مقروء من بعيد.
`;

test('STRICT: whats-new lists the real Arabic change, not generic text', () => {
    const body = buildWhatsNew({ version: '0.26.72', notes: [note] });
    assert.match(body, /ما الجديد في 9PLAY 0\.26\.72/);
    assert.match(body, /عنوان تحت البوستر/);
    assert.doesNotMatch(body, /installer built from/);
    assert.doesNotMatch(body, /Poster titles are larger/);
});

test('note without Arabic line falls back to its body, never dropped', () => {
    const body = buildWhatsNew({
        version: '0.26.72',
        notes: ['---\ntype: fix\n---\n\nChannel logos show again.\n'],
    });
    assert.match(body, /Channel logos show again/);
});

test('arabic lines are extracted from bullets only', () => {
    assert.deepEqual(arabicLinesFromNote(note), [
        'عنوان تحت البوستر بقى ثمانية عريض ومكبّر، مقروء من بعيد.',
    ]);
});
