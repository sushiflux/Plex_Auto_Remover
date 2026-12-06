---
title: Plex Auto Remover
subtitle: User Handbook
tagline: Smart disk clean-up for your Unraid Plex server
version: vNEXT
date: 2026-11-23
status: Pre-release
classification: Public
copyright: © 2026 SushiFlux
lang: en
---

## 1. What Plex Auto Remover does

**Plex Auto Remover** helps you keep the disks of your Unraid server tidy. The app checks your Plex server regularly. It finds movies and shows that **nobody** has watched for a long time (default: 90 days). You review the findings in a web interface. Only what you explicitly confirm is deleted.

The main points:

- **All Plex users count.** A title only counts as unused when none of the Plex users of your server has watched it recently. That means you, your Home users and friends you have shared libraries with.
- **Its own sign-in.** The app has its own user accounts with a password and, if you want, two-factor protection. There are two roles: Administrator and Viewer.
- **Safe deletion.** Every title is checked once more right before it is deleted. If somebody has touched it in the meantime, it stays. To practise, there is the dry run (simulate only).
- **Protection for favourites.** The "Never delete" list, the Plex label `keep`, excluded libraries, watchlists and started titles protect media permanently.
- **Optional Discord reminder** in German or English.
- **German and English**, light and dark theme.

> [!NOTE]
> The app never deletes files on its own unless you switch that on. "Delete automatically after a scheduled scan" is off by default.

---

## 2. Installing on Unraid

You need a running Plex Media Server and Unraid with Docker enabled.

1. In Unraid, open the **Apps** tab (Community Applications) or the **Docker** tab.
2. Install the template **PlexAutoRemover**.
3. Check the container settings (see the table).
4. Click **Apply**. Unraid starts the container.
5. Open the web interface at `http://<UNRAID-IP>:5281`. Replace `<UNRAID-IP>` with the address of your Unraid server.

| Setting | Value | Meaning |
|---|---|---|
| Web UI Port | `5281` | The port you use to open the app in the browser. |
| AppData Config | `/mnt/cache/appdata/plex-auto-remover` | Holds the database, the settings and the keys. Use a cache or pool drive. |
| Media Share | `/mnt/user/media` | **Optional.** Only needed if the app should delete the files itself (see chapter 10). Mount it with write access (`rw`). |
| PUID / PGID | `99` / `100` | Unraid default. The app runs with these rights. Only digits are allowed, and not 0 (that would be root). Otherwise the container stops with a message. |
| Allowed hosts | empty | Only needed if you open the app under your own domain name (see chapter 11). |
| Trusted proxies | empty | Only needed behind a reverse proxy with HTTPS (see chapter 11). |

> [!WARNING]
> Include the **AppData Config** folder in your backup. It also contains the sub-folder `keys` with the keys that encrypt your stored Plex token. If this folder is missing after a restore, you have to enter the Plex token and the Discord webhook again (see chapter 12, code `secret_unreadable`).

### Plex setting for deleting

By default the app does not delete by itself but asks Plex to do it. Plex only does so when it is allowed.

1. Open the server settings of Plex.
2. Switch on **Allow media deletion** (German: *Löschen von Medien erlauben*).
3. Save the setting.

Later the connection test in the app shows whether the option is on (see the section "Plex server").

### Updating from an older version

If you update from a version that had no user accounts yet, the app adapts the database by itself at start. Afterwards:

- On the first visit you create the administrator, as described in chapter 3.
- The earlier candidates are kept as **skipped** with the reason "Aus der Version vor der Mehrbenutzer-Prüfung; bitte neu scannen." (from the version before the multi-user check; please scan again). They cannot be deleted.
- Deleting is possible only after a new scan. Before that the app refuses it with the code `scan_required`. Click **Scan now** first.

---

## 3. First start and setup {#einrichtung}

On the first start there is no user account yet. So that not everyone on your network can set up the app, it writes a **one-time setup code** to a file. Only someone with access to the server can read it.

### Getting the setup code

1. In Unraid, open the **Terminal** (icon at the top right).
2. Type this command and press Enter:

`cat /mnt/cache/appdata/plex-auto-remover/setup-code.txt`

3. Note the code. It looks like this: `XXXX-XXXX-XXXX`.

If you chose a different AppData path, use that path. The file is always called `setup-code.txt`. The container log names the location as well, but it never shows the code itself.

> [!TIP]
> Upper and lower case and the dashes do not matter. You can also type the code without dashes.

### Creating the administrator

1. Open `http://<UNRAID-IP>:5281` in your browser. The page **First-time setup** appears ("Step 1 of 2", see Figure 1).
2. Enter the setup code and click **Next**.

![Entering the setup code](bilder/setup-1.png)

3. Choose a user name (3 to 32 characters: letters from A to Z without accents, digits, dot, underscore, hyphen; "system" is reserved).
4. Choose a password (10 to 128 characters, at least one letter and one digit, not equal to the user name). Repeat it in the second field. The rules are ticked off while you type (see Figure 2).
5. Click **Create account**. **Back** takes you back to the code.

![Creating the administrator](bilder/setup-2.png)

The app signs you in at once. The file with the code is deleted, so the code is void.

Did the file get lost before you finished? Restart the container. The app then writes a new code.

### Connecting Plex

