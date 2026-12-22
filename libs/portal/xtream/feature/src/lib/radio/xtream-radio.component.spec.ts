import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { XtreamStore } from '@iptvnator/portal/xtream/data-access/store';
import { XtreamUrlService } from '@iptvnator/portal/xtream/data-access';
import { XtreamRadioComponent } from './xtream-radio.component';
import { CAIRO_QURAN_RADIO_STATION } from './xtream-radio.utils';

/**
 * Electron shape end to end: SQLite category/content rows in the
 * store, a named station out, and the panel's live endpoint (never an
 * invented mp3 form) as the playback URL.
 */
describe('XtreamRadioComponent', () => {
    const constructLiveUrl = jest.fn(
        (_credentials: unknown, xtreamId: number) =>
            `https://example.com/live/demo/secret/${xtreamId}.m3u8`
    );
    const constructAutoLiveTsUrl = jest.fn(
        (_credentials: unknown, xtreamId: number) =>
            `https://example.com/live/demo/secret/${xtreamId}.ts`
    );

    beforeEach(() => {
        constructLiveUrl.mockClear();
        constructAutoLiveTsUrl.mockClear();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: XtreamStore,
                    useValue: {
                        liveCategories: signal([
                            {
                                id: 7,
                                xtream_id: 20,
                                name: 'راديو',
                                hidden: false,
                            },
                        ]),
                        liveStreams: signal([
                            {
                                id: 900,
                                category_id: 7,
                                title: 'إذاعة أ',
                                poster_url: 'https://example.com/a.png',
                                direct_source: null,
                                xtream_id: 42,
                                type: 'live',
                            },
                        ]),
                        isLoadingContent: () => false,
                        isLoadingCategories: () => false,
                        isImporting: () => false,
                        currentPlaylist: signal({
                            id: 'playlist-1',
                            serverUrl: 'https://example.com',
                            username: 'demo',
                            password: 'secret',
                            allowedOutputFormats: ['m3u8', 'ts'],
                        }),
                    },
                },
                {
                    provide: XtreamUrlService,
                    useValue: { constructLiveUrl, constructAutoLiveTsUrl },
                },
                {
                    provide: ActivatedRoute,
                    useValue: { queryParamMap: of(convertToParamMap({})) },
                },
            ],
        });
        TestBed.overrideComponent(XtreamRadioComponent, {
            set: { template: '', imports: [] },
        });
    });

    it('shows SQLite stations by name and plays the live endpoint', () => {
        const component =
            TestBed.createComponent(XtreamRadioComponent).componentInstance;

        expect(component.stations()).toEqual([
            CAIRO_QURAN_RADIO_STATION,
            {
                key: 'xtream:42',
                xtreamId: 42,
                name: 'إذاعة أ',
                icon: 'https://example.com/a.png',
            },
        ]);
        expect(component.playback()).toBeNull();

        component.select(component.stations()[1]);
        const playback = component.playback();

        expect(constructLiveUrl).toHaveBeenCalledWith(
            expect.objectContaining({
                serverUrl: 'https://example.com',
                allowedOutputFormats: ['m3u8', 'ts'],
            }),
            42
        );
        expect(playback).toMatchObject({
            streamUrl: 'https://example.com/live/demo/secret/42.m3u8',
            liveAutoTsUrl: 'https://example.com/live/demo/secret/42.ts',
            title: 'إذاعة أ',
            thumbnail: 'https://example.com/a.png',
            isLive: true,
        });
        expect(component.playbackSessionKey()).toContain('42');
    });

    it('plays the fixed Cairo Quran station without a subscription', () => {
        const component =
            TestBed.createComponent(XtreamRadioComponent).componentInstance;

        component.select(CAIRO_QURAN_RADIO_STATION);

        expect(component.playback()).toMatchObject({
            streamUrl: CAIRO_QURAN_RADIO_STATION.streamUrl,
            title: CAIRO_QURAN_RADIO_STATION.name,
            isLive: true,
        });
        expect(constructLiveUrl).not.toHaveBeenCalled();
        expect(CAIRO_QURAN_RADIO_STATION.streamUrl).toMatch(/\.m3u8$/);
    });
});
