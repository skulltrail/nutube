<p align="center">
  <img src="assets/logo.png" alt="NuTube Logo" width="140">
</p>

<h1 align="center">NuTube</h1>

<p align="center">
  <strong>An essential tool to tackle the ever-growing queue</strong><br>
  <sub>Vim-like experience managing Watch Later, Subscriptions, and more!</sub>
</p>

<p align="center">
  <a href="#-quick-start">Quick Start</a> •
  <a href="#-features">Features</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-roadmap">Roadmap</a> •
  <a href="#-development">Development</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Chrome-Extension-4285F4?logo=googlechrome&logoColor=white" alt="Chrome Extension">
  <img src="https://img.shields.io/badge/Firefox-Extension-FF7139?logo=firefoxbrowser&logoColor=white" alt="Firefox Extension">
  <img src="https://img.shields.io/badge/Vim-Powered-019733?logo=vim&logoColor=white" alt="Vim Powered">
  <img src="https://img.shields.io/badge/License-MIT-blue" alt="MIT License">
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
</p>

<p align="center">
  <img src="assets/screenshots/watch-later.png" alt="NuTube Watch Later Interface" width="800">
</p>

---

## 🚀 Quick Start

### Install a release (no Node.js required)

Choose the package for your **browser engine** from [GitHub Releases](https://github.com/skulltrail/nutube/releases). Use the browser ZIP, not GitHub's source archive. Extract it first.

| Browser | Package | How to load it |
| --- | --- | --- |
| Chrome, Chromium, Helium | `nutube-chrome-*.zip` | Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and choose the folder containing `manifest.json`. |
| Edge, Brave, Vivaldi | `nutube-chrome-*.zip` | Use **Manage extensions** in the browser menu, then **Developer mode → Load unpacked**. |
| Firefox, Waterfox, LibreWolf, Zen | `nutube-firefox-*.zip` | Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the extracted `manifest.json` file. |

**Chromium:** Keep the folder in a permanent location. To update, replace its contents and click **Reload** on NuTube in the extensions manager.

**Firefox:** Temporary add-ons disappear when the browser restarts. For a persistent install, use an approved Firefox Add-ons listing or a trusted, Mozilla-signed NuTube `.xpi` if available. Open `about:addons` and choose **gear → Install Add-on From File**. The unsigned ZIP is not a signed XPI; renaming it won't work.

**First run:** Sign in to YouTube in the same browser profile, allow NuTube to run on YouTube if prompted, and refresh any open YouTube tabs. Click NuTube in the extensions menu. Press `?` for shortcuts or `/` to filter. The full dashboard works independently of browser sidebar support.

### Build and load from source

Use Node.js 24 and npm. From a checkout:

```bash
git clone https://github.com/skulltrail/nutube.git
cd nutube
npm ci
npm run setup -- helium
```

Replace `helium` with `chrome`, `chromium`, `edge`, `brave`, `vivaldi`, `firefox`, `waterfox`, `librewolf` or `zen`. Setup builds the correct target and prints the exact path to select. It does not edit your profile or require signing credentials. Browser policies and sidebar support vary by derivative.

```bash
npm run setup -- firefox --open       # Reveal dist-firefox in the file manager
npm run setup -- chrome --dry-run     # Print the steps without building
npm run setup -- waterfox --xpi /path/to/nutube.xpi --open
```

For `--xpi --open`, the browser must be on your PATH, a named macOS app, or specified by `FIREFOX_APP` (executable path or macOS app name). The browser verifies the signature and asks for approval. Without `--open` the command only shows instructions. `npm run install:firefox` now prepares a temporary build rather than submitting anything for signing.

---

## ✨ Features

- 🧹 **Tame Your Watch Later** - YouTube's Watch Later is a graveyard. Removing videos requires hover → menu → click → confirm for _each one_. NuTube lets you select 50 videos and delete them in one keystroke. Or move them all to a playlist instantly.

- 🔍 **Navigate with Intent** - YouTube's Watch Later has no search. No filtering. Just endless scrolling. NuTube gives you instant fuzzy search, jump-to-top/bottom, and keyboard navigation. Find that tutorial from 6 months ago in seconds.

- 📥 **Queue from Subscriptions** - YouTube's subscription feed is view-only. Want to save something? Click the video, wait for load, click menu, click "Save", select playlist, close modal. NuTube lets you queue videos to Watch Later or any playlist without ever leaving the page.

- ✂️ **Audit Your Subscriptions** - Subscribed to 500 channels but only watch 50? YouTube makes unsubscribing a chore. NuTube shows all your channels in one list with activity indicators. See who's gone dormant. Batch-unsubscribe the noise.

- 🧠 **Smart Queue Ranking + Fuzzy Search** - Rank what to watch next by recency/progress/duration fit with `I`, and find items with typo-tolerant fuzzy search across title/channel/tags/notes.

- 🧩 **Companion Everywhere** - Open NuTube from the extension button, side panel, or the YouTube keyboard shortcut `Alt+Shift+N`.

- 💾 **Portable Backups** - Export/import settings, assignments, watched overrides, hidden videos, and annotations with keyboard shortcuts.

- 🔒 **Privacy-First** - YouTube only, no external services. Zero tracking, no analytics or telemetry. Everything runs locally in your browser. Open source - audit it yourself.

- ⌨️ **Built for Power Users** - Vim keybindings, visual selection mode, undo support, dark terminal aesthetic.

---

## 🔥 Workflows

### Sort Watch Later

Use **Sort** beside search or press **Shift+S**. Choose **Custom** to see the curated YouTube order and make manual moves. Other views sort by channel, genre, upload time, duration, title or Smart ranking. NuTube remembers the view on this device. Switching views clears row selections and leaves the saved queue unchanged.

Upload sorting uses the dates or approximate ages YouTube supplies. Ties keep their saved order and missing values go last. **Genre** uses the video's category when available and marks guesses based on title or channel as inferred. Press **e** and add a tag such as `genre:Sports` to override the label. Unclassified videos appear last.

### Organize Watch Later

Press **Shift+O** on the dashboard to read the full saved queue, including watched and hidden entries. Use the original row numbers to plan moves, even when other rows will shift. For example, to put videos 12 and 15 together after video 3 and move video 17 before video 6, enter the following in **Moves**.

```text
12 15 after 3
17 before 6
```

Choose **Preview** to check the order without writing to YouTube. Use each source once and keep destinations stationary. **Apply order** checks that the playlist still matches the original, sends up to 25 moves in one edit request and reads back the result. Only a verified save updates the local list of entry IDs used for **NEW** markers. Opening Watch Later leaves unavailable videos in place.

If a save is unverified, check the actual playlist before planning again. An edit may have partially succeeded. The organizer never replays the batch. A rate limit pauses requests in the affected YouTube tab for the server's requested interval or one minute if no usable interval was returned.


<details>
<summary><strong>Bulk Cleanup</strong></summary>

```plaintext
v       → Enter visual mode
j/k     → Select range
x       → Delete all selected
W       → Delete all watched videos (uses settings threshold)
```

</details>

<details>
<summary><strong>Quick Categorization</strong></summary>

```plaintext
j/k     → Navigate to video
3       → Move to playlist #3
```

</details>

<details>
<summary><strong>Search & Act</strong></summary>

```plaintext
/       → Type to filter
Ctrl+A  → Select all matches
m       → Move to playlist
```

</details>

---

## ⚙️ Architecture

```plaintext
┌─────────────────────────────────────────────────────────────────┐
│                         NuTube Extension                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐  │
│   │  Dashboard   │───▶│  Background  │───▶│  Content Script  │  │
│   │     UI       │    │   Worker     │    │   (YouTube.com)  │  │
│   └──────────────┘    └──────────────┘    └──────────────────┘  │
│         │                    │                     │            │
│         │                    │                     ▼            │
│         │                    │            ┌──────────────────┐  │
│         │                    │            │   InnerTube API  │  │
│         │                    │            │  (Authenticated) │  │
│         │                    │            └──────────────────┘  │
│         │                    │                     │            │
│         ▼                    ▼                     ▼            │
│   ┌─────────────────────────────────────────────────────────┐   │
│   │              Your YouTube Session Cookies               │   │
│   └─────────────────────────────────────────────────────────┘   │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

NuTube speaks directly to YouTube's **InnerTube API** - the same protocol powering youtube.com.

- **No API keys** - Uses your existing session
- **No quotas** - Direct access like the real client
- **Real-time** - Changes sync instantly

---

## 🗺️ Roadmap

### Chrome Web Store

- [ ] Create developer account ($5 fee)
- [ ] Create and host privacy policy
- [ ] Capture screenshots
- [ ] Submit for review

### Features

- [x] Dark/light theme toggle
- [ ] Export Watch Later to text/JSON
- [x] Playlist reordering
- [ ] Video preview on hover
- [ ] Full video playback in dashboard
- [x] Bulk operations progress indicator
- [x] Side panel + extension-button launch
- [x] Fuzzy search and smart queue ranking

### Improvements

- [x] Better error handling for rate limits
- [x] Retry logic for failed operations
- [x] Keyboard shortcut customization (settings-driven keymap)
- [x] Remember last used tab

---

## 💡 Development

```bash
npm ci                  # Install locked dependencies
npm run build           # Chrome / Chromium build
npm run typecheck       # Strict TypeScript plus checked browser JavaScript
npm run lint            # Source, unit tests and browser tests
npm run test:coverage   # Worker, parsers, library logic and request scheduling
npx playwright install chromium
npm run test:e2e        # Run after the Chromium build, in an isolated profile
npm run package:chrome  # Create the Chrome release ZIP
npm run build:firefox   # Firefox build
npm run lint:firefox    # Validate the Firefox package
npm run package:firefox # Create the unsigned Firefox release ZIP
npm run validate        # Run local release checks
make ci                 # Simulate the complete GitHub CI pipeline
npm run dev             # Watch bundled scripts; rebuild after HTML changes
```

For browsers or enterprise deployments that explicitly support local CRX files, `npm run build` followed by `npm run package -- crx` runs the optional packager. Standard Chrome users should use **Load unpacked** instead. Keep the signing key private and back it up separately. Never distribute the entire artifact directory.

### Releases

CI tests and packages both browser builds on pull requests and pushes to `main`. Download the `release-candidate` artifact from the CI run to try a build before release.

After a successful push to `main`, Release Please uses Conventional Commits to prepare a release pull request with version updates and `CHANGELOG.md`. Use subjects such as `fix(dashboard): sort subscriptions by publish time` for fixes and `feat(playlists): organize Watch Later` for features. The first release starts at `1.1.0` and includes changes after `e682a3a`.

Review the notes before merging the release pull request. Once CI passes on the merge, the release workflow creates the tag and GitHub Release, validates the tagged source, and attaches the Chromium, Firefox and source ZIPs with `SHA256SUMS`.

Release Please uses the repository secret `RELEASE_PLEASE_TOKEN`. Firefox Add-ons submission runs only when the repository variable `INFISICAL_IDENTITY_ID` points to a machine identity configured for the release workflow. The Firefox ZIP on GitHub is unsigned.

<details>
<summary><strong>Project Structure</strong></summary>

```plaintext
src/
├── manifest.json      # Chromium manifest; build.js derives the Firefox version
├── background.ts      # Extension commands, tab readiness and message relay
├── content.ts         # YouTube API integration
├── requests.ts        # Retry policy and per-playlist write queues
├── parsers.ts         # Video and time parsing
├── types.ts           # Extension message protocol
├── library.ts         # Search, sorting, progress and ranking
├── rows.ts            # Dashboard DOM construction
├── dashboard.html/js  # Full dashboard and sidebar
├── options.html/js    # Settings
└── popup.html/js      # Companion controls
scripts/               # Installation, packaging and release checks
tests/                 # Vitest tests and fixtures
e2e/                   # Playwright extension tests
```

</details>

---

## 👀 Troubleshooting

<details>
<summary><strong>"Not logged into YouTube" error</strong></summary>

- Ensure you're logged into youtube.com
- Refresh YouTube, then refresh the extension dashboard

</details>

<details>
<summary><strong>Videos not loading</strong></summary>

- Press `r` to refresh
- Check console (F12) for errors
- Verify Watch Later has videos

</details>

<details>
<summary><strong>Operations failing</strong></summary>

- YouTube may rate-limit rapid operations
- Slow down between bulk actions
- 409 errors are often false negatives (operation still succeeds)

</details>

---

<p align="center">
  <sub>MIT License • Built with ❤️ for keyboard warriors</sub>
</p>
