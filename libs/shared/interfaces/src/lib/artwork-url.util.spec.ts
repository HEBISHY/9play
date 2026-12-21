import { normalizeArtworkUrl } from './artwork-url.util';

describe('normalizeArtworkUrl', () => {
    it.each([
        ['https://cdn.example.test/p.jpg', 'https://cdn.example.test/p.jpg'],
        // http stays http: many panels serve artwork over plain HTTP only,
        // and the CSP already allows it.
        ['http://cdn.example.test:8080/p.jpg', 'http://cdn.example.test:8080/p.jpg'],
        // Protocol-relative would resolve to file:// from the packaged app.
        ['//cdn.example.test/p.webp', 'https://cdn.example.test/p.webp'],
        // Schemeless host is a relative path to Chromium.
        ['cdn.example.test/p.avif', 'https://cdn.example.test/p.avif'],
        ['cdn.example.test:8443/p.jpg', 'https://cdn.example.test:8443/p.jpg'],
        ['  https://cdn.example.test/p.jpg  ', 'https://cdn.example.test/p.jpg'],
        [
            'https://cdn.example.test\\images\\p.jpg',
            'https://cdn.example.test/images/p.jpg',
        ],
        [
            'https://cdn.example.test/my poster.jpg',
            'https://cdn.example.test/my%20poster.jpg',
        ],
        ['data:image/png;base64,AAAA', 'data:image/png;base64,AAAA'],
        ['./assets/images/default-poster.png', './assets/images/default-poster.png'],
        ['poster.jpg', 'poster.jpg'],
    ])('normalizes %s', (input, expected) => {
        expect(normalizeArtworkUrl(input)).toBe(expected);
    });

    it.each([undefined, null, '', '   ', 'null', 'N/A', '-', 'javascript:alert(1)', 'ftp://cdn.example.test/p.jpg'])(
        'rejects %p',
        (input) => {
            expect(normalizeArtworkUrl(input as string)).toBeUndefined();
        }
    );
});
