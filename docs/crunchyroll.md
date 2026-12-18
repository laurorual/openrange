# Crunchyroll on the TV (native app, M4.8)

The TV app `www/crunchyroll/` draws its own screens (modelled on Crunchyroll's official TV apps) and gets its data
from Crunchyroll's own web API through the PC's logged-in Firefox (the same one as `docs/navegador.md`). Video still
plays in that Firefox, because of DRM, and reaches the TV as the live capture. The full site stays available through
the old mode (`/navegador/?site=crunchyroll&completo=1`).

## How the API is reached
- `tools/crunchyroll.py` (`/api/cr/*`, LAN only) → a `cr-api` command → the extension's Crunchyroll tab
  (`tools/navegador_ext/sites.js`, `crunchyroll.api`) → `fetch` made as the page (`content.fetch`: the site's cookies
  and Cloudflare clearance). A plain request from Python gets 401 or Cloudflare's challenge.
- **Token**: `POST /auth/v1/token`, `Authorization: Basic <the site's client id>`, form
  `grant_type=etp_rt_cookie&device_id&device_type` (+ `profile_id`, which this grant ignores). The answer holds
  `access_token` (JWT, 5 min), `account_id`, `profile_id`. `fundo.js` watches the site's own token request
  (webRequest) to learn the Basic header and form, and keeps them in `storage.local`. The tab then makes its own
  tokens whenever it needs them (every 4 min), even when it's parked on `robots.txt` (token 0.23 s, API call 25 ms,
  2026-12-17). An idle site page does **not** refresh its token: after 8 min every call was 401.
- **Never on the TV:** the token, the Basic header, the account id (paths use `{conta}`, filled in the tab), e-mail and
  username (stripped from `/accounts/v1/me*`).
- **Result size:** `/api/nav/ext/estado` took bodies ≤ 512 KB (`MAX_CORPO`): one call with several big answers went
  over it. One API answer per command; long lists are paged.

## Endpoints used (all `https://www.crunchyroll.com`, `locale=pt-BR`)
| Use | Call |
|---|---|
| Home (official layout) | `GET /content/v2/discover/{conta}/home_feed?n=` → `hero_carousel` (items with `link`), `dynamic_collection` (shelf with a ready `link`: history, watchlist, recommendations, browse…), `curated_collection` (`ids` → `cms/objects`), `panel` |
| Continue watching | `GET /content/v2/discover/{conta}/history?n=` (`playhead`, `fully_watched`, `panel`) |
| Watchlist | `GET /content/v2/discover/{conta}/watchlist?n=`; add `POST /content/v2/{conta}/watchlist {content_id}` (204); remove `DELETE /content/v2/{conta}/watchlist/{id}` (204); is it listed: `GET /content/v2/{conta}/watchlist?content_ids=` |
| Crunchylists | `GET /content/v2/{conta}/custom-lists` (`list_id`, `title`, `total`); items `GET /content/v2/{conta}/custom-lists/{list_id}` (`panel`) |
| Series | `GET /content/v2/cms/series/{id}`, `…/seasons`, `GET /content/v2/cms/seasons/{id}/episodes` (each: `versions[]` = guid per audio locale, `subtitle_locales`, `next_episode_id`, `duration_ms`, `images.thumbnail`) |
| Resume button | `GET /content/v2/discover/up_next/{series}` (`panel`, `playhead`, `never_watched`) |
| Progress | `GET /content/v2/{conta}/playheads?content_ids=` |
| More like this | `GET /content/v2/discover/{conta}/similar_to/{series}?n=` |
| Browse | `GET /content/v2/discover/browse?sort_by=popularity|newly_added|alphabetical&type=&categories=&seasonal_tag=&n=&start=` |
| Genres | `GET /content/v2/discover/categories` |
| Simulcast seasons | `GET /content/v2/discover/seasonal_tags` (id like `fall-2026`) → `browse?seasonal_tag=` |
| Release calendar | the site's `/releasecalendar` = `browse?type=episode&sort_by=newly_added&n=100&from_date=<ms>&to_date=<ms>` (one week, paged with `start`) |
| Search | `GET /content/v2/discover/search?q=&type=series,movie_listing,episode&n=` (groups by `type`) |
| Profiles | `GET /accounts/v1/me/multiprofile` (`profiles[]`: id, name, avatar, wallpaper, `is_selected`, `preferred_content_audio_language`, `preferred_content_subtitle_language`) |
| Switch profile | token with `grant_type=refresh_token_profile_id&profile_id=…` (+ device id/type, the cookies): the API **and** the site follow (the next `etp_rt_cookie` token is that profile's) |
| Languages | `GET /accounts/v1/me/profile`; `PATCH /accounts/v1/me/profile {preferred_content_audio_language | preferred_content_subtitle_language}` (204) |

## Images
`https://imgsrv.crunchyroll.com/cdn-cgi/image/fit=cover,format=jpeg,quality=80,width=W,height=H/<path>` (path = the
API URL after `/catalog/` or `/content/`, e.g. `catalog/crunchyroll/<hash>.png`) returns a JPEG of exactly W×H. A
260x390 poster is ~33 KB, and the TV can load it straight from the CDN. The API's own `…/imgsrv/display/…png`
sizes are fixed 170 KB PNGs, and other sizes there are 403.

## Playback
- `https://www.crunchyroll.com/{lang}/watch/{episode or version guid}` resumes from the profile's playhead by itself
  (playhead 150 → started at 158, 2026-12-17). `?t=N` starts at N s (used for "Do início" and for an audio switch at
  the same time). The site saves progress itself.
- The audio language is the episode version: `versions[].guid` for that `audio_locale`. Subtitles come from the
  profile's preference, or from the site's menu (the player panel).
- Autoplay: when the `<video>` ends, the site loads the next episode. Crunchyroll's own "Pular créditos" button
  pauses at the end instead, so the TV seeks (`docs/navegador.md`). When nothing comes next, the site opens its
  recommendations dialog.

## The TV app (`www/crunchyroll/`)
- `cr.js`: the API client (reads deduplicated and kept 60 s; the PC caches longer), CDN image URLs, and `cr.item()`,
  which turns every API shape into one (series, episode, film; `{panel, playhead}` wrappers; cms answers without
  `type`). Change the parsing there when the API changes.
- `app.js`: the screen stack, focus by rows (`Fileiras`: arithmetic, no layout read per key), the left rail, the cover
  (opening / errors / login missing), Início, the series page and playback. `secoes.js`: Busca, Minha Lista, Navegar,
  Simulcast, Perfis, Ajustes, on `CR_APP.ui`.
- Início = the account's `home_feed`: its featured series (`panel`) are the hero (keyart `hero_background` + logo
  `content_logo_polychromatic` from `cms/objects`), its collections the shelves in the feed's order (news and music
  left out). The home is cached in `localStorage` (`cr:home`) and drawn at once on the next start.