1. In the sidebar, click **App administration** and then the tab **Plex server**.
2. Enter the **Plex URL**, for example `http://<UNRAID-IP>:32400`.
3. Enter the **Plex token** (see the section "Plex server" for how to find it).
4. Click **Test connection**. The app shows the server name, the version and whether Plex allows deleting.
5. Click **Save**.
6. Open the tab **Plex users** and click **Reload from Plex**. Check whose viewing should count.

### First scan

1. Open the **Overview**.
2. Click **Scan now**.
3. Wait until the message "Scan finished: … items found" appears. If titles were found, the app switches to **Candidates** by itself.
4. Review the findings there (see chapter 6).

> [!TIP]
> Start with the **dry run**. It deletes nothing and only shows what would be deleted. You switch the dry run on in the tab **Deletion** of the app administration. It is off at first.

---

## 4. Signing in and two-factor protection {#anmeldung}

Without signing in, the app only shows the sign-in page. All data is visible only after you have signed in.

### Signing in

1. Open the app in your browser.
2. Enter your user name and password.
3. Click **Sign in** (see Figure 3).
4. If you have switched on two-factor protection, now enter the 6-digit code from your authenticator app and click **Confirm** (see Figure 4).

![The sign-in page](bilder/login.png)

![Entering the two-factor code](bilder/twofactor.png)

How long you stay signed in:

- If you are inactive for 14 days, the sign-in ends.
- After 30 days you have to sign in again in any case.
- **Sign out** in the sidebar ends the sign-in of this browser at once.

There is no self-registration. An administrator creates new users (section "Users").

### Two-factor protection

With two-factor protection the app asks for a code in addition to the password. The code comes from an **authenticator app** on your phone. These apps create a new 6-digit code every 30 seconds. Examples are Aegis, 2FAS or the apps from Google and Microsoft. Every code works only once.

You set it up under **My account** (see chapter 7).

### Recovery codes

When you set it up you receive **10 recovery codes**. They help if you lose your phone.

- Every code works only once.
- The app shows the codes only once. Save them straight away, for example in a password manager.
- The codes look like `XXXXX-XXXXX`. Upper and lower case and the hyphen do not matter.
- When signing in, click **Use a recovery code** and type one code (see Figure 5). **Use the code from the app** takes you back.
- You create new codes under **My account** with **Generate new recovery codes**. The old ones then become void.

![Entering a recovery code](bilder/recovery-login.png)

### Lock after failed attempts

After **5 wrong entries** in a row (password or two-factor code, also for a wrong current password or wrong code under **My account**: change password, disable two-factor, new recovery codes) the app locks sign-in for 15 minutes. The lock applies to this user name from the network the failed attempts came from (an IPv4 address or an IPv6 network of type /64). Somebody signing in from another network is not locked out. A failed attempt no longer counts when 15 minutes passed without another one. A successful sign-in resets the counter. A wrong user name is treated exactly like a wrong password. In the user table a locked account shows "Locked until …".

An administrator can lift the lock on all networks at once by resetting the password or by disabling the account and enabling it again. Restarting the container also lifts all locks, because they are only kept in memory. At start the log says: "Anmeldesperren: Mit diesem Start sind alle Sperren nach Fehlversuchen aufgehoben." (all lockouts lifted). The restart is the way out if you are the only administrator and locked yourself out.

In addition, the app limits attempts per minute: at most 10 per network address, at most 5 per user name and network, and at most 30 per user name over all networks together. If you try too often, wait about a minute (code `rate_limited`).

### Obligatory steps after signing in

If an administrator has set or reset your password, the app first shows the page **Choose a new password** (see Figure 6). Enter the password you were given, choose your own and repeat it. Then click **Change password**. If the installation requires two-factor for everyone and you do not have it yet, the page **Set up two-factor** follows. Nothing else is possible until you have done both. **Sign out** cancels.

![Choosing a new password](bilder/forced-password.png)

### Enforcing two-factor for everyone

An administrator can make two-factor protection mandatory for all users (section "Users", switch **Require two-factor for everyone**). Anyone who does not have it yet must set it up after the next sign-in. Nothing else is possible before that.

---

## 5. Roles: Administrator and Viewer

Every user has exactly one role. The rights of a role are fixed.

| Action | Administrator | Viewer |
|---|---|---|
| View Overview, Candidates, the Never-delete list and the Log | yes | yes |
| Put a title on "Never delete" | yes | yes |
| Remove the protection of a title | yes | no |
| Start a scan | yes | no |
| Delete titles | yes | no |
| App administration (settings, users, Plex users, activity log) | yes | no |
| Trigger the update check | yes | no |
| Own account (password, two-factor, language, theme) | yes | yes |
| Open the handbook | yes | yes |

The app checks the rights on the server for every request. A viewer cannot delete anything, not even with tricks in the browser. Figure 7 shows the candidate list of a viewer: there are no boxes for selecting and no button for deleting, only **Never delete**.

![Candidates as seen by a viewer](bilder/viewer-candidates.png)

> [!TIP]
> Give family members who only want to look along and protect their favourite films the role **Viewer**.

---

## 6. The pages of the app

On the left you see the **sidebar** (see Figure 8) with the pages **Overview**, **Candidates**, **Never delete**, **Log** and, for administrators, **App administration**. Under **Candidates** the libraries unfold. At the very bottom you see your name with your role. A click on it opens the user menu, the button next to it signs you out. Below are the switches for theme and language and the buttons for the manual and About. The arrow at the top collapses the sidebar. On small screens you open it with the menu icon.

![The sidebar](bilder/sidebar.png)

