<!-- dreymail. Copyright (C) 2026 samschultzponsys.
     Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE. -->

# DreyMail roadmap

What DreyMail does and what is planned, kept up to date with each release. Done items name the
version they arrived in; details are in [`CHANGES.md`](CHANGES.md).

**Use case:** a self-hosted portal for several mail accounts per user (Gmail, Outlook / Microsoft
365, Purelymail, any IMAP/SMTP), in desktop browsers, the Linux and Windows apps and on Android. No
iOS requirement. Mail stays on the providers; at most a minimal encrypted cache.

## Planned

- [ ] The assistant report by email once a week (with the daily digest's mail).
- [ ] Mail merge: a schedule for the sends, and a per-person attachment column.
- [ ] Remind me if no reply: a list of the messages waiting, to cancel one.
- [ ] Long-press a message on a phone for the same menu as right-click.
- [ ] People you invite often: groups (one tick for a whole team).
- [ ] AI sort: a test run on a few messages that shows where each would go before anything moves.
- [ ] Hold new mail for every app, not only DreyMail: a Gmail filter (or Outlook rule) that skips
      the inbox, with the assistant moving each message into the inbox once sorted.
- [ ] Move a desktop app's on-device mail and settings to a server (and back): export and import
      of accounts, rules and calendars.
- [ ] Several messages being written at once, each minimized to its own bar.
- [ ] Save several selected messages (or a whole conversation) as one PDF.
- [ ] A macOS desktop app (it would also run on its own, like Linux and Windows).
- [ ] Stop attaching the two-part copies of the desktop files (`DreyMail-26.11-…`) once every desktop
      install runs 26.11 or later (they are there so apps older than 26.11 find their update).

### Not planned
- JMAP: only a few providers offer it (mainly Fastmail and Stalwart), and they also offer IMAP,
  which DreyMail already supports. It would mean a second mail engine next to IMAP.
- Export of whole mailboxes: mail stays on its server (one message can be saved as a file: Save
  as, 26.12.45; or as .eml from Show original).

## Done

### Accounts, look and layout
- [x] Mailbox and group changes (icons, colors, names) reach every device at once, the Android app's
      notification icons too; a blocked server and slow mail cache steps logged (26.11.5).
- [x] A cached folder's list waits at most 2 s for the mail server, then comes from the copy; slow
      lists, sign-ins and connection waits logged with where the time went (26.11.4).
- [x] Light checks without CONDSTORE (Microsoft 365): the newest 500 messages' flags, deletions from
      the message count, the whole folder every 5 minutes in the background (26.11.3).
- [x] Lists and actions never wait behind loading ahead or filling older mail (both on the background
      connection); an open waits for a background download at most 0.4 s; slow requests logged (26.11.2).
- [x] Calendar versions `YY.M.N` (year, month, count from 0 each month), short in the app's footer;
      releases go out when ready instead of with every change (26.11.0).
- [x] Writing on a phone: the fields fold into one line while typing the message, Send in the title
      bar, formatting while text is selected; the composer ends above the keyboard (26.12.0).
- [x] Attaching on a phone: the bottom buttons wrap so Attach stays in view, Attach in the title bar
      while typing (26.12.5); several pictures picked at once in the Android app (26.12.6); the
      attachments under the message with picture thumbnails, also while typing; upload progress;
      their total size, a warning over 20 MB, and nothing uploaded over the limit (26.12.7).
- [x] The reminder window fits a phone, also with larger text: Snooze on its own line, Dismiss all in
      view, at most about half the screen tall (14.7).
- [x] Fix: Dismiss and Snooze in the reminder window could hang on a phone; they take effect at once
      and are sent in the background, with a timeout and one retry (26.12.14).
- [x] Fix: a search the mail server refused (Microsoft 365 limiting) emptied the cached inbox; damaged
      copies are filled again by themselves, and not trusted for listing meanwhile (14.6).
- [x] Connections per mailbox kept within a limit (`DREYMAIL_IMAP_CONNECTIONS`, 6), extra ones closed
      after a minute unused; background downloading paced (`DREYMAIL_CACHE_BACKGROUND_MBIT`, 20);
      word searches from the index without asking about every folder (about 1 s → under 10 ms);
      actions never queued behind a sync; Settings → Server → Speed (real timings); the Speed
      workflow on every push to main; your list shown at once when starting, per device (off unless
      chosen) (14.5).
- [x] Starts faster: the app's script compressed and split (Settings, Calendar and other windows load
      when first needed), versioned files cached for good, the first requests started by the page itself
      while the script downloads (remembered per page, addresses only), the loading screen no longer
      waits for the folder list (14.4).
