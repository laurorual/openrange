# Changelog

Newest first. Dates are when the change reached `main`.

## 2026-12-19
- **Nuvio TV 1.6.5 fixes**: OpenSubtitles subtitles show up again (Nuvio 1.6.5 moved its player to a separate
  file and OpenRange's fixes no longer reached it); Torrentio (Real-Debrid/TorBox) sources appear on the first
  open of a title, without reloading the list; "continue watching" no longer stalls a source with a playback
  error; Torrentio's short "downloading" video is no longer kept for hours once the debrid service has the file;
  the focused item in the subtitle menu is visible when it is also the selected one. Debrid keys no longer appear
  in the portal log.

## 2026-12-18
- **Jellyfin subtitles, audio and network fixes** (contributed by CeHaga): the audio and subtitle you pick reach
  the server on every item; a MKV's own subtitles keep showing when you go back to a video; the DNS answers only the
  TV and the PC (other devices move to DNS 2 at once); the portal no longer fails to start when another service
  (e.g. Tailscale Serve) uses ports 80/443 on another address; the control panel can be opened from LAN devices you
  list in `painel.ips_extras` (off by default). A 4K/HDR/AV1 file no longer plays direct on its first play when its
  source is slow to answer: the PC waits for it and converts.
- **Crunchyroll, now a native TV app**: the Crunchyroll tile opens screens drawn by the TV itself, modelled on
  Crunchyroll's TV apps: home with a featured banner and rows, series pages with seasons and "Continuar", search
  with live results, Minha Lista (list, Crunchylists, history), Navegar, Simulcast with a weekly calendar, profile
  picker and Ajustes (audio/subtitle languages of your account, autoplay). Every key answers at once; only the
  episode itself still plays in the PC's browser. A next-episode card appears in the credits. The whole site stays
  available from Ajustes or the red key.
- **Crunchyroll in the PC browser**: the end of an episode no longer freezes the TV on Back; "Pular créditos" works.
- Checked with **Nuvio TV 1.6.3** and **SaimoTV 3.7.0**.

## 2026-12-15
- **SaimoTV** (new official app): the SaimoTV TV app for your own M3U/Xtream lists, Stremio addons and radios, installed
  and updated from the control panel ("Repositórios de apps" → SaimoTV). Live channels play straight from the source;
  channels that need a Referer go through the PC. **Saimo account login** works (QR code or e-mail).
- **Films the TV can't play** (4K, HDR, AV1, DTS…) from IPTV lists are converted by the PC, `.mp4` and `.ts` included:
  the PC checks each file before it plays (up to 9 s on slow providers) and remembers the answer.
- **Nuvio TV 1.6.0**: sources that need request headers get them from the PC; a source that refuses the PC plays from
  the TV directly; still startup splash.
- The clock in SaimoTV and Nuvio follows the PC's time zone when the TV's own differs (the TV kept old daylight-saving
  rules and showed one hour ahead).

## 2026-12-05
- **Updates for repository apps**: OpenRange checks GitHub when it starts and every 24 hours (configurable in the
  control panel) and shows a banner at the top of the TV's launcher and of the panel: install now, remind tomorrow or
  close. Updates install from the TV or the panel.
- **Crunchyroll**: "Pular abertura" (and credits/recap) stays available for the whole segment, above the progress
  bar; both hide after a few seconds without a key, and any key brings them back. Before, the button vanished after a
  few seconds and left the progress bar stuck on screen. After one of Crunchyroll's own ads, the bar showed a wrong
  length (a few minutes) and seeking stopped there: the time now comes from the site's own timeline.
- **Rollback**: the version an update replaces is kept. Restore it on the TV with the green key on the app
  (**Opções** → Restaurar versão…), in the panel under the app's **Editar**, or from the banner right after the update.
- **Opções** on the TV (green key on an app): update, restore the previous version, look for an update now,
  hide/show the app; on a store favorite, remove it from the favorites. The blue key (feature test) is gone from the
  launcher.
- Docs: new `docs/navegador.md` (sites through the PC: keys, how it works, adding a site, limits); the changelog
  moved from the README to this file; the Jellyfin client's README is in English.

## 2026-12-04
- **Sites through the PC** (Crunchyroll): a Firefox on the PC, invisible, shown on the TV with remote navigation and
  the TV's own player (audio/subtitles/speed/quality menus, next episode, instant pause/resume). Firefox closes with
  the app and reopens on the site's home.
- Every OpenRange page on the TV can be driven from the PC (`tools/tvctl.py`), for debugging.
- Nuvio TV no longer pops its own "App Update" dialog over the home (the control panel updates Nuvio).
- The PC's sound menu no longer keeps an "OpenRange-TV" output after the app closes.
- **Video conversion by the PC** (Nuvio TV and Jellyfin): AV1, 4K, HDR and DTS/TrueHD files the TV can't play are
  converted on the fly (NVIDIA GPU when there is one, HDR tone-mapped), with seeking and resume. One switch in the
  control panel turns it off.
- **Nuvio TV**: several ←/→ presses in a row become one seek (the picture comes back about 3 s after the last press);
  slow 4K sources no longer pop up the source list; switching the audio language of a converted video stops the
  old conversion at once.

## 2026-12-03
- **Nuvio TV** app: the official web release runs on the TV (scaled 1080p frame, CSS grid fallbacks, on-screen
  keyboard, faster stream lists, focus that no longer gets lost in long source lists, a quick exit from the player).
  Through the PC: the file's own subtitles (PT-BR included) as selectable tracks, OpenSubtitles results for addon
  subtitles, audio language switching on multi-audio MKV files, a notice for AV1/4K sources the TV can't show.
  Subtitle style settings apply. Auto-play and trailers stay off on this TV even when the account syncs them on.
- **Jellyfin**: the server's own web interface can run on the TV (web mode, with playback in our player); embedded
  MKV subtitles extracted by the PC; room for the focus zoom; library tiles show their type.
- **Apps from GitHub repositories** in the launcher, hidden apps and an "all apps" tile; `docs/making-apps.md`.

## 2026-11-16
- One-command install and update: `install.sh` downloads `main`, installs the service, and on later runs applies only
  what changed, keeping your settings.
- First public version: launcher replacing the store, Jellyfin client, phone pairing by QR code, control panel,
  installer for Fedora/Debian/Ubuntu, router DNS setup with automatic fallback to the original store.