### Overview {#uebersicht}

The overview shows at a glance:

- **Potential savings:** The disk space that would be freed if you delete all flagged titles.
- **Freed so far:** The space the app has really freed already. Simulations do not count.
- **Protected (whitelist):** The number of titles on the "Never delete" list.
- **Next scheduled scan**, with the **Last scan** below it.
- Whether the **dry run** or **live mode** is active and which **deletion method** applies.

![The overview](bilder/dashboard.png)

The first three tiles lead to **Candidates**, **Log** and **Never delete**. For administrators the fourth opens the scan rules (Figure 9).

As an administrator you start a check here with **Scan now**. A scan takes a few seconds to a few minutes, depending on your libraries. Only one scan or deletion runs at a time. While one runs, the buttons are grey.

At the end a message tells you how many titles were found and how many Plex users were considered. If titles were found, the app jumps from the overview to **Candidates**. **Scan warnings** are not errors. They tell you, for example, that a user's watchlist is private or that plex.tv did not answer. The scan is still valid.

If the app cannot read the playback history of your server, the scan stops. Without the history no list would be safe.

### Candidates {#kandidaten}

The page is called "Deletion candidates". It lists all titles that the rules consider unused. A show is one entry, its size is the sum of all episodes (see Figure 10).

![The candidate list](bilder/candidates.png)

How to work with the list:

1. In the sidebar, under **Candidates**, filter by **library**, for example only *Movies*. The number behind it is the number of titles in that library.
2. Sort by **Size**, **Name** or **Days untouched**.
3. Switch between **List** and **Grid** with posters.
4. Tick the titles that may go. **Select all** ticks all visible titles. At the top you see how many titles are selected and how much space this frees (Figure 11).
5. Click **Delete selected** (administrators only).
6. Read the confirmation dialog (Figure 12) and click **Delete permanently**. In dry-run mode the button is called **Run dry-run**.

![Selecting titles](bilder/candidates-selected.png)

![Confirming the deletion (here in dry-run mode)](bilder/delete-dialog.png)

Under each title you see who watched it: for every counting Plex user the date of the last play, "started" or "never watched". The addition "from their own Plex state" means the information comes from the user's own watch state and not from the server history. A warning appears on a title when data of a user could not be read.

With **Never delete** you protect a title permanently. Viewers may do this as well.

After deleting, the app shows a result: how many titles were done, skipped or failed. **Skipped** means the title no longer met the rules, for example because somebody has watched it in the meantime. It is not deleted and disappears from the candidate list. More about errors in chapter 12.

### Never delete {#nie-loeschen}

This list holds all titles you have protected permanently. Scans skip them (see Figure 13). With **Remove protection** you put a title back into the check (administrators only).

![The "Never delete" list](bilder/whitelist.png)

Plex labels protect as well: titles that carry the label `keep` or `no-delete` in Plex are never suggested either.

### Deletion log {#loeschprotokoll}

The page is called "Deletion log", in the sidebar it says "Log". It lists every action of the app, newest first (at most 500 entries, see Figure 14):

![The deletion log](bilder/logs.png)


| Result | Meaning |
|---|---|
| **Deleted** | The title was really deleted. |
| **Dry-run** | Simulated only. Nothing was deleted. |
| **Error** | Deleting failed. The reason is shown. |
| **Skipped** | The title no longer met the rules. The reason is shown. |

For every entry you see the size, the time, the deletion method ("via Plex" or "files by the app") and who triggered the deletion. The automatic schedule appears as "System".

---

## 7. My account {#konto}

Open **My account** from your user menu: click your name at the bottom of the sidebar (see Figure 15). The entries of the menu jump straight to the matching tab. Here you manage only your own account. The page has three tabs.

![The user menu](bilder/user-menu.png)

### Password

1. Select the tab **Password**.
2. Enter your current password.
3. Enter the new password twice. The rules are shown right at the field.
4. Click **Change password**.

![Changing the password](bilder/account-password.png)

Your browser stays signed in. All other devices are signed out.

### Two-factor

1. Select the tab **Two-factor**.
2. Click **Start setup**.
3. Open your authenticator app and scan the **QR code**. You can also type the key below it by hand.
4. Enter the 6-digit code from the app and click **Activate two-factor** (Figure 17).
5. Save the **recovery codes** (Figure 18). You can copy them with **Copy codes** or save them with **Download**. They are only shown now.
6. Click **I have saved the codes**.

![Setting up two-factor](bilder/account-2fa-setup.png)

![Saving the recovery codes](bilder/account-recovery.png)

Afterwards the tab says "Active" and how many recovery codes are left. **Generate new recovery codes** gives you new codes. You need your password for that. **Disable two-factor** switches the protection off. You need your password and a current code for that. All other devices are signed out in the process. This is not possible while an administrator requires two-factor for everyone.

### Appearance

Here you choose the **language** (German or English) and the **theme** (light or dark). The choice applies to your account on every device and is saved at once. The switches in the sidebar change the same setting quickly.

![Language and theme](bilder/account-look.png)

You can also start the live helper again here with **Restart introduction and hints** (see chapter 8).

---

## 8. App administration

The **App administration** is visible to administrators only. It has tabs. The address remembers which tab is open: when you reload the page (F5) you stay in the same tab. Changes to settings only take effect with **Save**. The page shows "Unsaved changes" as long as something is still open. Fields marked in red must be corrected first. The tabs **Users**, **Plex users** and **Activity log** have no Save button: every action there takes effect at once. The tabs are in this order: Users, Plex users, Plex server, Scan rules, Deletion, Path mapping, Discord, Updates, Activity log.