- [x] Folders list at once from the copy (checked in the background), a folder never opened before
      in 0.7 s instead of 1.6–3.4 s, no more once-a-minute stall for the folder list (14.3).
- [x] Measured speed-ups (benchmark against a simulated Office 365 link): new mail's content fetched
      alongside the sync, a conversation's messages in one IMAP request, remote images found in a light
      pass instead of a second sanitizing, messages up to 50 MB kept (14.2).
- [x] Pictures and attachments open at once: messages up to 25 MB kept, the last opened kept decoded in
      memory, the viewer fetches the neighbouring pictures, big messages decoded on worker threads (14.1).
- [x] Messages open faster: new mail listed before its content downloads (newest first, an open joins
      the download), a connection only for opening messages, one round trip, the messages around the
      open one and the one under the mouse fetched ahead (14.0).
- [x] New mail's content comes with it, in every folder (Sent Items too), so it opens at once (13.9).
- [x] A loading screen while DreyMail opens (web page and desktop app) instead of a black window and
      an empty mailbox; pages notice a server update and reload; a banner when the desktop or Android
      app is older than the server, with Update (13.8).
- [x] Search everywhere (all mailboxes, plus contacts, tasks, calendar and settings), a search box
      per mailbox, whole-mailbox search by default; folders pinned to a bar above the list, dragged
      into order; inbox tabs off by default; images from everyone you know or from all mail (12.1).
- [x] Right-click a folder: mark all as read, pin or unpin; the open mailbox's icon, name and folder
      at the top of the folder bar (11.3).
- [x] Pinned folders as one flat list in a dragged order, wherever they sit in the tree; unread in
      folded or unpinned folders as a filled bubble that flashes on new mail (11.1); no ⌄ line when
      every folder is pinned (11.2).
- [x] DreyMail's own icon and brand (1.1), name and identity throughout (1.5).
- [x] "All inboxes" can be turned off (1.2).
- [x] Per-account colors (presets or any color); the whole app recolors per open account (1.2).
- [x] Groups get every icon a mailbox can have (picture, provider or website icon); right-click
      a group's name to edit it (7.2).
- [x] Flatpak update command restarts DreyMail on the new version (7.1).
- [x] Right-click the folder bar's empty space for New group… (7.4).
- [x] Collapsed folder bar: groups as tinted panels, unread dots, built-in mailbox icons, no
      sideways overflow (7.5).
- [x] Flatpak notifications also while the window is in the background or the tray (KDE Plasma);
      mailbox pictures and provider icons in notifications in any format (7.3); clicking one opens
      the message there too (8.3).
- [x] Drag to rearrange groups and mailboxes in the sidebar, into and out of groups (7.0).
- [x] Desktop notifications for every mailbox, always, with the mailbox's name, icon and color, and a
      test button; provider icons from the favicon services when a site refuses servers (6.9).
- [x] Reading toolbar: bigger buttons with names (arrow, per device); buttons pinned to each
      message of a conversation, chosen in Settings → General (6.8).
- [x] Conversations scroll as one page (each message as tall as it is); faster opening (folder
      lists on their own connection, pictures wait at most 5 s); emoji from Outlook for iOS (6.7).
- [x] Flatpak fallback update command finds the file in the Downloads folder (6.6).
- [x] Signatures made for Outlook: import from its .zip or .htm and pictures, table layout kept,
      up to 1.5 MB; pictures in messages sent as inline attachments (6.5).
