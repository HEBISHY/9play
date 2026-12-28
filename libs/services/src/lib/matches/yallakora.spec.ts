import { matchDayWindow } from './matches';
import { parseYallakoraMatches, yallakoraMatchCenterUrl } from './yallakora';

/**
 * Synthetic but realistic Yallakora match-center snapshot: league
 * matchCards, item states, teamsData/MResult, and matchInfo carrying
 * the broadcaster and commentator. No real payload is copied.
 */
const HTML = `
<div class="matchCard">
  <div class="title"><h2>الدوري المصري</h2><span class="date">الاثنين 28 ديسمبر</span></div>
  <div class="ul">
    <div class="item live">
      <a href="/match/123/ahly-ittihad">
        <div class="teamsData">
          <div class="teamA"><p>الأهلي</p><img src="https://img.example.com/ahly.png" alt="الأهلي"></div>
          <div class="MResult">
            <span class="result">2</span><span>-</span><span class="result">1</span>
            <span class="time">67'</span>
          </div>
          <div class="teamB"><img data-src="//img.example.com/ittihad.png" alt="الاتحاد"><p>الاتحاد السكندري</p></div>
        </div>
        <div class="matchInfo"><ul>
          <li><i class="icon-channel"></i><span>ON Sport</span></li>
          <li><i class="icon-mic"></i><span>المعلق: أيمن الكاشف</span></li>
          <li><i class="icon-stadium"></i><span>ستاد السلام</span></li>
        </ul></div>
      </a>
    </div>
    <div class="item not-start">
      <a href="/match/124/zamalek-pyramids">
        <div class="teamsData">
          <div class="teamA"><p>الزمالك</p><img src="https://img.example.com/zamalek.png"></div>
          <div class="MResult"><span class="time">8:00 م</span></div>
          <div class="teamB"><img src="https://img.example.com/pyramids.png"><p>بيراميدز</p></div>
        </div>
        <div class="matchInfo"><ul>
          <li><i class="icon-channel"></i><span>أون سبورت بلس</span></li>
        </ul></div>
      </a>
    </div>
  </div>
</div>
<div class="matchCard">
  <div class="title"><h2>دوري روشن السعودي</h2></div>
  <div class="ul">
    <div class="item finish">
      <a href="/match/200/hilal-nassr">
        <div class="teamsData">
          <div class="teamA"><p>الهلال</p><img src="https://img.example.com/hilal.png"></div>
          <div class="MResult">
            <span class="result">3</span><span>-</span><span class="result">3</span>
            <span class="time">انتهت</span>
          </div>
          <div class="teamB"><img src="https://img.example.com/nassr.png"><p>النصر</p></div>
        </div>
        <div class="matchInfo"><ul>
          <li><span>ثمانية</span></li>
          <li><span>المعلق: فارس عوض</span></li>
        </ul></div>
      </a>
    </div>
  </div>
</div>
<div class="matchCard">
  <div class="title"><h2>الدوري الإنجليزي</h2></div>
  <div class="ul">
    <div class="item not-start">
      <a href="/match/300/liverpool-arsenal">
        <div class="teamsData">
          <div class="teamA"><p>ليفربول</p><img src="https://img.example.com/liv.png"></div>
          <div class="MResult"><span class="time">10:30 م</span></div>
          <div class="teamB"><img src="https://img.example.com/ars.png"><p>أرسنال</p></div>
        </div>
        <div class="matchInfo"><ul>
          <li><i class="icon-channel"></i><span>beIN Sports 1</span></li>
          <li><i class="icon-commentator"></i><span>المعلق: عصام الشوالي</span></li>
        </ul></div>
      </a>
    </div>
  </div>
</div>
<div class="matchCard">
  <div class="title"><h2>كأس مصر</h2></div>
  <div class="ul">
    <div class="item not-start">
      <a href="/match/400/cup">
        <div class="teamsData">
          <div class="teamA"><p>فريق أ</p></div>
          <div class="MResult"><span class="time">5:00 م</span></div>
          <div class="teamB"><p>فريق ب</p></div>
        </div>
      </a>
    </div>
  </div>
</div>`;