### Users {#admin-benutzer}

Here you manage the accounts of the app. These are not the Plex users. Figure 20 shows the tab with the switch for the two-factor obligation and the user table.

![The tab "Users"](bilder/admin-users.png)

**Creating a user**

1. Click **Create user** (Figure 21).
2. Enter the user name. The same rules apply as for the first-time setup. Upper and lower case do not matter when names are compared: "Anna" and "anna" are the same name.
3. Set an **initial password**, repeat it and pass it on to the user.
4. Choose the role **Viewer** or **Admin**.
5. Click **Create user**.

![Creating a user](bilder/admin-user-create.png)

The new user has to change the password at the first sign-in. If two-factor is required for everyone, they set that up too.

**What you can do with a user**

| Action | Effect |
|---|---|
| Change role | Click in the table in the column **Admin** or **Viewer**. Takes effect at once. The user's sessions end. |
| Disable | The user can no longer sign in. Their sessions end at once. Enabling also lifts a lock. |
| Reset password | You set a new initial password. The user has to change it. Their sessions end, a lock is lifted. |
| Reset 2FA | Removes two-factor protection and voids the recovery codes. Useful if somebody lost their phone. |
| Delete | Removes the account. The name stays in the logs. |

There is always at least one active administrator. You cannot disable or delete yourself, or make yourself a viewer. Such fields are locked, and a note gives the reason. **Reset password** and **Reset 2FA** are also locked for your own account: you change your own password and two-factor protection under **My account**. Next to your own name you see "You". The table also shows whether an account is disabled or locked or still has an open obligation ("Must change password", "Must set up two-factor").

**Require two-factor for everyone.** The switch in this tab makes the protection mandatory for all. This is possible only once you have set up two-factor yourself. Anyone who does not have it yet has to set it up at once, even in a running session. If you switch it off again, the obligation ends.

### Plex users {#admin-plex-benutzer}

Here you decide whose viewing counts. More in chapter 9. The switches take effect at once (Figure 22).

![The tab "Plex users"](bilder/admin-plex-users.png)

- The table shows every account Plex knows: name, **kind**, last activity, number of plays, the switch **Counts** and the **status** of the query.
- **Kind:** *Owner* (you), *Home* (users of your Plex household), *Shared* (friends with a share) or *Unknown*.
- **Reload from Plex** reads the list again, for example after new shares.
- Accounts without a name and without activity are usually system accounts. The table hides them. **Show N hidden accounts** brings them back.

Status of the query:

| Status | Meaning |
|---|---|
| Query ok | The user's own watch state was read. |
| Error | The query failed. The reason is shown in the row. |
| Not checked | There has been no query yet. |
| PIN needed | The Home user is protected by a PIN. Enter the 4-digit PIN and click **Save PIN**. |
| Off | The query per user is switched off in the tab "Scan rules". |

The row with "PIN needed" unfolds a field. The PIN is stored encrypted and never shown again. **Remove PIN** deletes it. The owner and shared users have no PIN.

### Plex server {#admin-plex-server}

Here you connect the app to your Plex Media Server.

1. Enter the **Plex URL**, for example `http://<UNRAID-IP>:32400`. `http://` and `https://` are allowed, without a user name and password in the address.
2. Enter the **Plex token**. This is how you find it:
   Open Plex Web, choose a movie, open the menu `⋯`, then **Get Info** and **View XML**. At the end of the address you see `?X-Plex-Token=` followed by the token.
3. Click **Test connection**. The test uses the entries on the page, even unsaved ones.
4. Click **Save**.

![The tab "Plex server" with the connection test](bilder/admin-plex-server.png)

The app never shows the stored token again. If you leave the field empty, the stored token is kept. If you change the protocol (`http` or `https`), the host name or the port of the URL, you must enter the token again, also for the connection test. The app never sends the stored token to a new address.

After the test you see server name, version, platform and **Allow media deletion: on** or **off**. If it says "off" while the deletion method "Plex deletes the media" applies, the app shows a warning. Then switch the option on in Plex or change the deletion method.

### Scan rules {#admin-pruefregeln}

Here you decide when a title becomes a candidate (Figure 24).

![The tab "Scan rules"](bilder/admin-rules.png)

| Setting | Meaning |
|---|---|
| **Untouched for (days)** | For this long nobody may have watched the title. Default: 90. Allowed: 1 to 3650. |
| **Scan interval (days)** | How often the app scans automatically. Default: 90. Allowed: 1 to 365. |
| **Protection rule** | *One user is enough* (default) or *Everyone must have seen it*. See chapter 9. |
| **Protect titles in progress** | Partly watched titles never become candidates. On by default. |
| **Read each user's own watch state (plex.tv)** | Also detects plays that are not in the server history. Off by default. |
| **Protect watchlists** | Titles on the watchlist of a counting user never become candidates. Off by default. |
| **Excluded Plex libraries** | Ticked libraries are not checked. The list appears once the Plex connection is saved. |

A newly added title also counts as "touched". It only becomes a candidate once it has been on the server for the set period and nobody has watched it.

### Deletion {#admin-loeschen}

Here you decide how titles are deleted (Figure 25).

![The tab "Deletion"](bilder/admin-deletion.png)