- [x] Links in DreyMail's own pages (a signature, a hint) open outside the app, never in place of
      it; the desktop app has Back and Back to DreyMail (6.4).
- [x] Notification previews up to about 1,000 characters with their paragraphs, for expanded
      notifications (6.4).
- [x] Flatpak updates: one command that downloads and installs, with downloading by hand as the
      fallback (6.3).
- [x] Desktop app: minimize to the tray, and the tray icon shows and hides the window (6.2).
- [x] Dialogs with forms (Accounts, Settings, AI assistant, Calendar) no longer close on a click
      outside them (6.2).
- [x] Mailbox icon from any provider in a list, or any website, whatever the address (6.1).
- [x] Right-click a mailbox's name to edit it, collapse it or show all its folders (6.0).
- [x] Notifications can show the start of the message too; that setting is in the Android app (5.9, 6.0).
- [x] Grips on the pane edges; the folder bar's width can be dragged too (5.7).
- [x] Every folder cached, not only INBOX and Sent: filled in the background when a mailbox is
      added or a session opens, on its own connection, so other folders open at once (8.1).
- [x] Folder lists kept in the encrypted cache across restarts and refreshed in the background (5.5).
- [x] Message list width dragged and kept per device; folder lists shown at once from the last known
      one; Settings tabs fit on phones (5.4).
- [x] Images load by themselves for your own domains, people you write to, and (optional) images on
      the sender's own domain; folder lists load per mailbox; Calendar, Scheduled and Saved searches
      can be hidden from the sidebar (5.3).
- [x] Pinned folders in the sidebar, the rest behind a "show all" line (5.2).
- [x] Subfolders fold away in the sidebar, the same on every device (8.8); a real folder tree with
      Inbox and Sent foldable, Gmail's built-in mailboxes at the top, folding with pins (9.4).
- [x] The calendar as a page of its own (`/calendar`) with a clear button under Compose (8.9).
- [x] Server and client versions side by side at the bottom, with a warning that says what to update (9.1);
      one short label under your name, red with a "!" when out of step (10.0).
- [x] Phone transitions: DreyMail's own plain slide by default; the running squirrel stays as a
      choice (10.0).
- [x] Attached pictures open in an image viewer; a download arrow on their chip (9.3).
- [x] Conversations or single messages, per mailbox (5.1).
- [x] Mailbox groups: sidebar sections that expand and collapse, with a shared color, icon and
      notification switch (4.9).
- [x] Per-account icons, 38 built in, shown in the sidebar and notifications (2.9); your own
      uploaded picture as an icon, with size, position and background (3.0), also while adding a
      mailbox (4.7); the mail provider's own icon in one click (5.0).
- [x] Signatures per account or shared across accounts (1.3).
- [x] Interface size per device; tablet and foldable two-pane layout (2.0).
- [x] Your name and profile picture (initials in the app color without one) at the bottom left,
      showing photo, name or both (1.7, 2.5–2.8).
- [x] Version and changelog at the bottom left, with an update dot for administrators (1.8).
- [x] Settings grouped into This device / Your account / Administration (2.2, 2.5).
- [x] "Add a mailbox to get started" screen (2.5).

### Providers and mail
- [x] Search from the index finds the start of a word in the subject, names and addresses, and the
      parts of joined-up names ("franko" finds FrankoLighting) (26.12.36); any part of the subject,
      a name or an email address, without growing the index (26.12.37).
- [x] Faster searches on the mail server: found messages and their conversations from the copy,
      headers read ahead for the first search; opening mail never queued behind mail fetched
      ahead (26.12.40).
- [x] Calendar: a change made in DreyMail shows at once (read back by id); open calendars ask
      again every 30 s (26.12.40).
- [x] API answers compressed (brotli/gzip); a folder's list asked for ahead when pointed at or
      pressed in the sidebar (26.12.41).
- [x] Search filters (sender, recipients, subject, flags, attachments, date, size) answered from a
      complete copy; no NOOP after selecting a folder for a list or search; the refresh button
      waits for the folder on screen only (26.12.42).
