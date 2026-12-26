module.exports = {
    displayName: 'shared-sync-crypto',
    preset: '../../../jest.preset.js',
    testEnvironment: 'node',
    transform: {
        '^.+\\.[tj]s$': [
            'ts-jest',
            { tsconfig: '<rootDir>/tsconfig.spec.json' },
        ],
    },
    transformIgnorePatterns: [
        'node_modules/(?!.*(@noble|@cloudflare|@serenity-kit))',
    ],
    moduleFileExtensions: ['ts', 'js'],
    coverageDirectory: '../../../coverage/libs/shared/sync-crypto',
};