| Setting | Meaning |
|---|---|
| **Deletion method** | *Plex deletes the media* (recommended) or *The app deletes the files*. See chapter 10. |
| **Dry-run mode** | Only simulate and log. Nothing is deleted. Off by default. |
| **Delete automatically after a scheduled scan** | Findings are deleted after every scheduled scan without asking (only simulated in dry run). Every title is checked once more first. |
| **Remove empty folders after deleting** | Applies only to the method "The app deletes the files". On by default. |

### Path mapping {#admin-pfad-mapping}

Only needed for the deletion method "The app deletes the files". Plex and the app see the same files under different paths. The path mapping translates between the two.

Example: Plex reports `/movies/Film (2001)/Film.mkv`. In the app the same file lies at `/media/movies/Film (2001)/Film.mkv`. Then you enter:

- **Plex path prefix:** `/movies`
- **Container path prefix:** `/media/movies`

With **Add mapping** you add more, at most 50. The root directory `/` is not allowed as a local path (Figure 26).

![The tab "Path mapping"](bilder/admin-paths.png)

### Discord {#admin-discord}

Optionally the app sends a short message to a Discord channel when a scheduled scan has found something.

1. In Discord, create a **webhook** for your channel (channel settings, integrations).
2. Enter the webhook URL. It must start with `https://discord.com/api/webhooks/`.
3. Choose the **language of the notification** (German or English).
4. Optionally enter the **web UI URL**, for example `http://<UNRAID-IP>:5281`. It is put into the message as a link.
5. Click **Send test message** and then **Save**.

![The tab "Discord"](bilder/admin-discord.png)

The language of the notification is German at first. The webhook address never appears in the app's log, only the HTTP status. The stored webhook URL is never shown. **Remove webhook** deletes it with the next save.

### Updates {#admin-updates}

Here you choose the **update channel** and see the installed version.

| Channel | Content |
|---|---|
| **Release** | Finished full versions only. Recommended. |
| **Beta** | Pre-release versions and full versions. |
| **Nightly** | Newest developer builds and full versions. |

**Check for updates** asks whether a newer version is available. You do the update itself in Unraid: **Docker** tab, **Check for Updates**, then **Update**.

![The tab "Updates"](bilder/admin-updates.png)

### Activity log {#admin-aktivitaet}

The activity log records what happens in the app: sign-ins and failed sign-ins, locks, password and two-factor changes, created and deleted users, changed settings (only the names of the settings, never secrets), scans, deletions and protected titles.

The table shows **When**, **Who**, **Area** and **What**. The arrow in a row opens its details, for example the IP address (Figure 29). You can filter by period (24 hours, 7 days, 30 days or All), user and action and page through the entries (newest first). The log cannot be changed or deleted, not even by administrators. Actions of the schedule appear as "System". The filter **User** has the entry **System** for them: it shows only the automatic entries. That is why the name "system" is reserved for app users.

![The activity log](bilder/admin-activity.png)

> [!NOTE]
> The activity log is something different from the **deletion log**. The deletion log only describes deletions and is visible to all users.

### Live helper

The live helper explains the app on the spot. The first time it guides you through the app in six steps. **Skip** or the Esc key ends it at any time. On every page, the **question mark** at the top right shows small hints for the most important controls. The **book icon** next to it opens this handbook at the matching place. You restart the introduction under **My account** with **Restart introduction and hints**.

![The introduction of the live helper](bilder/helper-intro.png)

---

## 9. Plex users and rules explained

### Whose viewing counts

The app reads two sources:

1. **The playback history of your Plex server.** It contains all accounts. The app reads it page by page. If that fails, the scan stops.
2. **Optionally each user's own state at plex.tv.** It also captures titles that someone marked as watched by hand or has started. You switch it on under Scan rules with "Read each user's own watch state". For PIN-protected Home users the app needs their PIN.

With the switch **Counts** you decide per Plex user whether their viewing protects titles. A user who does not count does not prevent deletion.

### The rules at a glance

A title only becomes a candidate if **none** of these protections applies:

1. It has the label `keep` or `no-delete` in Plex.
2. It is on the "Never delete" list.
3. It is on the watchlist of a counting user (if "Protect watchlists" is on).
4. A counting user has started it but not finished it (if "Protect titles in progress" is on).
5. Any counting user has watched it within the set period, or it was only added within that period.
6. Only with the rule "Everyone must have seen it": at least one counting user has never watched it.

For shows, a newly added episode counts for the whole show.

### Example with two family members

Anna and Ben use your Plex server. The period is 90 days. Both count. All movies have been in the library for more than 90 days.

| Title | Anna | Ben | Rule "One user is enough" | Rule "Everyone must have seen it" |
|---|---|---|---|---|
| Movie A | watched 20 days ago | never | protected | protected |
| Movie B | watched 200 days ago | never | **candidate** | protected (Ben never watched it) |
| Movie C | watched 200 days ago | watched 150 days ago | **candidate** | **candidate** |
| Movie D | never | started 10 days ago | protected (started) | protected |
| Movie E | never | never | **candidate** | protected (nobody has watched it) |

More cases:

- If Movie B is on Anna's watchlist and "Protect watchlists" is on, it stays protected.
- If you switch **Counts** off for Ben, his viewing no longer prevents anything. Movie A stays protected by Anna. Movie D becomes a candidate because only Ben started it.
- With "Everyone must have seen it", only users who count and are not hidden are taken into account. If there is no such user, the app protects everything.