- [x] A mailbox change reaches the open list after 150 ms instead of 400 ms (26.12.43).
- [x] Drafts saved every 30 s while writing (removed again on Discard); saving a draft answers
      once it's stored, without fetching it back; attachments by pasting (pictures, files copied
      in the file manager in the desktop app, pictures from the web) and by dragging them in; the
      composer minimizes to a bar (26.12.44).
- [x] Save a message as a PDF, a Word document or a picture (PNG, JPG, JPEG XL) (26.12.45).
- [x] Saved PDFs with selectable text; Save as buttons beside each message; Ctrl+P prints the open message (26.12.46); in the Android app as one Save as button (26.12.47).
- [x] The desktop app saves files straight into Downloads or a chosen folder, or asks (Settings → This device → Saved files) (26.12.48).
- [x] The composer fits above the on-screen keyboard on open foldables and tablets (26.12.49).
- [x] Sending never asks to discard the message, and a held Ctrl+Enter sends it once (26.12.51).
- [x] Show original: a message's source with a Message ID, SPF, DKIM and DMARC summary; copy or
      download as .eml (26.11.6).
- [x] Search index in the mail cache (keyed word hashes): word searches of fully copied folders
      answered at once; space per user split across mailboxes evenly or by share (12.3).
- [x] Outlook.com, Hotmail and Microsoft 365 with Microsoft sign-in (2.2).
- [x] Gmail with Sign in with Google, next to app passwords (2.3); both offered side by side with
      what each gives and costs (4.2).
- [x] Provider list with server settings filled in (and picked from your address), or custom (4.3).
- [x] Gmail labels shown in the message list (10.9).
- [x] Gmail: Archive moves to All Mail (no "Archive" label); a message's labels shown, added and
      removed (9.7).
- [x] Shared Microsoft 365 mailboxes, opened with your own sign-in (10.5).
- [x] S/MIME: signatures checked, encrypted mail opened, sending signed and encrypted (10.6).
- [x] Contacts (DreyMail's own, Outlook, Google) and Tasks (DreyMail's own, Microsoft To Do, Google
      Tasks) as pages of their own (10.4).
- [x] Follow-up flags with due dates, reminders and Mark complete (10.1).
- [x] The company directory (Microsoft 365, Google Workspace) in address suggestions, allowed per
      mailbox (10.3).
- [x] Importance (high / low) sent and shown; read receipts asked for and answered; printing (9.9).
- [x] Search with a visual filter builder (accounts, where, from/to, subject, text, dates, size,
      attachments, starred, replied) and saved searches as smart folders (2.4).

- [x] Copy verification codes; unsubscribe button; block sender (address or domain); mailbox health
      warnings (3.4).
- [x] Not spam in Junk: back to the inbox, marked `$NotJunk`, sender unblocked (8.5).
- [x] Spam button (to Junk, marked `$Junk`) (8.6).
- [x] Address suggestions from sent and received mail, per mailbox, group, chosen mailboxes or all;
      addresses as bubbles; Cc/Bcc lines shown per mailbox, group or all, with a pin (8.6).
- [x] Sending list under Compose: mail in its send delay with a countdown, Undo (opens it again) and
      Send now (8.7).
- [x] Buttons pinned to every opened message, not only in conversations (7.8).
- [x] Auto-replies (out of office, sick, on leave, …) per mailbox, per group or for all, with dates,
      sent by the server (7.9).
- [x] Install the app: the right download and steps per device; "Open this page in the app" via
      `dreymail://` links in the desktop and Android apps (8.0).
- [x] Send later and undo send, sent by the server (3.5); Schedule button with more quick times,
      send delay presets up to 5 minutes and a custom delay up to 10 (7.7).
- [x] Today stands out in every calendar view: tinted, outlined, a **Today** tag and a bolder
      "now" line (26.12.23).
- [x] A new Google or Outlook event shows right away: waited for until the provider lists it; a
      changed calendar read live for two minutes; refresh reads live (26.12.35).
- [x] Teams meetings for every Outlook calendar of a work account, also when Microsoft reports
      Skype for Business or no meeting kind (26.12.34).