- Minha Lista's watchlist answers with each series' next episode: the grid fetches the series (`cms/objects`).
- Profiles: "Quem está assistindo?" at the start when the account has more than one (Ajustes turns it off). A switch
  is a token for that profile in the PC's tab (`/api/cr/perfil`), then every screen loads again.
- Keys: arrows, OK, Back; ← on a first item opens the rail; Back goes up the screen, then to the rail, then (from
  Início's rail) leaves to the launcher and closes Firefox; red = the whole site; yellow on Lista = remove.

## Playback flow
1. OK on an episode → its version in the profile's audio (`versions[]`; `cms/objects` first when the list didn't
   carry them) → `POST /api/cr/tocar` → the waiting screen (the episode's art) while the tab loads the watch page.
2. The page reports `modo: video` → `pcplayer.js` starts the live capture; the waiting screen goes when it plays.
3. The site's autoplay goes on to the next episode: `estado.url` changes, the bar and the season list follow. The
   next episode's card shows in the credits (skip-events) or the last 25 s (OK = now, Back = hide).
4. Out of video mode: the end with nothing next (or Ajustes' autoplay off), a page that isn't a watch page, or 15 s
   without video → the player closes. **Exit order:** `/api/cr/fluir` (the PC opens its pause cut, the stream grows
   again) → our screens back, the `<video>` unloaded 600 ms later → `/api/cr/parar` (pause, park the tab). Unloading
   a starved live `<video>` froze the TV (`docs/tv-platform.md`).

## Times on the TV (2026-12-17)
Key handled in 1–8 ms (to the painted frame 12–109 ms; the vertical moves load images). Home: cached at once, live
4.5 s with a cold Firefox. Series page 1.7 s. Profile switch with the new home 4.5 s. Navegar's grid 0.4 s.
**Play → picture ≈ 13 s**: 8 s are the site loading its watch page from the parked tab (a full page load), 3.4 s the
capture's first segment, the rest the TV's buffering. An in-app route change (`history.pushState` + `popstate` in the
page's own context) reached video in 5.4 s once and failed the next time: not used.

## Test fixtures
`tools/sim/fixtures/crunchyroll/*.json` are real answers recorded on 2026-12-17. Account and profile ids were
replaced, e-mail and username removed, profile and list names replaced. History, watchlist and recommendations
were rebuilt from public catalog items (the real watchlist answers with episodes, the fixture with series).
`tools/sim/cr-fixtures.js` serves them as the PC would, for `crunchyroll-tv.js` (jsdom) and `crunchyroll-web.js`
(Chrome 56, `tudo`).