> [!TIP]
> "One user is enough" is the default and a good start. "Everyone must have seen it" is more cautious. It keeps titles that somebody in the family still wants to watch.

---

## 10. How deletion works

### Method 1: Plex deletes the media (default)

The app asks Plex to delete the title together with its files. You need no media mount and no path mapping for this. Plex must have **Allow media deletion** switched on (see chapter 2). If it is off, the app refuses to delete with the code `plex_media_deletion_disabled`.

### Method 2: The app deletes the files

The app deletes the files itself. For this you need:

- the **Media Share** in the container with write access (`/media`),
- at least one **path mapping**,
- matching rights for PUID and PGID.

This is how the app proceeds:

- It deletes exactly the files Plex reports for the title, and same-named side files (for example subtitles, `.nfo` and thumbnails).
- It never deletes a whole folder with its content.
- It never deletes outside the paths of the path mapping.
- It removes empty folders only if the option "Remove empty folders after deleting" is on (default: on). The root folder of the mapping and the library folders of Plex always stay.

### Check right before deleting

Time can pass between the scan and the deletion. That is why the app checks **every title once more immediately before deleting** against the current Plex data. If somebody has watched it, started it or put it on a watchlist in the meantime, it is **skipped**. It then appears in the log with the reason. The same applies to the automatic deletion after a scheduled scan.

The app also does not delete a title when:

- the Plex item behind the Plex number is no longer the same one (other GUID, other type or other title). This appears as an **error** with the code `plex_item_changed`. Scan again.
- its library has been excluded from the check in the meantime. It is **skipped** (reason `library_excluded`).
- the own watch state of a user cannot be read while "Protect titles in progress" and "Read each user's own watch state" are on. This appears as an **error** with the code `user_state_unavailable`. Try again later.
- somebody put it on "Never delete" during the deletion (a viewer can do that too).

A started deletion runs to its end on the server even if you close the browser. Only stopping the container halts it, and only between two titles. The result of every title is saved in the log at once.

If the app cannot read the playback history, it deletes nothing.

> [!WARNING]
> Deleted media cannot be restored. The app does not move anything to a recycle bin. Always test new settings in the dry run first.

---

## 11. Security, backup and privacy

### What the app protects

- Sign-in for every page and every action. The server checks the rights.
- Passwords are stored only as a hash, that is, in a way that cannot be turned back into the password.
- Plex token, Discord webhook, PINs and two-factor keys are stored encrypted in the database.
- Posters are delivered through the app. The Plex token never reaches the browser.
- Sign-in attempts are limited. After 5 failed attempts sign-in for that user name is locked for 15 minutes from the network the attempts came from.

### Backup

Back up the whole AppData folder, on Unraid for example `/mnt/cache/appdata/plex-auto-remover`. It contains:

- the database with settings, users and logs,
- the sub-folder `keys` with the keys for the encrypted values.

Without the folder `keys`, Plex token, webhook, PINs and two-factor keys can no longer be decrypted. You then have to enter token and webhook again, and users with two-factor need a reset by an administrator.

### Access under your own name or via HTTPS

In the browser the app accepts IP addresses, `localhost`, single-word names (for example `tower`) and names that end in `.local`, `.lan`, `.home.arpa` or `.internal`. If you open the app under another name, for example `plex-cleanup.example.com`, enter it in **Allowed hosts** (`ALLOWED_HOSTS`). Separate several names with commas. `*.example.com` is allowed. Otherwise the error `host_not_allowed` appears.

If the app runs behind a reverse proxy that provides HTTPS, enter its address in **Trusted proxies** (`TRUSTED_PROXIES`), for example `172.17.0.1` or `10.0.0.0/8`. The app then marks its sign-in cookies as secure and recognises the real address of users. Without a reverse proxy, leave the field empty.

> [!WARNING]
> If the app runs behind a reverse proxy and `TRUSTED_PROXIES` is empty, the app sees all visitors under the address of the proxy and counts them as one single network. An attacker could then lock out all users of the proxy with failed attempts. Direct access from the home network stays free. So enter the address of the proxy.

### Privacy: what is stored where

All data stays on your server in the AppData folder. The app sends nothing to third parties, except to these targets that you set up yourself or that belong to the function:

| Target | When | What |
|---|---|---|
| Your Plex server | always | Queries for libraries and history, delete commands |
| plex.tv | only if "Read each user's own watch state" or "Protect watchlists" is on | User list, watch state, watchlists |
| Discord | only if you enter a webhook | Short notification about findings |
| GitHub | during the update check | Query for the published versions |

What is stored:

- App users: name, role, password hash, two-factor key (encrypted), time of the last sign-in, language and theme choice.
- Plex users: name, kind, last activity and optionally the PIN (encrypted).
- Candidates, the protection list and the deletion log.
- Activity log with time, user, action and network address.
- Sign-in sessions (only as a hash).

There is no telemetry and no advertising.

---

## 12. Troubleshooting

When an error occurs, the app shows a message box with **Code**, **Message**, where applicable **Error ID** and **Details**. The **Copy** button takes the whole text, for example for a bug report on GitHub. The following tables explain the most common codes.

### Connection and Plex

