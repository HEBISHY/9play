/**
 * English seed for the E2E environment. The product first-run default is
 * Arabic, while the inherited specs assert English text, so tests pin
 * their own language before the app boots without changing the user
 * default. All three entries are required: the IndexedDB settings record
 * is what startup applies, and stored English without the explicit
 * marker resolves back to Arabic.
 */
export function e2eLanguageStorageState(origin: string) {
    return {
        cookies: [],
        origins: [
            {
                origin,
                localStorage: [
                    { name: 'iptvnator:preferred-language', value: 'en' },
                    {
                        name: 'iptvnator:language-explicitly-chosen',
                        value: '1',
                    },
                ],
                indexedDB: [
                    {
                        name: 'ngStorage',
                        version: 1,
                        stores: [
                            {
                                name: 'localStorage',
                                autoIncrement: false,
                                indexes: [],
                                records: [
                                    {
                                        key: 'settings',
                                        value: { language: 'en' },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
    };
}