- [x] Add a Teams meeting offered for new events in any calendar (ticking it moves the event to the
      Outlook calendar); new events start in the calendar used last (26.12.33).
- [x] Calendar kept on the server and in the app: answered at once while read again, ranges read
      ahead, kept on the device with mail; people you invite often as checkboxes, with
      recommendations (26.12.32).
- [x] Calendar: DreyMail's own calendars with colors and show/hide checkboxes, grouped by mailbox,
      shared with other users (view or edit), repeating events, month/week/day/agenda views (3.8).
- [x] Google, Outlook and CalDAV calendars next to DreyMail's own, read and written live; answering
      invitations (Yes / Maybe / No) from the message (3.9).
- [x] Full repeats: every N, chosen weekdays, n-th or last weekday, until a day or N times; change or
      delete this event, this and following, or all events, also for Google, Outlook and CalDAV
      series (9.5).
- [x] Guests and invitations: Google and Outlook send them; DreyMail emails iTIP invitations,
      updates and cancellations for its own and CalDAV calendars, and records guests' answers (9.5).
- [x] Teams meetings (Outlook work accounts) and Google Meet with the event; Join buttons for
      meeting links (9.5).
- [x] An event's message shown in full with links that open; saving a Google or Outlook event leaves
      an unchanged message as it is (26.12.50).