| Code | Meaning | What you can do |
|---|---|---|
| `plex_not_configured` | No Plex URL or token is stored yet. | Enter both in the tab Plex server. |
| `plex_unreachable` | The Plex server does not answer. | Check that Plex is running and the URL is right (address and port 32400). Check that the app can reach the server. |
| `plex_unauthorized` | Plex rejects the token. | Get a new token and enter it. |
| `plex_token_required` | You changed the protocol, host name or port of the URL but gave no token. | Enter the token again. |
| `plex_history_unavailable` | The playback history cannot be read. Scan and deletion stop. | Check the Plex connection and try again. |
| `plex_accounts_unavailable` | The account list of Plex cannot be read. | Check the Plex connection. |
| `plex_media_deletion_disabled` | Plex does not allow deleting. | Switch on "Allow media deletion" in Plex or choose the method "The app deletes the files". |
| `secret_unreadable` | The stored token or webhook cannot be decrypted because the folder `keys` is missing or was changed. | Enter token or webhook again. In future back up the folder `keys` as well. |
| `discord_webhook_missing`, `discord_webhook_failed` | No webhook is entered, or Discord rejects the message. | Check the webhook URL and test again. |

### Scan and deletion

| Code | Meaning | What you can do |
|---|---|---|
| `scan_running`, `deletion_running` | A scan, a deletion or a refresh of the Plex users is already running. | Wait until it has finished. |
| `no_selection` | No title is selected. | Tick at least one title. |
| `too_many_items` | More than 1000 titles at once. | Delete in smaller batches. |
| `path_mapping_missing` | The method "The app deletes the files" needs a path mapping. | Create one or switch to the method "Plex". |
| `path_not_mapped` | No mapping matches the Plex path. | Check the path mapping. |
| `path_outside_mapping` | The path lies outside the mapped folders. The app refuses to delete. | Check the path mapping. |
| `file_not_found` | The file was not found. | Check that the media share is mounted and the mapping is right. |
| `folder_unreadable` | The app may not read a folder (rights or an input/output error). Nothing was deleted. | Check PUID/PGID and the folder rights. |
| `file_delete_failed` | The file could not be deleted. | Check the write rights (PUID/PGID) and whether the file is in use. |
| `plex_delete_failed` | Plex refused to delete. | Read the message of the entry and check the Plex settings. |
| `scan_required` | The Plex user accounts are not known yet, for example right after an update. | Click **Scan now** first. |
| `plex_item_changed` | The Plex item behind the candidate is no longer the same one. Nothing was deleted. | Scan again. |
| `user_state_unavailable` | The watch state of a user cannot be read and "Protect titles in progress" is on. Nothing was deleted. | Check the Plex users and try again later. |
| `no_media_files` | Plex reports no files for the title. | Refresh the library in Plex. |

Titles that no longer meet the rules are **skipped** with one of these reasons: `gone` (no longer present), `keep_label`, `whitelisted`, `library_excluded`, `watchlist`, `watchlist_unavailable`, `in_progress`, `recently_watched`, `not_seen_by_all`, `no_users`. This is not an error, it is intended. The message on the entry names the reason in German.

### Notices about scans, Plex users, Discord and updates

These messages are not errors in the strict sense. The app shows them in your language. The code helps when you look for help.

| Code | Meaning | What you can do |
|---|---|---|
| `plex_tv_unreachable`, `plex_tv_timeout`, `plex_tv_unauthorized`, `plex_tv_http_error`, `plex_tv_bad_response`, `plex_tv_empty_response`, `plex_tv_no_switch_token`, `plex_tv_invalid_machine_id` | plex.tv does not answer, rejects the sign-in or returns something unusable. The scan stays valid, but information from plex.tv is missing. | Check the internet connection of the app and the Plex token. Try again later. |
| `plex_owner_unresolved`, `plex_tv_users_unavailable` | The owner account or the user list does not come from plex.tv. Account 1 counts as owner, the kind of the accounts (Home, Shared) stays unknown. | As above. Then click **Reload from Plex** in the tab Plex users. |
| `users_history_only`, `users_history_only_enable_setting` | For some users only finished plays from the history are known. The app does not see their started titles. | Switch on **Read each user's own watch state (plex.tv)** under Scan rules. |
| `user_state_unreadable` with a cause: `plex_user_no_tv_account`, `plex_user_no_share_token`, `plex_shares_unreadable`, `server_id_missing`, `stored_pin_unreadable`, `home_pin_required`, `home_pin_rejected`, `home_pin_demanded`, `home_no_server_access` | The own watch state of a Plex user cannot be read. The app uses only the history for them. The cause is shown in their row in the tab Plex users. | For the PIN codes, enter or check the PIN. Otherwise check in Plex whether the share still exists and reload the list. |
| `watchlist_private`, `watchlist_no_plex_account`, `watchlist_unreadable`, `plex_tv_watchlist_error` | The watchlist of a user is private, cannot be matched or cannot be read. If it cannot be read, all entries stay protected. | Ask the user to share the watchlist, or switch **Protect watchlists** off. |
| `labels_unreadable` | The labels of some entries could not be read. These entries were left out to be safe. | Check the Plex connection and scan again. |
| `files_not_mapped`, `no_plex_guid` | Warnings on a candidate: files without a matching path mapping (deleting through the file system would be refused) or a title without a Plex GUID (the watchlist protection cannot recognise it). | Add the path mapping. The second case can only be fixed in Plex (reload newer metadata). |
| `discord_webhook_invalid`, `discord_http_error`, `discord_timeout`, `discord_unreachable` | The Discord message did not arrive (cause of the code `discord_webhook_failed`). | Check the webhook URL and the internet connection. |
| `update_github_http_error`, `update_github_timeout`, `update_github_bad_response`, `update_github_unreachable` | The update check at GitHub is not possible right now. | Try again later. |

