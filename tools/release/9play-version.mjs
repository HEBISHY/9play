/**
 * 9PLAY release version for the Windows workflow.
 *
 * 9PLAY ships one stable channel from `HEBISHY/9play`. electron-updater only
 * offers a version that is semver-greater than the running one, so every
 * workflow run must stamp a version that is greater than every earlier run:
 *
 *   package.json 0.26.0 + run 21  ->  0.26.21   (tag v0.26.21)
 *   package.json 0.26.0 + run 22  ->  0.26.22   (tag v0.26.22)
 *
 * The major.minor pair comes from `package.json`; the patch is the workflow
 * run number, which only ever grows for a given workflow. The old scheme
 * (`0.26.0-9play.<run>` prerelease tags on a fixed `0.26.0` build) could
 * never update: the stable channel ignores prereleases, a prerelease of
 * `0.26.0` is semver-smaller than the installed `0.26.0`, and the tag did
 * not match the `latest` channel file (`latest.yml`) the updater reads.
 *
 * The base patch must stay `0`. If an upstream merge raises it (say
 * `0.26.1`), this script refuses to guess: bump the minor in `package.json`
 * instead (`0.27.0`), so the next stamped version (`0.27.<run>`) still
 * orders above every `0.26.<run>` already installed.
 *
 * Re-running a workflow run reuses its run number, so a re-run after a
 * successful publish collides with the existing tag and `gh release create`
 * fails instead of overwriting a release users may already have downloaded.
 * Publish a fix with a fresh workflow run, never a re-run.
 *
 * `--apply` writes the version into `package.json` and pins
 * electron-builder's publish entry to the GitHub `latest` channel, which is
 * what names the updater metadata `latest.yml` and embeds the matching
 * `app-update.yml` in the installer.
 *
 * Usage:
 *   node tools/release/9play-version.mjs --run-number 21          # print
 *   node tools/release/9play-version.mjs --apply --run-number 21  # stamp
 *
 * `--run-number` defaults to `GITHUB_RUN_NUMBER`; `--base` overrides the
 * `package.json` version for tests and dry runs.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const NINEPLAY_UPDATE_OWNER = 'HEBISHY';
export const NINEPLAY_UPDATE_REPO = '9play';
export const NINEPLAY_UPDATE_CHANNEL = 'latest';

const BASE_VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const PACKAGE_VERSION_LINE = /^(\s*"version":\s*")([^"]+)(")/m;
const VALUE_FLAGS = {
    '--base': 'base',
    '--run-number': 'runNumber',
};

export function build9PlayVersion({ baseVersion, runNumber }) {
    const match = BASE_VERSION_PATTERN.exec(String(baseVersion ?? '').trim());

    if (!match) {
        throw new Error(
            `Base version must be an X.Y.0 version, got "${baseVersion}".`
        );
    }

    const [, major, minor, patch] = match;

    if (Number(patch) !== 0) {
        throw new Error(
            `Base version "${baseVersion}" has a non-zero patch. ` +
                'Bump the minor in package.json (for example 0.27.0) so ' +
                'stamped 9PLAY versions keep ordering above installed ones.'
        );
    }

    const run = Number(runNumber);

    if (!Number.isInteger(run) || run <= 0) {
        throw new Error(
            `Run number must be a positive integer, got "${runNumber}".`
        );
    }

    return `${major}.${minor}.${run}`;
}

/** Replaces the `version` line in `package.json` text, formatting intact. */
export function apply9PlayVersion(packageJsonText, version) {
    if (!PACKAGE_VERSION_LINE.test(packageJsonText)) {
        throw new Error('package.json has no "version" line to replace.');
    }

    return packageJsonText.replace(PACKAGE_VERSION_LINE, `$1${version}$3`);
}

/**
 * Pins electron-builder's publish entry to the one 9PLAY update feed:
 * GitHub `HEBISHY/9play`, `latest` channel. A leftover `nightly` channel
 * here would name the metadata `nightly.yml`, which the stable updater
 * never reads, so the entry is rewritten rather than trusted.
 */
export function apply9PlayPublishChannel(electronBuilderJsonText) {
    const config = JSON.parse(electronBuilderJsonText);
    const publish = Array.isArray(config.publish) ? config.publish : null;

    if (!publish || publish.length === 0 || publish[0]?.provider !== 'github') {
        throw new Error(
            'electron-builder.json must declare a github publish provider first.'
        );
    }

    publish[0] = {
        provider: 'github',
        owner: NINEPLAY_UPDATE_OWNER,
        repo: NINEPLAY_UPDATE_REPO,
        channel: NINEPLAY_UPDATE_CHANNEL,
    };

    return `${JSON.stringify(config, null, 4)}\n`;
}

export function parseArguments(argv) {
    const options = { apply: false };

    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];

        if (argument === '--') {
            continue;
        }

        if (argument === '--apply') {
            options.apply = true;
            continue;
        }

        const optionName = VALUE_FLAGS[argument];

        if (optionName) {
            const value = argv[index + 1];

            if (value === undefined || value.startsWith('--')) {
                return null;
            }

            options[optionName] = value;
            index += 1;
            continue;
        }

        return null;
    }

    return options;
}

function main(argv) {
    const options = parseArguments(argv);

    if (!options) {
        console.error(
            'Usage: node tools/release/9play-version.mjs [--apply] [--base X.Y.0] [--run-number N]'
        );
        return 2;
    }

    const packageJsonPath = new URL('../../package.json', import.meta.url);
    const packageJsonText = readFileSync(packageJsonPath, 'utf8');
    let version;

    try {
        version = build9PlayVersion({
            baseVersion: options.base ?? JSON.parse(packageJsonText).version,
            runNumber: options.runNumber ?? process.env.GITHUB_RUN_NUMBER,
        });
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        return 1;
    }

    if (options.apply) {
        // Resolve both replacements before touching either file, so a bad
        // electron-builder.json cannot leave package.json half-applied.
        const electronBuilderJsonPath = new URL(
            '../../electron-builder.json',
            import.meta.url
        );
        let nextPackageJson;
        let nextElectronBuilderJson;

        try {
            nextPackageJson = apply9PlayVersion(packageJsonText, version);
            nextElectronBuilderJson = apply9PlayPublishChannel(
                readFileSync(electronBuilderJsonPath, 'utf8')
            );
        } catch (error) {
            console.error(
                error instanceof Error ? error.message : String(error)
            );
            return 1;
        }

        writeFileSync(packageJsonPath, nextPackageJson);
        writeFileSync(electronBuilderJsonPath, nextElectronBuilderJson);
        console.error(
            `Applied 9PLAY version ${version} to package.json and the ` +
                `${NINEPLAY_UPDATE_CHANNEL} publish channel to electron-builder.json.`
        );
    }

    console.log(version);
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = main(process.argv.slice(2));
}
