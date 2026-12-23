import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { XtreamRadioComponent } from './xtream-radio.component';
import {
    APPROVED_RADIO_STATIONS,
    CAIRO_QURAN_RADIO_STATION,
} from './xtream-radio.utils';

/**
 * The radio section shows only the approved fixed stations — no
 * subscription radio category, no store, no credentials — with Cairo
 * Quran Radio first, subscription or not.
 */
describe('XtreamRadioComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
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

    it('shows only the approved stations, Cairo first', () => {
        const component =
            TestBed.createComponent(XtreamRadioComponent).componentInstance;

        expect(component.stations).toBe(APPROVED_RADIO_STATIONS);
        expect(component.stations[0]).toBe(CAIRO_QURAN_RADIO_STATION);
        expect(component.visibleStations()).toEqual(APPROVED_RADIO_STATIONS);
        expect(component.playback()).toBeNull();
    });

    it('plays the fixed Cairo Quran station without a subscription', () => {
        const component =
            TestBed.createComponent(XtreamRadioComponent).componentInstance;

        component.select(CAIRO_QURAN_RADIO_STATION);

        expect(component.playback()).toMatchObject({
            streamUrl: CAIRO_QURAN_RADIO_STATION.streamUrl,
            title: CAIRO_QURAN_RADIO_STATION.name,
            isLive: true,
            sourceKind: 'hls',
        });
        expect(component.playbackSessionKey()).toContain(
            'fixed:cairo-quran-radio'
        );
    });

    it('plays an audio station through the native engine', () => {
        const component =
            TestBed.createComponent(XtreamRadioComponent).componentInstance;
        const sunna = APPROVED_RADIO_STATIONS.find(
            (station) => station.key === 'fixed:al-sunna-radio'
        );
        expect(sunna).toBeDefined();

        component.select(sunna!);

        expect(component.playback()).toMatchObject({
            streamUrl: sunna!.streamUrl,
            title: 'إذاعة السنة — السعودية',
            isLive: true,
            sourceKind: 'native',
        });
    });
});
