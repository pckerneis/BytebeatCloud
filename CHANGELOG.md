# Changelog

All notable changes to [BytebeatCloud](https://bytebeat.cloud) are listed here, grouped by month of deployment.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions are named after the month they were deployed in (`YYYY.MM`). Months without a deployment are skipped.

Entries up to November 2026 were reconstructed from the Git history and the merged pull requests.

## 2027.01

### Added

- **Funcbeat mode:** a post can be written as code that returns a function of the time in seconds, as in other bytebeat players. Statements, functions and classes are allowed, and samples go from -1 to 1 (#98).
- **Pinned comments:** the author of a post can pin one comment under it, which then stays at the top of the list (#97).
- **New since your last visit:** a line in the Recent tab of Explore shows where the posts of your last visit start. It is remembered on each device, with or without an account (#149).

### Changed

- Going back to a list of posts shows it at once, where you left it. Lists are kept for up to 5 minutes, or until the page is reloaded (#151).
- Lists of posts only load the beginning of very long code, and the rest when the post is played or copied. Profiles and tag pages now crop long code, as Explore does (#153).

### Fixed

- Profiles, tags and posts no longer load twice for signed-in users, nor does a tab of Explore when switching to it (#151).
- Publishing a very long post no longer times out (#150).
- The server also sets the creation dates of profiles, follows and reports (#150).

## 2026.12

### Added

- **Weekly challenge votes:** everyone can vote for up to 3 entries, separately from favorites, starting with the next challenge. The entry with the most votes wins. Votes stay hidden during the week, then the homepage shows the three best entries (#94).
- **Podiums in the Hall of Fame:** each past challenge decided by votes shows its three best entries and their votes. The podium is saved at the end of the week and no longer changes (#146).
- **Post categories:** an optional category per post, chosen by its author on Create, Edit, Fork and focus mode. Explore and search can filter by one or more categories, and the category label on a post card opens Explore with that filter (#91).
- **Search filters and sorting:** filter by author, by original post ("fork of", forks of forks included), by publication date, or show only forks or only originals. Results can be sorted by relevance, date or favorites, and filters are kept in the address so a search can be shared (#90).
- **Comment editing:** authors can edit a comment for 15 minutes after posting it. It is then marked as edited (#107).
- **C mode:** a post can be written in C, next to the uint8, int8 and float modes. Numbers follow the rules of C, such as whole divisions and 32-bit integers, and only expressions that are valid in C can be saved (#139).
- **Search by mode:** search can filter by one or more modes (uint8, int8, float, C), and the mode label on a post card opens the search with that filter (#143).
- Search now finds partial words (#81).
- Decimal sample rates (#80).
- **iPhone:** posts play even when the phone is in silent mode, and the playing post appears on the lock screen and in Control Center (#89).
- The theme of a weekly challenge can be scheduled in advance (#87).
- **Featured posts:** the homepage opens on a hand-picked selection, with a large view of the code of the post being played. It replaces the trending posts, which stay on Explore (#112). Each visit shows 5 posts drawn at random from the selection (#119).
- **Playlist search:** Explore has a search field for playlists, which looks in their titles and descriptions (#125).
- Announcements appear in a banner for signed-in users, until they dismiss it (#108).
- Focus mode shows the waveform of the formula while it plays (#129).
- **Autocomplete setting:** the new Editor menu of the code editor can show suggestions while typing, or turn them off. By default, they still open with `Ctrl+Space` only (#68).

![Filtering the Explore page by category](public/images/changelog/post-categories.webp)

![Search filters by author and category, with removable chips](public/images/changelog/search-filters.webp)

### Changed

- Playlist pages show the code of the post being played in a large view above the list, like the featured posts of the homepage, and have a Share button (#114). Posts with a textmode visualizer show it there instead of their code (#115). The view stays visible while scrolling through the list, on phones too (#117).
- Signing out asks for a confirmation (#126).
- The visibility of a playlist can be changed after its creation, on its edit page (#120).
- Lists of playlists show their author, their last update and their first posts, with a single Play button. Explore leaves out empty playlists (#122).
- Create, Edit and Fork pages reorganised: the weekly challenge fits on one line with a "Take part" button, editor tools sit in bars above and below the code, and the license is picked from a list that explains it (#92).
- The site and its code editor use the Inconsolata font everywhere. It was only shown to visitors who had it installed (#113).
- The "Princess" theme gets new pastel colors from its author, princesspriscillapt, and is now called "Skyblossom" (#127).
- Feeds load faster (#82).
- The Analytics page loads faster (#109).
- Snippets are sorted by how many users inserted them, instead of how many times they were inserted (#138).

### Fixed

- Play can be pressed again after the audio engine failed to start (#88).
- A visualizer left without code is no longer saved or shown as an empty frame, and the posts already affected are repaired. A visualizer removed on the Edit or Fork page no longer comes back after a reload or a visit to focus mode (#140).
- Unreadable chips, links and buttons in dark themes (#93).
- The theme button shows the name of the current theme after loading a page, instead of always "default" (#128).
- Mentions of users whose name contains a dot or is longer than 30 characters now work (#110), and older mentions without a link are repaired (#111).
- Unlisted playlists no longer appear on the pages of their posts, except for their owner (#119).
- The dates of a post are always set by the server: a false creation date could be sent through the API (#121). Same for playlists, snippets and favorites (#123).
- The sample rate of a post is checked by the server: a negative one could be sent through the API (#133).
- "All rights reserved" posts can no longer be forked through the API: only the site refused it (#132). A post can no longer be declared as a fork of itself. Forks of "Share alike" posts always keep that license (#134).
- Private snippets and post tags are better protected against direct API access, and WAV and video exports run the code of a post in isolation (#135).
- An interrupted save no longer mixes up the order of a playlist, and the playlists already affected are repaired (#136).
- Blocks also apply to the random feed, and to comments, favorites, follows and notifications sent through the API (#136).
- Listening statistics and snippet uses can no longer be recorded in the name of someone else (#136).
- Unlisted playlists can only be read with their link, including through the API (#137).
- Posts whose title is only spaces or invisible characters appear as "(untitled)", so their links can be seen, for example in notifications (#131).
- Search engines receive the full list of posts and tags: the sitemap only contained the static pages (#145).

## 2026.11

### Changed

- Fewer requests to the hosting provider, and static files are now cached by the browser (#78).

### Fixed

- Regular expression literals were broken when an expression was minified (#79).

## 2026.09

### Added

- Experimental **textmode visualizer**, which also draws a cover for each post (#74).

![A textmode visualizer drawing a waveform while the post plays](public/images/changelog/textmode-visualizer.webp)

### Fixed

- Other users' drafts could be visible (#75).
- The page scrolled to the comments section more than once (#76).

## 2026.06

### Added

- "Princess" theme (#70).
- Byte count shown on posts (#69).

### Changed

- Long posts fade out at the bottom instead of being cut, and editors outside the screen are unloaded to keep scrolling smooth (#66).

### Fixed

- Favorite state not always up to date (#69).

## 2026.05

### Added

- **Theme editor:** customise the interface and code editor colors, with transparency (experimental) (#59).
- **Autocompletion** in the code editor, including your own variables (#65).

![Creating a dark theme in the theme editor](public/images/changelog/theme-editor.webp)

![Completing variables and functions in the code editor](public/images/changelog/autocompletion.webp)

### Changed

- Maximum sample rate raised to 96,000 Hz (#58).
- Larger maximum expression size (#64).
- Relative dates now show months (#63).

### Fixed

- User mentions not always detected (#57).

## 2026.04

### Changed

- Longer post descriptions allowed (#55).

### Fixed

- Mentions of usernames containing uppercase letters (#54).

## 2026.03

### Added

- **Random** tab on the Explore page (#52).

## 2026.02

### Added

- **Search** for posts (#46).
- **Snippets:** create reusable pieces of code and insert them in the editor, sorted by how often they are used (#48, #49).
- Auto-skip duration can be set for each post (#44).
- You can fork your own posts (#50).

![Searching and inserting a snippet in the editor](public/images/changelog/snippets.webp)

### Changed

- Expression length is counted in bytes rather than characters, with more length categories (#47).
- Post length is also limited on the server (#45).

### Fixed

- Keyboard shortcuts in modal forms (#47).

## 2026.01

### Added

- **Play queue**, with auto-skip progress bar, shuffle and auto modes (#29).
- **Focus mode:** a distraction-free editor with its own player controls and publishing panel, and a share link (#39, #40).
- **"What is bytebeat?"** page, with a section on the history of bytebeat (#27, #28, #31).
- Swipe left or right to change tabs on mobile (#34).
- Tooltip listing who favorited a post (#42, #43).
- Usernames included in exported file names (#26).

![The play queue with auto-skip](public/images/changelog/play-queue.webp)

![Writing and publishing in focus mode](public/images/changelog/focus-mode.webp)

### Changed

- Feed and Recent tabs are ordered by publication date (#38).
- Layout fixes on mobile (#30, #37).

### Fixed

- Countdown to the next post was not reset when playing a post (#33).
- Auto-skip timer not reset when the post changes, back button corrupting the history, and code colors in video export (#41).

## 2025.12

First public release. BytebeatCloud went live on December 5, 2025, after a week of development; this entry covers everything up to the end of December.

### Added

**Creating**

- Code editor with syntax highlighting, live validation with error location, and live update while playing.
- Modes: unsigned int, signed int and float, with preset or custom sample rates up to 48,000 Hz.
- Stereo expressions, persistent state between samples, and a more permissive syntax (`for`, `while` and `if` statements, arrays, strings, undeclared variables).
- `Ctrl+Space` to play and stop in the editor.
- Drafts, with unsaved changes protection.
- Fork any post; the post page shows its full lineage tree.
- Post descriptions with tags and mentions, with autocompletion.
- Post licenses, fixed once a post is published.
- Export to WAV and to video.
- Create page usable without an account, with a share link.

**Listening**

- Player in the footer that keeps playing while you browse, with a waveform visualizer, volume control and a compact layout.
- Playlists: create, edit, reorder (including on touch screens), delete, and play them with auto and shuffle modes.

![A playlist page](public/images/changelog/playlists.webp)

**Discovering**

- Explore page with Feed, Recent and Weekly Challenge tabs, a feed personalized by the users you follow, and infinite scroll.
- Tag pages.
- Post detail page with rich link previews for sharing.
- Pull-to-refresh and "back to top" button.

**Social**

- Sign in by email, with username onboarding.
- User pages with bio and social links, follows, favorites and notifications (updated in real time).
- Comments with replies, and comment rate limiting.
- Block and report users, posts and comments.
- Creator analytics with an activity heatmap.

**Weekly challenge**

- A weekly theme, with participation through a tag, a "Bytebeat of the Week" section on the home page, a Top Pick badge, a winner notification and a hall of fame.

![The Bytebeat of the Week section on the home page](public/images/changelog/weekly-challenge.webp)

**Site**

- Several color themes, applied to the visualizer and the code editor.
- Mobile layout and installable web app.
- Terms of service, privacy policy and legal notice.
