import {
    decodeSubscriptionQr,
    encodeSubscriptionQr,
} from './subscription-qr';

describe('subscription QR payload', () => {
    const data = {
        title: 'اشتراكي',
        serverUrl: 'http://example.test:8080',
        username: 'user name',
        password: 'p@ss/word?&=',
    };

    it('round-trips a complete subscription', () => {
        expect(decodeSubscriptionQr(encodeSubscriptionQr(data))).toEqual(
            data
        );
    });

    it.each([
        '',
        'not a qr payload',
        'https://example.test/?username=u&password=p',
        'nineplay://xtream?v=2&server=http://example.test&username=u&password=p',
        'nineplay://xtream?v=1&server=ftp://example.test&username=u&password=p',
        'nineplay://xtream?v=1&server=http://example.test&username=u',
        'nineplay://xtream?v=1&server=http://example.test&password=p',
        'nineplay://m3u?v=1&server=http://example.test&username=u&password=p',
    ])('rejects corrupt payload %j', (payload) => {
        expect(decodeSubscriptionQr(payload)).toBeNull();
    });
});