- [x] Names of your own for calendars (the provider's shown on hover); a mailbox's calendars in its
      color; the event editor's calendar list grouped by mailbox (12.4).
- [x] Microsoft 365 group calendars (read and write), where allowed (12.5); the calendar list
      says why they're missing (permission not granted, no Microsoft 365 groups) (26.12.1).
- [x] Dragging an event with guests asks whether to send them the update (Send / Don't send /
      Cancel); drag in the month view and the all-day row; the event window stays open on a click
      beside it (26.12.1).
- [x] This and following for Google, Outlook and CalDAV series too (10.9).
- [x] Propose a new time when answering; accept or decline guests' proposals (10.8).
- [x] Meeting rooms from Microsoft 365 and an administrator's list, booked with their availability (10.7).
- [x] Drag events to another time or day; Show as (busy, free, tentative, away, working
      elsewhere); scheduling assistant with guests' free/busy and Next free time (10.2).
- [x] Reminders: notifications on every device from the server, and a reminder window with Join,
      Snooze and Dismiss, in step across devices (9.5).
- [x] Automatic inbox tabs: Personal / Updates / Newsletters, without AI (3.7). Rules with a match
      preview are part of the AI assistant (Test this rule, 3.1).

### Apps and notifications
- [x] Phone notifications aren't held back all day by a DreyMail window left focused on an
      unattended or locked computer: being in front of the app needs recent use and expires (26.12.36).
- [x] Each device skips only its own notification while it is in use; DreyMail open on other
      computers, browsers or phones never silences the phone (26.12.38).
- [x] Android "always notify" (on by default): every notification reaches the phone and stays until
      dismissed there, even when the mail is read elsewhere (26.12.39).
- [x] Android: optional conversation notifications with the mailbox's icon on the left, above
      other apps (11.4); the icon on each side chosen: mailbox, group, color (11.5).
- [x] Android Back stays within the mailbox you are in; at an inbox it leaves the app (11.6).
- [x] Desktop apps for Linux (deb, rpm, flatpak) and Windows, with per-account colored
      notifications and an updater that knows how it was installed (1.6).
- [x] Desktop apps run DreyMail by themselves, without a server ("Run on this computer"; 26.12.17).
- [x] Offline: while the server can't be reached the apps open with a copy of the app and the mail
      kept on the device, say so in a banner and switch back online by themselves; with nothing
      kept, the desktop and Android apps show their own retrying page instead of a proxy's
      "502 Bad Gateway" (26.12.18).
- [x] Offline actions: archive, delete, move, mark read, flag, snooze and send while the server is
      down, done once it's back (26.12.19).
- [x] An assistant's cleanup no longer slows the app: folder lists fetched one at a time per mailbox,
      the app refreshing only what changed, mail read in worker threads (26.12.20).
- [x] Phones: the reading toolbar along the bottom, no second row of big buttons; the action wheel,
      a dot whose actions fan out to slide onto (26.12.21).
- [x] Desktop and Android apps offer an update once its file is attached; the release page says
      when the apps are still being built (26.12.17).
- [x] Desktop deb and rpm update in one click: download, password prompt (pkexec), install,
      restart; checked against the release's SHA-256 (26.11.7).
- [x] Android: attachments are saved into Downloads (they were lost) with progress, and open with a
      second tap; in a browser, saved PDFs, pictures and text open in a tab (26.12.9).
- [x] An opened message never stays blank on a phone: requests no longer wait for the device to
      report being online; a spinner until it loads, Try again when it can't (26.12.9).
- [x] Snappier phone taps: the first Reply/dialog opens without React's suspense wait, the quoted
      copy is fetched ahead, and list rows don't redraw for unrelated changes (26.12.9).
- [x] The composer opens without restyling the whole app; reused date formatters (26.12.9).
- [x] Codes: picked from what the message shows; first in notifications, with a Copy button on Android (26.12.10).
- [x] Clean notification previews (no "&nbsp;" runs or invisible padding) (26.12.10).
- [x] The first messages of the list and those around the open one fetched into the app ahead (26.12.10).
- [x] Faster from a notification: its message is asked for first thing and shows before the list; the
      Android app opens it in the running app instead of reloading (26.12.11).
- [x] Reply and Forward keep the original out of the editor, folded behind "•••" (26.12.11).
- [x] Recent mail kept on the device (lists and opened messages, IndexedDB), on by default in the
      installed app (26.12.11).
- [x] A full right-click menu on messages in the list, also for several ticked ones (26.12.11).
- [x] Desktop right-click menu: copy, cut/paste, spelling suggestions, links, pictures, Back/Forward/Reload; DreyMail's own menus lead with Copy sender's address and Copy subject (26.12.8).
- [x] The flatpak updates in one click too: installed with the host's flatpak, then a restart
      (26.12.2).
- [x] Android app with instant, end-to-end encrypted notifications (Firebase), a notification
      channel per account (own sound), tinted and colored icons, and an in-app updater (1.9, 2.0).

### AI mailbox assistant
- [x] No "disconnected" while the AI works: requests that take a while run as server jobs the app
      checks on, so the browser's connections stay free; closing a window leaves its work running
      in the background with a corner card, no button needed (26.12.32).
- [x] Rule actions that send and write: forward, AI reply drafts (saved in Drafts), one-click
      unsubscribe, Outlook categories through Microsoft Graph (9.8).
- [x] Plain-language rules with exact conditions, run on new mail, test, history with undo; AI
      connections (Anthropic, Gemini, OpenAI-style, local LM Studio/Ollama/…) per user or shared,
      per mailbox, with daily limits; accuracy slider; at-your-own-risk notice; permission and
      per-user switch (3.1).
- [x] Clean up: sort existing mail in batches with progress; senders grouped by volume with archive
      all, always archive and one-click unsubscribe (3.2).
- [x] Learning mode: per mailbox for up to a month, suggested rules with evidence, review when it
      ends (3.3).
- [x] Rules suggested from the mail itself, no learning period: the inbox folded into kinds of mail,
      a few AI requests for the lot, groups by what the mail is about (each location, client,
      project) with an optional hint, exact conditions where they suffice (26.12.23).
- [x] Suggestions checked before accepting (which messages they'd take), learned from your own
      folders too, and run over the whole inbox once accepted (26.12.24).
- [x] Rules that can never apply marked, with Move it above; corrections noted when you move mail a
      rule sorted; export, import and copy rules between mailboxes (26.12.24).
- [x] Rule actions Flag for follow-up, Notify me anyway, Don't notify me; unsubscribe from several
      senders at once (26.12.24).
- [x] Ask your mail (answers with their sources), Summarize a message or conversation, a daily
      digest per mailbox, invoices read into a table with CSV, AI usage per feature (26.12.24).
- [x] Reply templates, own or shared, filled in by the AI from the message answered (26.12.24).
- [x] Shared mailboxes: assign a message, mark it done, team notes, the Assigned page; send from a
      mailbox's other addresses (replies from the one mail was sent to); search folders by name
      across mailboxes (26.12.24).
- [x] A Files page: mail with attachments from every mailbox, its files a click away (26.12.24).
- [x] An assistant report in History: per rule sorted, undone and moved elsewhere, errors, AI
      requests, idle and often-undone rules pointed out (26.12.24).
- [x] Desktop apps find other copies left by earlier installs (rpm/deb next to a Flatpak, per-user and
      system-wide Flatpaks, Windows per-user and all-users) and remove them on request (26.12.27).
- [x] Every long job (suggestions, invoices, mail merge, cleanups) in the bottom-corner card, with
      Stop and a way back to it (26.12.25).
- [x] A command palette (Ctrl+K) for folders, pages and the assistant; remind me if no reply; mail
      merge from a CSV, one message per person (26.12.24).
- [x] New mail shows in DreyMail once the assistant has sorted it (90-second fallback); mail arriving
      mid-sort is no longer skipped (26.12.12).
- [x] Cleanup goes on where it stopped (daily limit or Stop), waits out brief AI-service trouble,
      up to 5,000 per run (26.12.12).
- [x] The assistant's work goes on after a restart or update: cleanups (and the next day after the
      daily limit), new mail it was sorting; the mail cache and search index fill on at start (26.12.16).
- [x] AI sort in the cleanup: no rules, the AI picks each message's folder in any folders (also
      ones already sorted into), can make folders, and then suggests rules in the order they should
      be checked, the mailbox's own rules placed among them (26.12.31).
