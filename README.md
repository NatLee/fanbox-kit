# FanboxKit

![FanboxKit saves posts into folders and files named by a template](docs/cover.png)

English | [繁體中文](README.zh-TW.md)

FanboxKit is a browser extension that saves the Pixiv Fanbox posts you have access to. It runs on Chrome and Firefox, including Firefox for Android.

It is an unofficial tool and not affiliated with pixiv. It does not get around paid access: what you cannot see on Fanbox, FanboxKit cannot save.

> **Test coverage.** So far it has only been tried on Chrome and Chromium for Windows, without signing in to Fanbox. Saving content that requires signing in, and everything on Firefox, has **not been tested in a real browser yet**. See [what has been tested](#what-has-been-tested).

## Features

- Save a single post, or many at once: a creator, a tag, or every creator you support or follow.
- Choose between images, attachments, cover, text (HTML or plain text), links and comments.
- Decide on folders and file names with templates and a live preview.
- Filter by file type, price, date, post ID, title and attachment name.
- Choose whether to skip previously saved files. Resume after closing the tab or browser.
- Choose one ZIP per batch or separate archives by size. Play local media in saved HTML.
- Select posts after a scan and see an estimate of the download time. Pin creators and check for updates from the latest saved post.
- Read batches of HTML offline using the contents and previous/next links. Mask your name on Fan Cards and save a PNG or a ZIP of cards.
- English and Traditional Chinese, light and dark.

## Installation

FanboxKit is not in any extension store yet.

### Chrome

Chrome 120 or later is required.

1. Download `fanboxkit-<version>-chrome.zip` from [Releases](https://github.com/NatLee/fanbox-kit/releases).
2. Extract it into a folder that you will keep. Chrome loads the extension from there every time.
3. Open `chrome://extensions` and switch on **Developer mode**.
4. Choose **Load unpacked** and select the folder that contains `manifest.json`.
5. Reload any Fanbox pages that are already open.

To update, replace the contents of the folder and press the reload button on `chrome://extensions`.

### Firefox

Firefox 140 or later is required, or 142 on Android. The ZIP is not signed by Mozilla, so regular versions of Firefox can only load it temporarily, until the browser is closed:

1. Download `fanboxkit-<version>-firefox.zip` from [Releases](https://github.com/NatLee/fanbox-kit/releases) and extract it.
2. Open `about:debugging#/runtime/this-firefox`.
3. Choose **Load Temporary Add-on** and select `manifest.json`.

For Firefox for Android, load the extracted folder over USB as described in [Mozilla's guide](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/).

### Build it yourself

You need [Node.js](https://nodejs.org/) 24 or later.

```sh
git clone https://github.com/NatLee/fanbox-kit.git
cd fanbox-kit
npm ci
npm run build
```

Then load `dist/chrome` or `dist/firefox` as described above.

## Usage

1. Open a post, a creator, a tag, or your home feed on Fanbox. The toolbar appears on the right. On narrow screens it moves to the lower right corner.
2. Click **Page** to open the panel, then choose what to save under **This page**.
3. Click **Jobs** to check progress, pause, continue or stop. The badge shows the total number of jobs.
4. Change names, filters, limits and appearance under **Settings**.

A fresh install or reset defaults to **one ZIP per batch** and a **20 GiB** daily limit. **Skip files that were saved before** is off by default. Upgrades keep your saved choices.

At the top of **This page**, choose individual files, one ZIP or separate ZIPs by size. Files already queued for download keep their original format. Open **Downloads** to turn on skipping. Your dates stay selected when you return.

To review a creator’s files first, choose **Scan only**. It reads posts and waits for your confirmation before downloading attachments, leaving your usual automatic saving preference unchanged. **Jobs** shows file types, counts, known bytes and how many sizes are unknown. Counts include previously saved files even when you choose to skip them. Known size includes only sizes reported by Fanbox. After scanning, choose a format on the same page and click **Start saving**. Saving early may put later files in another archive.

Click the progress beside the panel title to open **Jobs**. The **Job queue** heading shows the default format on the right. Click the heading to change it. Files already queued for download keep their original format.

During a scan or while paused, switch the **Post queue** between **To read** and **All**. Each compact row links to the post and shows its status. Use the arrows or enter a page number to browse 20 posts per page. When the scan finishes or stops, expand the queue in the same place to review all posts found. If you were browsing the list, it keeps your chosen page.

**All** lists posts in discovery order, including posts filtered out, left unchecked before scanning or skipped when you stopped. The list grows as the scan finds more posts. It excludes entire pages the date filter skipped.

The queue has no fixed post count limit. It depends on what Fanbox lists and available browser storage. Changing pages reads local data. On wider screens, use the first and last page buttons to jump to either end of a long list. The file list has its own controls and shows 10 files per page.

### Browse downloads

- **Creator → post → file**. Click a post title to collapse or expand its files. The panel shows the creator’s public cover and avatar when it can identify them on the current page. The extension keeps these image URLs in this tab’s memory only.
- **File sizes**. Each row shows the file size or “Unknown size”. The page total includes only known sizes of content files. A ZIP uploaded by the creator counts as an attachment. The generated ZIP appears separately and does not count toward the page total.
- **Pages and filters**. Lists of 4 to 10 items initially show three, prioritizing active transfers and failures. Click **Show more files** to see the rest. Each page holds up to 10 items. Use the arrows or enter a page number to jump. If a transfer fails, choose **Failed only** or **Try failed files again**.

Progress includes failed, skipped and stopped items. Saving each ZIP counts as a separate step. The results show files saved and ZIPs created separately.

With **Skip files that were saved before** enabled, if two jobs save the same individual file, the second waits for the first transfer. It skips the file on success and can take over if the first fails or is canceled. Explicit re-saves and files inside ZIPs are handled separately.

Use **Pause scan** and **Resume scan** on a job to keep your place. A request already sent can finish. If it was the last post, choose **Start saving** to download the files. **Stop scan** discards the remaining scan steps and keeps the posts already read. **Pause downloads** at the top controls file transfers separately.

Keep a Fanbox tab open while posts are being read. Downloads go on without it.

| Shortcut | Action |
|---|---|
| `Alt+Shift+K` | Open or close the panel |
| `Alt+Shift+S` | Save the current post |

You can change both in the browser's shortcut settings. Click the **FanboxKit toolbar icon** on any site to open the settings tab. Changes save automatically in this browser and sync to the settings in the Fanbox panel. Use the toolbar on the right side of Fanbox to start downloads or view jobs.

### Quick saves, post selection and timing

With automatic saving off, choose **Download now** on a post or press `Alt+Shift+S` to save just that post. Your filters, skip preference and account protections still apply. If the same post has finished scanning with the same choices, the extension reuses that result.

For a creator, choose a publication date range or **All dates**.

- Use **Save posts** for the whole batch. Your automatic saving preference applies.
- For just a few posts, use **Pick posts first**. Once the list is ready, search by title or post ID under **Jobs**. Check the accessible posts you want, then download or scan the selection. Only confirmed posts get detail requests. Unchecked posts are skipped for this job. Attachment types and available sizes appear after scanning. Some sizes may still be unknown.
- To see file totals first, choose **Scan only**. Once the scan finishes, or after you stop it to keep the results so far, open **Jobs → Choose posts**. File totals follow your choices. Unchecked posts stay in the job for later.

The selection list shows ten posts at a time. Selecting all, inverting the selection or clearing it affects matches on every page and preserves choices outside the search. Closing and reopening the panel on the same page keeps your selection. Reloading the page clears unsubmitted choices.

For reading or download failures, choose **Export failures** on the job card. The local JSON covers the entire job, including reasons, file names and original post links when available, even beyond the display limit. Check custom file names for personal information before sharing the report.

After the last list loads, the scan estimate uses the remaining post count and request interval. The download estimate uses known sizes, download spacing and recent speed. It starts with 10 MiB/s until a measurement is available. It excludes unknown sizes, packing and waiting for confirmation. When only file counts are available, the panel may show just the spacing estimate. The estimate adjusts as transfers progress.

### My creators

Open **Creators** to search, enter a creator ID or pin the current creator. Outside private windows, confirmed file and ZIP saves automatically add creators. **Last download** records when you saved a file. **Newest saved post** shows the latest publication date among the posts you saved files from.

**Get updates** includes that whole day and follows your automatic saving preference. **Scan all dates** waits for review and helps find earlier files you missed or left out. Both use your content choices and other filters. They always skip files in your download history, even when the option is off. You can explicitly save skipped files again under **Jobs**.

### Original images, ZIP files and other attachments

In **What to save**, choose an image size and enable **Attachments**. Full-size images and attachments are on by default. Attachments include ZIP, PSD, PDF, audio, video and images uploaded as files. You can save a list of external links. The extension does not download files from those sites.

Choose images, videos, audio, archives, design files and other formats under **Filters → File type**. If filtering is on, make sure **Archives** is selected and check any attachment name conditions.

**Downloads → Pack files into ZIP archives** controls whether to bundle your selections. You can download the creator’s ZIP files with this option off. With it on, each original ZIP stays intact inside the new archive.

### Reduce save prompts

New installations use one ZIP and automatically number duplicate names. To restore these options, click FanboxKit on the browser toolbar, open **Downloads** and select **Use one ZIP and number duplicate names**. The button disappears when these options are active. If prompts continue, check whether your browser asks where to save each download. That browser setting applies to all sites.

- **One ZIP per batch** waits for the batch to be ready and uses ZIP64 when needed. Leave space for temporary files and the final ZIP. Files that cannot be packed are downloaded separately. Saving early or retrying may produce another archive.
- **Separate ZIPs by size** defaults to 1 GiB per archive, adjustable from 0.1 to 3.9 GiB. Each ZIP opens on its own. A file larger than the limit is saved separately.

### Play media in saved HTML

Select **Attachments** and the post text in HTML format. To include previously saved media in a fresh ZIP, leave **Skip files that were saved before** off and start the download from **This page**. Extract all archives into the same folder, preserving paths, then open the HTML. Playback depends on browser codec support. You can also open the file using its link. Media on external sites stays linked.

When you start saving at least two new HTML post bodies together, the first contains the table of contents. Use the links at the top and bottom of each post to browse adjacent posts or open the contents. Separate batches, unchecked posts and skipped documents stay out of this index. Retry any missing post under **Jobs** and keep the original names and folder structure.

### Save a Fan Card

Load the list you need under [Supported creators](https://www.fanbox.cc/creators/supporting). Choose **This page → Collect Fan Cards for a ZIP** and keep the tab visible. The extension reads cards on display and opens recognized Fan Card buttons one by one. Press Esc to cancel. Check each preview and drag over names to mask them. Clear **Include this card** to leave one out. Confirm to save a single ZIP with numbered PNG files.

Batch collection relies on recognizable, readable cards already loaded on the page. It stops automatic interaction when it encounters an ambiguous dialog. You can save missing cards manually. The signed-in page still needs verification.

Open your [Fan Card](https://fanbox.pixiv.help/hc/en-us/articles/360011708673-What-is-a-Fan-Card) under Supported creators. Use **This page → Save a Fan Card** to select a readable canvas at its original resolution. On desktop you can also right-click the card, choose **Save a visible Fan Card as PNG…** and click or drag around the full card. Drag on the preview to cover private details and choose **Save PNG**.

For a manual save, make the entire card visible first. The panel exports the foreground canvas you click. If the name or other text is a separate layer, use the right-click menu to include it. This mode captures the visible tab locally at display resolution and crops it before preview. You can select again if needed.

### Save a creator’s posts by publication date

Start with a creator who has few posts. "Every creator you follow" can take thousands of requests and many hours.

1. Open **This page** on a creator page, post list, individual post or tag page. Find **Creator batch** and the creator’s name. On a tag page this includes posts with other tags too.
2. Pick **All dates**, choose 1, 7, 30, 90 or 365 days, or enter either or both dates. Quick ranges default to **Today** as the end date. Once the lookup succeeds, you can switch to **Latest post**. Both endpoints count in your device’s time zone. A one-day range covers just the selected end day.
3. To save everything you can access in that period, select **Include all content for this job**. This ignores other filters and includes original images, attachments, covers, text, links and comments. Reading comments takes extra time. Leave it off to use your saved content preferences and other filters.
4. Check the dates before choosing **Save posts** or **Scan only**. With automatic saving off, the main button reads **Scan posts**. **Jobs** shows the dates for each batch. You can queue different periods for the same creator separately.

Leave **This page** visible for about 1.2 seconds while the extension is idle. FanboxKit checks the first and latest publication dates Fanbox lists, including visible dates on restricted posts. The date controls become available in place, keeping your entries and keyboard focus. Click a date to open its post. Apply the start or end date separately, or select **Use both dates**.

The lookup reads the page index, first and last pages and any pages with pinned posts. It follows the usual request limits and downloads no files. This tab reuses successful results for five minutes. You can cancel, choose **Find post dates** or **Refresh dates**, or start a batch without waiting.

The panel starts with any dates enabled in Settings. Changes here leave your settings intact and stay with this job if you resume it. Your skip preference, daily limit and request intervals still apply.

## File name templates

Open **Settings → File names**. **Images and cover** and **All other files** have separate rules. The second group includes post text and attachments, even images uploaded as attachments.

Each row represents a folder, followed by the file name. Select a label to change or move it, choose a date format or set the number of digits. Use **+** to add a field or custom text. Choose **Apply** to update the file name on the card and the folder tree below it. The settings tab uses an example. The panel uses the current post once it has been read.

Choose **Template** to edit the rule directly. A slash starts a new folder. The extension is added automatically. If there is a mistake, the last valid template stays in use. The default image template is shown below.

```
<creator.name>/<post.date:YYYY-MM-DD> <post.title>/<file.index:000>
```

| Variable | Meaning |
|---|---|
| `<creator.name>`, `<creator.id>`, `<creator.number>` | Name, ID and numeric ID of the creator |
| `<post.title>`, `<post.id>`, `<post.fee>` | Title, ID and price of the post |
| `<post.date:YYYY-MM-DD>`, `<grab.date:YYYY-MM-DD>` | Dates of publication and of saving. Parts: `YYYY` `YY` `MM` `DD` `hh` `mm` `ss` |
| `<post.tags:_>` | Tags, joined with the text after the colon |
| `<file.index:000>` | Number within the post, here with three digits |
| `<file.name>`, `<file.ext>` | Original name and extension |

Characters that are not allowed in file names are replaced. If a value is empty, the brackets and separators around it disappear as well.

## Protecting your account

Many requests within a short time can get an account blocked. FanboxKit lowers this risk but cannot rule it out.

| Rule | Default | Can be changed |
|---|---|---|
| Requests to the Fanbox API | One at a time, 3 seconds apart plus a random extra | From 1 to 60 seconds |
| Downloads at once | At most 3 | No |
| Time between downloads | 1 second plus a random extra | From 0.5 to 60 seconds |
| After a failure | Wait at least 5 minutes, at most 5 attempts | No |
| Downloads per day | 20 GiB | Yes, or switched off |

The panel warns you when you shorten the recommended intervals or raise or disable the daily limit. Browsing Fanbox yourself causes requests that FanboxKit does not control.

## Limitations

### What has been tested

Tested on 28 December 2026 with Chrome 159 on Windows, **without signing in**, on the real Fanbox site:

- The panel on creator, post and tag pages.
- Saving a public post with its images, cover and text.
- A ZIP archive with 6 files.
- Reading a tag with 15 posts. 11 were read before the test ended.

On 29 December 2026, a signed-out test in Chromium 151 on Windows selected one day for a creator. The extension read 2 of 35 list pages, including the page with a pinned post, and found 2 matching posts with 4 files ready. The live test stopped before downloading.

On the same day, Chromium 151 with local test data verified one ZIP64 containing an attachment over 4 GiB, separate ZIPs, saving again after cancellation, WAV and WebM playback, and preview, masking and PNG export of a sample Fan Card. Native context menu permissions and real Fan Cards remain unverified.

**Not tested in a real browser**: anything that requires signing in, supported and followed creators, all posts of a creator, comments, continuing after a restart, the daily limit, Firefox on desktop and Android, macOS and Linux. The full list is in [docs/manual-test.md](docs/manual-test.md) (Chinese).

Local fixtures on the same date covered quick saves, separate selections, offline navigation, a mixed ZIP, creator updates without repeat downloads, and masking and excluding cards in a batch of three.

### Known limits

- When saving all posts of a creator, public covers of posts you have no access to are not saved, because the list from Fanbox does not contain them.
- Files that require signing in may fail in private windows.
- Fanbox has no official API. A change on their side can break FanboxKit at any time.

### Firefox for Android

- Files are saved through a separate tab that has to stay open, and the browser may ask about each file.
- Folders are only possible inside ZIP archives, so these are used by default. Without them, folder names become part of the file name.
- The browser does not tell whether a file was really saved. Please check your downloads.
- The browser decides what happens when a file of the same name exists.
- There are no keyboard shortcuts.

## Privacy

FanboxKit requests content from FANBOX and its image hosts (`fanbox.cc` and `pximg.net`). It keeps settings, jobs and saved-file history on your device. The developer does not receive your posts or download records. You can export and clear saved-file history, which contains identifiers, sizes and times. Jobs can also contain titles and file URLs.

The [Chrome privacy policy](PRIVACY.md#english) explains how FanboxKit looks up post dates, crops a visible Fan Card on your device and lets you remove stored data.

Pins, creator dates and the speed estimate stay on this device, outside history exports and imports. Clearing history resets dates and speed and removes unpinned creators. Earlier history cannot restore creator dates. Removing a creator leaves files and download history in place.

Please respect the creators. Keep saved posts for your own use.

## Development

| Command | Purpose |
|---|---|
| `npm run check` | Check the types |
| `npm test` | Run the automated tests |
| `npm run build` | Write `dist/chrome` and `dist/firefox` |
| `npm run package` | Build, and write ZIP files for the stores to `release/` |

The project uses TypeScript, esbuild and Preact. The documentation for developers is in Chinese:

- [docs/spec.md](docs/spec.md): what the extension has to do
- [docs/architecture.md](docs/architecture.md): how it is built, and why
- [docs/fanbox-api.md](docs/fanbox-api.md): what is known about the Fanbox API
- [AGENTS.md](AGENTS.md): rules for contributing, for people and AI alike. FanboxKit is written independently, so please do not bring in code from other Fanbox downloaders.

### Releasing

1. Update the version in `package.json` and `package-lock.json`, commit it, and create a tag that starts with `v`. One command does all of this:

   ```sh
   npm version 1.2.3
   ```

2. Push the commit and the tag:

   ```sh
   git push --follow-tags
   ```

GitHub Actions then runs all checks and publishes a release with ZIP files that can be uploaded to the stores. The tag has to match the version in `package.json`.

## License

[GPL-3.0-only](LICENSE). The extension contains [Preact](https://preactjs.com/), which is under the MIT license.
