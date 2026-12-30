/**
 * Arabic "What's new" body for a 9PLAY Windows release.
 *
 * The in-app "ما الجديد" page shows the GitHub release body, so that body
 * must list what actually changed, in Arabic — never a generic installer
 * sentence. Source of truth: `.changes/*.md` notes added or changed since
 * the previous `v*` tag. Each note carries its Arabic user line as a
 * bullet containing Arabic text; notes without one fall back to their
 * English body so nothing is silently dropped.
 *
 * Usage:
 *   node tools/release/9play-whats-new.mjs --version 0.26.72 [--since v0.26.71]
 * Prints the release body. `--since` defaults to the newest `v*` tag
 * reachable from HEAD that is not HEAD itself.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ARABIC = /[؀-ۿ]/;

export function arabicLinesFromNote(noteText) {
    return String(noteText ?? '')
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
        .filter((line) => line && ARABIC.test(line));
}

export function noteBody(noteText) {
    const text = String(noteText ?? '');
    const frontmatter = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text);
    return (frontmatter ? text.slice(frontmatter[0].length) : text)
        .replace(/\s+/g, ' ')
        .trim();
}

export function buildWhatsNew({ version, notes }) {
    const lines = [];
    for (const note of notes) {
        const arabic = arabicLinesFromNote(note);
        if (arabic.length > 0) {
            lines.push(...arabic);
        } else {
            const body = noteBody(note);
            if (body) lines.push(body);
        }
    }
    const unique = [...new Set(lines)];
    const header = `## ما الجديد في 9PLAY ${version}`;
    if (unique.length === 0) {
        return `${header}\n\n- تحسينات وإصلاحات عامة.\n`;
    }
    return `${header}\n\n${unique.map((line) => `- ${line}`).join('\n')}\n`;
}

function git(args) {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function changedNotes(since) {
    const range = since ? `${since}..HEAD` : 'HEAD';
    const out = git([
        'diff',
        '--name-only',
        '--diff-filter=AM',
        range,
        '--',
        '.changes',
    ]);
    return out
        .split(/\r?\n/)
        .filter((path) => path.endsWith('.md') && !path.endsWith('README.md'))
        .sort();
}

function main(argv) {
    const args = {};
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--version') args.version = argv[++i];
        else if (argv[i] === '--since') args.since = argv[++i];
        else return 2;
    }
    if (!args.version) {
        console.error(
            'Usage: node tools/release/9play-whats-new.mjs --version X.Y.Z [--since vX.Y.Z]'
        );
        return 2;
    }
    let since = args.since;
    if (!since) {
        try {
            since = git(['describe', '--tags', '--abbrev=0', '--match', 'v*', 'HEAD^']);
        } catch {
            since = '';
        }
    }
    const notes = changedNotes(since).map((path) =>
        readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
    );
    process.stdout.write(buildWhatsNew({ version: args.version, notes }));
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = main(process.argv.slice(2));
}