### Sign-in and account

| Code | Meaning | What you can do |
|---|---|---|
| `invalid_credentials` | User name or password is wrong. The app deliberately does not say which. | Try again. |
| `invalid_two_factor_code` | The two-factor code is wrong or was already used. | Wait for the next code and check the clock of your phone. |
| `invalid_recovery_code` | The recovery code is wrong or already used. | Try another one. |
| `two_factor_session_expired` | More than 5 minutes have passed since you entered the password. | Sign in again. |
| `account_locked` | Sign-in for this user name is locked from your network for 15 minutes after 5 failed attempts. | Wait, sign in from another network, or ask an administrator to reset your password. If you are the only administrator, restart the container: this lifts all locks. |
| `account_disabled` | The account is disabled. | Ask an administrator. |
| `invalid_setup_code` | The setup code is wrong. | Read the file `setup-code.txt` again. |
| `setup_already_done` | The first-time setup is already complete. | Sign in with your account. |
| `not_authenticated` | Your session has expired. | Sign in again. |
| `forbidden` | Your role does not allow this action. | Ask an administrator. |
| `password_change_required`, `two_factor_setup_required` | You must first change your password or set up two-factor. | Do that, then everything else works. |
| `password_too_short`, `password_too_long`, `password_needs_letter`, `password_needs_digit`, `password_equals_user_name`, `password_unchanged`, `invalid_current_password` | The password does not meet the rules, or the current password is wrong. | Follow the rules from chapter 3. |
| `user_name_taken`, `invalid_user_name`, `user_name_reserved` | The user name is taken, invalid or reserved ("system"). | Choose another one. |
| `last_admin`, `cannot_demote_self`, `cannot_disable_self`, `cannot_delete_self` | The action would lock you out or remove the last administrator. | First make another user an administrator. |
| `two_factor_enforced` | Two-factor is mandatory for everyone, you cannot switch it off. | Ask an administrator to lift the requirement. |
| `two_factor_required_for_enforce` | You can only require it once you have two-factor yourself. | Set it up for yourself first. |

### General errors

| Code | Meaning | What you can do |
|---|---|---|
| `host_not_allowed` | You open the app under a name that is not allowed. | Open it by IP address or enter the name in **Allowed hosts**. |
| `rate_limited` | Too many requests in a short time. | Wait about a minute. |
| `csrf_header_missing`, `invalid_request`, `unsupported_media_type`, `request_too_large` | The request was malformed. This only happens when a program other than the web interface accesses the app. | Use the web interface. |
| `invalid_plex_url`, `invalid_plex_token`, `invalid_discord_webhook`, `invalid_public_url`, `invalid_path_mapping`, `invalid_excluded_libraries`, `invalid_inactivity_days`, `invalid_scan_interval`, `invalid_deletion_method`, `invalid_protection_rule`, `invalid_notification_language`, `invalid_pin`, `invalid_role`, `invalid_language`, `invalid_theme` | A value is invalid. The app checks the fields while you type, so you rarely see this. | Correct the field. The message gives the reason. |
| `not_found`, `candidate_not_found`, `user_not_found`, `plex_user_not_found`, `whitelist_entry_not_found`, `thumb_not_available` | The entry no longer exists, or Plex returned no preview image. | Reload the page. |
| `two_factor_already_enabled`, `two_factor_not_enabled`, `two_factor_setup_missing` | The two-factor state does not fit the action, or the setup was not started. | Start the setup again under **My account**. |
| `pin_not_applicable` | A PIN exists only for Plex Home users. | Leave the field empty. |
| `refresh_superseded`, `reason_too_long` | The session was just renewed in another tab, or a reason is longer than 200 characters. | Try again. |
| `session_refresh_failed` | Your session could not be renewed in the background because the network dropped or the server did not answer for a moment (too many requests or a server error). You stay signed in and your input is kept; only the action itself did not go through. | Wait a moment and repeat the action. If that does not help, check that the container is running (see the tip below). |
| `internal_error` | An unexpected error in the app. The **Error ID** is also in the container log. | Copy the message and report the error. |
| `manual_not_found` | The handbook is missing in this installation. | Install the current version. |

> [!TIP]
> If the page says "Backend not reachable", the container is not running or does not answer. In Unraid, check in the **Docker** tab that it has started and look at its log.

---

## 13. Glossary

| Term | Explanation |
|---|---|
| Administrator | App user with all rights. |
| Viewer | App user who may look and protect titles, but not delete or change settings. |
| Authenticator app | Phone app that creates a 6-digit code every 30 seconds. |
| Dry run | Trial run: the app only shows what it would delete. |
| Setup code | One-time code in the file `setup-code.txt` used to create the first administrator. |
| Home user | Member of your Plex household. Can be protected by a PIN. |
| Candidate | A title the rules consider unused. |
| Path mapping | Translation between the paths Plex reports and the paths inside the app's container. |
| Plex user | Account at Plex that uses your server (owner, Home or shared). Not the same as an app user. |
| Plex token | Secret key that lets the app query your Plex server. |
| Reverse proxy | An upstream server that provides HTTPS, for example. |
| Recovery code | Single-use replacement for the two-factor code. |
| Whitelist | The "Never delete" list. |
| Two-factor protection (2FA) | An additional code for signing in besides the password. |