describe('yallakora parser', () => {
    const window = matchDayWindow(0, new Date(2026, 11, 28, 12).getTime());
    const now = new Date(2026, 11, 28, 19, 7).getTime();

    it('builds the match-center URL for a day', () => {
        expect(yallakoraMatchCenterUrl('2026-12-28')).toBe(
            'https://www.yallakora.com/matches-center?date=2026-12-28'
        );
    });

    it('parses leagues, teams, logos, state, broadcaster and commentator', () => {
        const matches = parseYallakoraMatches(HTML, window, now);
        // The Egyptian cup card is outside the approved leagues.
        expect(matches).toHaveLength(4);
        const live = matches.find((m) => m.state === 'live');
        expect(live).toMatchObject({
            leagueId: 'egy',
            homeName: 'الأهلي',
            awayName: 'الاتحاد السكندري',
            homeLogo: 'https://img.example.com/ahly.png',
            awayLogo: 'https://img.example.com/ittihad.png',
            homeScore: 2,
            awayScore: 1,
            minute: "67'",
            broadcaster: 'ON Sport',
            commentator: 'أيمن الكاشف',
        });
        const upcoming = matches.find((m) => m.homeName === 'الزمالك');
        expect(upcoming).toMatchObject({
            state: 'upcoming',
            homeScore: null,
            broadcaster: 'أون سبورت بلس',
            commentator: '',
        });
        // 8:00 م Cairo = 18:00 UTC in December (UTC+2).
        expect(new Date(upcoming!.kickoffMs).toISOString()).toBe(
            '2026-12-28T18:00:00.000Z'
        );
        const finished = matches.find((m) => m.leagueId === 'ksa');
        expect(finished).toMatchObject({
            state: 'finished',
            homeScore: 3,
            awayScore: 3,
            broadcaster: 'ثمانية',
            commentator: 'فارس عوض',
        });
        const eng = matches.find((m) => m.leagueId === 'eng');
        expect(eng).toMatchObject({
            broadcaster: 'beIN Sports 1',
            commentator: 'عصام الشوالي',
        });
    });

    it('returns [] for a page without match cards (ESPN fallback)', () => {
        expect(parseYallakoraMatches('<html>blocked</html>', window, now)).toEqual([]);
        expect(parseYallakoraMatches('', window, now)).toEqual([]);
    });
});

describe('yallakora real markup (verified 2026-12-28)', () => {
    it('parses nested h2 title, score class and channel div', () => {
        const html = `
<div class="3031 matchCard matchesList">
  <div class="title"><a class="tourTitle" href="/tour/160/x">
    <div class="imgCntnr"><img src="https://img.example.com/league.webp" alt="الدوري المصري"></div>
    <h2>الدوري المصري</h2></a></div>
  <div class="ul">
    <div liveScoreMatchId="1" class="item future liItem">
      <a href="/match/1"><div class="allData">
        <div class="channel icon-channel">ON Sport MAX</div>
        <div class="teamsData">
          <div class="teams teamA"><img src="https://img.example.com/a.jpg"><p>وادي دجلة</p></div>
          <div class="MResult"><span class="score">-</span><span>-</span><span class="score">-</span><span class="time">17:00</span></div>
          <div class="teams teamB"><img src="https://img.example.com/b.jpg"><p>بترول أسيوط</p></div>
        </div>
      </div></a>
    </div>
  </div>
</div>`;
        const window = matchDayWindow(1, new Date(2026, 11, 28, 12).getTime());
        const matches = parseYallakoraMatches(html, window, Date.now());
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({
            leagueId: 'egy',
            homeName: 'وادي دجلة',
            awayName: 'بترول أسيوط',
            broadcaster: 'ON Sport MAX',
            state: 'upcoming',
        });
    });
});