- [x] Cleanup in the background with a card in the bottom corner (click to open); the assistant's
      mail server work on its own connection, so yours isn't queued behind it (26.12.15).
- [x] Check limits: reads what the AI service allows for the key and model and suggests the daily
      limit and a requests-a-minute pace; a used-up daily quota stops a cleanup (26.12.13).

### Administration and security
- [x] Backups: your own password-protected file (restores here or on another server) and
      automatic daily copies of the database, restorable per user (11.9); each device's own settings
      (browser, desktop and Android app) saved on a schedule or by hand, and as a file (12.0).
- [x] Stay signed in on trusted devices (sliding sessions) and the idle app lock unlocked with a
      passkey, kept by the server (9.6).
- [x] One copy of sent mail in Sent: providers that file it themselves aren't given a second one
      (9.6; per-provider defaults since 4.3).
- [x] Settings → Storage: space used per user (mail cache per mailbox, own data by kind) and the
      database files' sizes (8.2); clearing a user's mail cache, per mailbox or all (8.3).
- [x] Sign-in settings (OIDC, password login, registration) in the UI, env overrides locked (1.4).
- [x] Server settings in the UI (new-mailbox defaults, mail cache, limits, push contact, update
      check), stored in the database, compose-file variables winning and shown locked (9.7).
- [x] Connecting single sign-on to an existing account (4.4); connecting replaces the password,
      disconnecting sets a new one (7.6).
- [x] Automatic single sign-on with `/login` as the way back in; OIDC redirect URIs shown for the
      address you're on (4.0).
- [x] User management in the app (1.4); roles with permission flags (Superadmin, User and custom
      roles) and per-flag checks on every administrative action (2.5).
- [x] Outlook, Google and Android (Firebase) setup in the UI with walkthroughs (2.0–2.3).
- [x] Reminder in every Superadmin's calendar to renew the Outlook client secret (4.8).
- [x] Privacy page at `/privacy` for the Google and Microsoft app registrations (4.1).

### License compliance
- [x] Source code link (AGPL §13) on the sign-in page, in What's new and in Settings (3.2; credit
      trimmed to the README's end in 4.0).

### Releases
- [x] Every version gets a GitHub Release with the image, desktop apps and APK; runs queue per
      version; Node 24 everywhere (2.7, 2.8).
