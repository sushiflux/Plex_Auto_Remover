# Plex Auto Remover

**[English](#english) · [Deutsch](#deutsch)**

---

## English

**Plex Auto Remover** is an Unraid Docker application with a modern Web UI. It scans your Plex Media Server on a schedule (e.g. every 90 days) for movies and TV shows that nobody has watched for a configurable number of days. You review every candidate in the browser, protect favorites permanently, and delete only what you confirm.

### Features
- **All Plex users count:** The playback history of the whole server (all accounts, read page by page) decides what is unused. A title is only suggested when no included user has watched it within the period. If the history cannot be read, the scan stops instead of guessing.
- **Optional per-user state via plex.tv:** Also catches titles that other users started or marked as watched by hand (PIN-protected Home users need their PIN), plus optional protection for titles on a user's watchlist.
- **Rules you can explain:** Choose per Plex user whether their viewing counts. Rule *One user is enough* (default) protects a title as soon as one included user watched it recently; rule *Everyone must have seen it* additionally keeps it until every included user has seen it. Started titles are protected. Each candidate shows who watched it and when.
- **Safe review workflow:** Browse candidates as a list or poster grid, filter by Plex library, sort by size, name, or days untouched, and see the freed disk space for your selection.
- **Safe deletion:** By default Plex deletes the media. Optionally the app deletes exactly the known files plus same-name side files itself, never whole folders and never library roots. Every item is re-checked right before deletion and skipped if somebody touched it meanwhile. Optional dry-run mode and optional automatic deletion after scheduled scans.
- **Protection:** Exclude libraries, tag items with `keep` or `no-delete` in Plex, or use the built-in *Never delete* list.
- **User management:** Sign-in with its own accounts, roles *Admin* and *Viewer* (viewers can look and protect titles, but not scan, delete or change settings), optional two-factor sign-in (TOTP with recovery codes) that admins can require for everyone, lockout after repeated failed logins, and an activity log that cannot be edited.
- **Secure by design:** Secrets are stored encrypted, poster images never expose the Plex token, requests to the app are limited to allowed host names, and sign-in cookies are protected.
- **Built-in help:** A live helper (introduction and page hints) and the PDF handbook in German and English, opened at the matching place.
- **Optional Discord reminder** (German or English) and a bilingual, themeable UI (light and dark).

### Screenshots

![Overview with potential savings, protected titles and the next scan](docs/screenshots/dashboard.png)
![Candidates with poster, size and who watched each title](docs/screenshots/candidates.png)

### Installation on Unraid

1. **Via Community Applications (or XML template):**
   - Download or reference the template [`templates/plex-auto-remover.xml`](templates/plex-auto-remover.xml).
   - **Web UI Port:** `5281` (mapped to container port `8080`).
   - **AppData Config (`/config`):** Point to a cache or pool drive such as `/mnt/cache/appdata/plex-auto-remover`. It holds the SQLite database, the settings and the `keys` folder.
   - **Media Share (`/media`):** *Optional.* Only needed for the optional filesystem deletion method (Read/Write access, e.g. `/mnt/user/media`). The default deletion goes through Plex and needs no mount.
   - **PUID / PGID:** Default `99` / `100` (standard Unraid nobody/users). Digits only and not `0`, otherwise the container stops with a message.
2. **In Plex:** Switch on **Allow media deletion** in the Plex server settings. The default deletion method needs it.
3. **First start and setup code:**
   - On the first start the app writes a one-time setup code to `setup-code.txt` in the appdata folder, e.g. `/mnt/cache/appdata/plex-auto-remover/setup-code.txt`. Read it in the Unraid terminal with `cat`.
   - Open `http://<UNRAID-IP>:5281`, enter the code and create the first user, who becomes the administrator. The file is deleted afterwards. If you lose it before finishing, restart the container for a new code.
4. **Connect Plex:** Open **App administration → Plex server**, enter your **Plex URL** (e.g. `http://<UNRAID-IP>:32400`) and your **Plex token** (*Plex Web → any movie → `⋯` → Get Info → View XML → `?X-Plex-Token=...`*), click **Test connection**, then **Save**. Check **Plex users**, then run your first scan from **Overview**.
5. **Optional, filesystem deletion only:** Add path mappings (e.g. `/movies` → `/media/movies`) under **App administration → Path mapping**.

### Reverse proxy, host names and backups
- **`ALLOWED_HOSTS`:** The app answers only to IP addresses, `localhost`, single-label names and names ending in `.local`, `.lan`, `.home.arpa` or `.internal`. If you open it under another name, add that name (comma-separated, `*.example.com` allowed).
- **`TRUSTED_PROXIES`:** Only when the app runs behind a reverse proxy that terminates HTTPS: the proxy's IP addresses or networks (e.g. `172.17.0.1` or `10.0.0.0/8`). Then the sign-in cookies are marked `Secure` and the real client address is used for rate limits. Leave empty otherwise.
- **Backups:** Back up the whole appdata folder, **including the `keys` sub-folder**. The stored Plex token and Discord webhook are encrypted with those keys. Without them you have to enter both again (error code `secret_unreadable`).

### Updates on Unraid
Open the **Docker** tab in Unraid, click **Check for Updates**, and then **Update** next to `PlexAutoRemover`. Coming from a version without user accounts? Create the administrator with the setup code on the first visit, then click **Scan now** before you delete anything: earlier candidates are marked as skipped and cannot be deleted before a new scan.

### Handbook
The handbook is built into the app (book icon) and available as PDF: [English](docs/handbuch/Plex-Auto-Remover-Handbook.pdf) · [Deutsch](docs/handbuch/Plex-Auto-Remover-Handbuch.pdf).

---

## Deutsch

**Plex Auto Remover** ist ein Unraid-Docker-Container mit moderner Web-GUI. Er prüft deinen Plex Media Server regelmäßig (z. B. alle 90 Tage) auf Filme und Serien, die seit einer konfigurierbaren Anzahl Tage niemand mehr geschaut hat. Du prüfst jeden Treffer bequem im Browser, schützt Lieblingstitel dauerhaft und löschst nur das, was du explizit bestätigst.

### Funktionen
- **Alle Plex-Benutzer zählen:** Der Wiedergabe-Verlauf des ganzen Servers (alle Konten, seitenweise gelesen) entscheidet, was ungenutzt ist. Ein Titel wird nur vorgeschlagen, wenn ihn kein mitzählender Benutzer im Zeitraum gesehen hat. Lässt sich der Verlauf nicht lesen, bricht der Scan ab, statt zu raten.
- **Optional eigener Status pro Benutzer über plex.tv:** Erkennt auch Titel, die andere angefangen oder von Hand als gesehen markiert haben (PIN-geschützte Home-Benutzer brauchen ihre PIN), dazu optional Schutz für Titel auf der Merkliste eines Benutzers.
- **Nachvollziehbare Regeln:** Pro Plex-Benutzer wählst du, ob seine Wiedergaben zählen. Die Regel *Ein Benutzer reicht* (Standard) schützt einen Titel, sobald ein mitzählender Benutzer ihn kürzlich gesehen hat; *Alle müssen gesehen haben* behält ihn zusätzlich, bis jeder mitzählende Benutzer ihn gesehen hat. Angefangene Titel sind geschützt. Jeder Kandidat zeigt, wer ihn wann gesehen hat.
- **Übersichtliche Prüfung:** Listen- und Kachel-Ansicht mit Postern, Bibliotheks-Filter, Sortierung nach Größe, Name oder Tagen unberührt sowie Anzeige des frei werdenden Speicherplatzes.
- **Sicheres Löschen:** Standardmäßig löscht Plex die Medien. Optional löscht die App genau die bekannten Dateien plus gleichnamige Begleitdateien selbst, nie ganze Ordner und nie Bibliothekswurzeln. Jeder Titel wird direkt vor dem Löschen neu geprüft und übersprungen, falls ihn inzwischen jemand angefasst hat. Optional Dry-Run und optional automatisches Löschen nach geplanten Scans.
- **Schutz:** Ganze Bibliotheken ausschließen, Titel in Plex mit dem Label `keep` oder `no-delete` versehen oder über *„Nie löschen“* schützen.
- **Benutzerverwaltung:** Anmeldung mit eigenen Konten, Rollen *Admin* und *Betrachter* (Betrachter sehen und schützen Titel, dürfen aber nicht scannen, löschen oder Einstellungen ändern), optionale Zwei-Faktor-Anmeldung (TOTP mit Wiederherstellungscodes), die Admins für alle verlangen können, Sperre nach wiederholten Fehlversuchen und ein unveränderliches Aktivitätsprotokoll.
- **Sicher gebaut:** Geheimnisse liegen verschlüsselt, Poster verraten nie das Plex-Token, Anfragen sind auf erlaubte Hostnamen beschränkt und Anmelde-Cookies sind geschützt.
- **Eingebaute Hilfe:** Ein Live-Helfer (Einführung und Seitenhinweise) und das PDF-Handbuch auf Deutsch und Englisch, direkt an der passenden Stelle geöffnet.
- **Optionale Discord-Erinnerung** (Deutsch oder Englisch) sowie zweisprachige Oberfläche mit hellem und dunklem Design.

### Installation auf Unraid

1. **Über Community Applications (oder XML-Template):**
   - Template [`templates/plex-auto-remover.xml`](templates/plex-auto-remover.xml) verwenden.
   - **Web UI Port:** `5281` (auf Container-Port `8080`).
   - **AppData Config (`/config`):** Auf einen Cache- oder Pool-Pfad legen, z. B. `/mnt/cache/appdata/plex-auto-remover`. Dort liegen die SQLite-Datenbank, die Einstellungen und der Ordner `keys`.
   - **Media Share (`/media`):** *Optional.* Nur für die optionale Löschmethode über das Dateisystem nötig (Lese-/Schreibrechte, z. B. `/mnt/user/media`). Die Standard-Löschung läuft über Plex und braucht keinen Mount.
   - **PUID / PGID:** Standard `99` / `100`. Nur Ziffern und nicht `0`, sonst beendet sich der Container mit einer Meldung.
2. **In Plex:** In den Plex-Servereinstellungen **Löschen von Medien erlauben** einschalten. Die Standard-Löschmethode braucht das.
3. **Erster Start und Einrichtungscode:**
   - Beim ersten Start schreibt die App einen einmaligen Einrichtungscode in die Datei `setup-code.txt` im Appdata-Ordner, z. B. `/mnt/cache/appdata/plex-auto-remover/setup-code.txt`. Lies sie im Unraid-Terminal mit `cat`.
   - Öffne `http://<UNRAID-IP>:5281`, gib den Code ein und lege den ersten Benutzer an, der Administrator wird. Danach wird die Datei gelöscht. Geht sie vorher verloren, erzeugt ein Neustart des Containers einen neuen Code.
4. **Plex verbinden:** Öffne **App-Administration → Plex-Server**, trage **Plex-URL** (z. B. `http://<UNRAID-IP>:32400`) und **Plex-Token** ein (*Plex Web → Film → `⋯` → Info abrufen → XML anzeigen → `?X-Plex-Token=...`*), klicke auf **Verbindung testen** und **Speichern**. Prüfe die **Plex-Benutzer** und starte deinen ersten Scan über **Übersicht**.
5. **Optional, nur für die Löschung über das Dateisystem:** Lege unter **App-Administration → Pfad-Mapping** Zuordnungen an (z. B. `/movies` → `/media/movies`).

### Reverse-Proxy, Hostnamen und Backups
- **`ALLOWED_HOSTS`:** Die App antwortet nur auf IP-Adressen, `localhost`, einteilige Namen und Namen auf `.local`, `.lan`, `.home.arpa` oder `.internal`. Rufst du sie unter einem anderen Namen auf, trage ihn ein (durch Komma getrennt, `*.example.com` erlaubt).
- **`TRUSTED_PROXIES`:** Nur wenn die App hinter einem Reverse-Proxy mit HTTPS läuft: dessen IP-Adressen oder Netze (z. B. `172.17.0.1` oder `10.0.0.0/8`). Dann sind die Anmelde-Cookies `Secure` und die Limits sehen die echte Client-Adresse. Sonst leer lassen.
- **Backups:** Sichere den ganzen Appdata-Ordner, **einschließlich des Unterordners `keys`**. Das gespeicherte Plex-Token und der Discord-Webhook sind mit diesen Schlüsseln verschlüsselt. Ohne sie musst du beides neu eintragen (Fehlercode `secret_unreadable`).

### Updates auf Unraid
In Unraid im Tab **Docker** auf **Check for Updates** klicken und anschließend bei `PlexAutoRemover` auf **Update**. Kommst du von einer Version ohne Benutzerkonten? Lege beim ersten Aufruf mit dem Einrichtungscode den Administrator an und klicke auf **Jetzt scannen**, bevor du etwas löschst: Frühere Kandidaten stehen als übersprungen im Bestand und lassen sich erst nach einem neuen Scan löschen.

### Handbuch
Das Handbuch ist in die App eingebaut (Buch-Symbol) und als PDF verfügbar: [Deutsch](docs/handbuch/Plex-Auto-Remover-Handbuch.pdf) · [English](docs/handbuch/Plex-Auto-Remover-Handbook.pdf).
