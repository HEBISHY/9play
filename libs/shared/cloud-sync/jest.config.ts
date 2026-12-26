module.exports = {
    displayName: '@iptvnator/shared/cloud-sync',
    preset: '../../../jest.preset.js',
    testEnvironment: 'node',
    transform: {
        '^.+\\.[tj]s$': [
            'ts-jest',
            { tsconfig: '<rootDir>/tsconfig.spec.json' },
        ],
    },
    // @noble/* v2 ships ESM only; let ts-jest transform it (as PR #28 did).
    transformIgnorePatterns: ['node_modules/(?!.*(@noble))'],
    moduleFileExtensions: ['ts', 'js', 'html'],
    coverageDirectory: '../../../coverage/libs/shared/cloud-sync',
};
