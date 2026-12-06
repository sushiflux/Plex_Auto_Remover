---
title: Plex Auto Remover
subtitle: Benutzerhandbuch
tagline: Intelligente Speicherbereinigung für deinen Unraid-Plex-Server
version: vNEXT
date: 2026-11-23
status: Vorabversion
classification: Öffentlich
copyright: © 2026 SushiFlux
lang: de
---

## 1. Was Plex Auto Remover macht

**Plex Auto Remover** hilft dir, den Speicherplatz auf deinem Unraid-Server sauber zu halten. Die App fragt regelmäßig deinen Plex-Server ab. Sie findet Filme und Serien, die seit langer Zeit **niemand** mehr angesehen hat (Standard: 90 Tage). Du prüfst die Funde in einer Weboberfläche. Gelöscht wird nur, was du ausdrücklich bestätigst.

Die wichtigsten Punkte:

- **Alle Plex-Benutzer zählen.** Ein Titel gilt nur als ungenutzt, wenn keiner der Plex-Benutzer deines Servers ihn kürzlich angesehen hat. Das sind du selbst, deine Home-Benutzer und Freunde, für die du Bibliotheken freigegeben hast.
- **Eigene Anmeldung.** Die App hat eigene Benutzerkonten mit Passwort und auf Wunsch Zwei-Faktor-Schutz. Es gibt zwei Rollen: Administrator und Betrachter.
- **Sicher löschen.** Jeder Titel wird direkt vor dem Löschen noch einmal geprüft. Hat ihn inzwischen jemand angefasst, bleibt er erhalten. Zum Üben gibt es den Dry-Run (nur simulieren).
- **Schutz für Lieblingstitel.** Mit der Liste „Nie löschen“, dem Plex-Label `keep`, ausgeschlossenen Bibliotheken, Merklisten und angefangenen Titeln schützt du Medien dauerhaft.
- **Optionale Discord-Erinnerung** auf Deutsch oder Englisch.
- **Deutsch und Englisch**, helles und dunkles Design.

> [!HINWEIS]
> Die App löscht nie von selbst Dateien, wenn du es nicht eingeschaltet hast. Die Option „Nach geplantem Scan automatisch löschen“ ist standardmäßig aus.

---

## 2. Installation auf Unraid

Du brauchst einen laufenden Plex Media Server und Unraid mit aktiviertem Docker.

1. Öffne in Unraid den Tab **Apps** (Community Applications) oder **Docker**.
2. Installiere das Template **PlexAutoRemover**.
3. Prüfe die Einstellungen des Containers (siehe Tabelle).
4. Klicke auf **Apply**. Unraid startet den Container.
5. Öffne die Weboberfläche mit `http://<UNRAID-IP>:5281`. Ersetze `<UNRAID-IP>` durch die Adresse deines Unraid-Servers.

| Einstellung | Wert | Bedeutung |
|---|---|---|
| Web UI Port | `5281` | Unter diesem Port öffnest du die App im Browser. |
| AppData Config | `/mnt/cache/appdata/plex-auto-remover` | Hier liegen Datenbank, Einstellungen und die Schlüssel. Nimm ein Cache- oder Pool-Laufwerk. |
| Media Share | `/mnt/user/media` | **Optional.** Nur nötig, wenn die App die Dateien selbst löschen soll (siehe Kapitel 10). Mit Schreibrechten (`rw`) einbinden. |
| PUID / PGID | `99` / `100` | Unraid-Standard. Mit diesen Rechten läuft die App. Erlaubt sind nur Ziffern und nicht 0 (das wäre root). Sonst beendet sich der Container mit einer Meldung. |
| Allowed hosts | leer | Nur nötig, wenn du die App unter einem eigenen Domainnamen aufrufst (siehe Kapitel 11). |
| Trusted proxies | leer | Nur nötig hinter einem Reverse-Proxy mit HTTPS (siehe Kapitel 11). |

> [!WARNUNG]
> Nimm den Ordner **AppData Config** in deine Datensicherung auf. Er enthält auch den Unterordner `keys` mit den Schlüsseln, die dein gespeichertes Plex-Token verschlüsseln. Fehlt dieser Ordner nach einer Wiederherstellung, musst du das Plex-Token und den Discord-Webhook neu eintragen (siehe Kapitel 12, Code `secret_unreadable`).

### Plex-Einstellung für das Löschen

Standardmäßig löscht die App nicht selbst, sondern bittet Plex darum. Plex macht das nur, wenn es erlaubt ist.

1. Öffne die Servereinstellungen von Plex.
2. Schalte **Löschen von Medien erlauben** (englisch: *Allow media deletion*) ein.
3. Speichere die Einstellung.

Ob die Option an ist, zeigt dir später der Verbindungstest in der App (siehe Abschnitt „Plex-Server“).

### Update von einer älteren Version

Aktualisierst du von einer Version, die noch keine Benutzerkonten kannte, passt die App die Datenbank beim Start selbst an. Danach gilt:

- Beim ersten Aufruf legst du den Administrator an, wie in Kapitel 3 beschrieben.
- Die bisherigen Kandidaten stehen als **übersprungen** mit dem Grund „Aus der Version vor der Mehrbenutzer-Prüfung; bitte neu scannen.“ im Bestand. Sie lassen sich nicht löschen.
- Das Löschen ist erst nach einem neuen Scan möglich. Vorher lehnt die App es mit dem Code `scan_required` ab. Klicke zuerst auf **Jetzt scannen**.

---

## 3. Erster Start und Einrichtung {#einrichtung}

Beim ersten Start gibt es noch kein Benutzerkonto. Damit nicht jeder im Netzwerk die App einrichten kann, schreibt die App einen **einmaligen Einrichtungscode** in eine Datei. Nur wer Zugriff auf den Server hat, kann ihn lesen.

### Einrichtungscode abholen

1. Öffne in Unraid das **Terminal** (Symbol oben rechts).
2. Gib diesen Befehl ein und bestätige mit Enter:

`cat /mnt/cache/appdata/plex-auto-remover/setup-code.txt`

3. Notiere den Code. Er sieht so aus: `XXXX-XXXX-XXXX`.

Hast du einen anderen AppData-Pfad gewählt, nimm diesen Pfad. Der Dateiname ist immer `setup-code.txt`. Der Container-Log nennt den Ort ebenfalls. Er zeigt aber nie den Code selbst.

> [!TIPP]
> Groß- und Kleinschreibung und die Bindestriche spielen keine Rolle. Du kannst den Code auch ohne Striche eintippen.

### Administrator anlegen

1. Öffne `http://<UNRAID-IP>:5281` im Browser. Die Seite **Ersteinrichtung** erscheint („Schritt 1 von 2“, siehe Abbildung 1).
2. Gib den Einrichtungscode ein und klicke auf **Weiter**.

![Einrichtungscode eingeben](bilder/setup-1.png)

3. Wähle einen Benutzernamen (3 bis 32 Zeichen: Buchstaben von A bis Z ohne Umlaute, Ziffern, Punkt, Unterstrich, Bindestrich; „system“ ist reserviert).
4. Wähle ein Passwort (10 bis 128 Zeichen, mindestens ein Buchstabe und eine Ziffer, nicht gleich dem Benutzernamen). Wiederhole es im zweiten Feld. Die Regeln haken sich beim Tippen ab (siehe Abbildung 2).
5. Klicke auf **Konto anlegen**. Mit **Zurück** kehrst du zum Code zurück.

![Administrator anlegen](bilder/setup-2.png)

Die App meldet dich sofort an. Die Datei mit dem Code wird gelöscht. Der Code ist damit ungültig.

Ging die Datei verloren, bevor du fertig warst? Starte den Container neu. Die App schreibt dann einen neuen Code.

### Plex verbinden

1. Klicke in der Seitenleiste auf **App-Administration** und dann auf den Reiter **Plex-Server**.
2. Trage die **Plex-URL** ein, zum Beispiel `http://<UNRAID-IP>:32400`.
3. Trage das **Plex-Token** ein (siehe Abschnitt „Plex-Server“, dort steht, wie du es findest).
4. Klicke auf **Verbindung testen**. Die App zeigt Servername, Version und ob Plex das Löschen erlaubt.
5. Klicke auf **Speichern**.
6. Öffne den Reiter **Plex-Benutzer** und klicke auf **Von Plex neu laden**. Prüfe, wessen Wiedergaben zählen sollen.

### Erster Scan

1. Öffne die **Übersicht**.
2. Klicke auf **Jetzt scannen**.
3. Warte, bis die Meldung „Scan abgeschlossen: … Titel gefunden“ erscheint. Wurden Titel gefunden, wechselt die App von selbst zu **Kandidaten**.
4. Prüfe die Funde dort (siehe Kapitel 6).

> [!TIPP]
> Starte mit dem **Dry-Run**. Er löscht nichts, sondern zeigt nur, was gelöscht würde. Den Dry-Run schaltest du im Reiter **Löschen** der App-Administration ein. Er ist anfangs ausgeschaltet.

---

## 4. Anmelden und Zwei-Faktor-Schutz {#anmeldung}

Ohne Anmeldung zeigt die App nur die Anmeldeseite. Alle Daten sind erst nach der Anmeldung sichtbar.

### Anmelden

1. Öffne die App im Browser.
2. Gib Benutzername und Passwort ein.
3. Klicke auf **Anmelden** (siehe Abbildung 3).
4. Hast du den Zwei-Faktor-Schutz eingeschaltet, gib jetzt den 6-stelligen Code aus deiner Authenticator-App ein und klicke auf **Bestätigen** (siehe Abbildung 4).

![Anmeldeseite](bilder/login.png)

![Zwei-Faktor-Code eingeben](bilder/twofactor.png)

Wie lange du angemeldet bleibst:

- Bist du 14 Tage lang nicht aktiv, endet die Anmeldung.
- Nach 30 Tagen musst du dich in jedem Fall neu anmelden.
- Mit **Abmelden** in der Seitenleiste beendest du die Anmeldung dieses Browsers sofort.

Es gibt keine Selbstregistrierung. Neue Benutzer legt ein Administrator an (Abschnitt „Benutzer“).

### Zwei-Faktor-Schutz

Beim Zwei-Faktor-Schutz verlangt die App zusätzlich zum Passwort einen Code. Der Code kommt aus einer **Authenticator-App** auf deinem Handy. Diese Apps erzeugen alle 30 Sekunden einen neuen 6-stelligen Code. Beispiele sind Aegis, 2FAS oder die Apps von Google und Microsoft. Jeder Code gilt nur einmal.

Du richtest den Schutz unter **Mein Konto** ein (siehe Kapitel 7).

### Wiederherstellungscodes

Beim Einrichten bekommst du **10 Wiederherstellungscodes**. Sie helfen, wenn du dein Handy verloren hast.

- Jeder Code funktioniert nur einmal.
- Die App zeigt die Codes nur einmal an. Speichere sie sofort, zum Beispiel in einem Passwort-Manager.
- Die Codes haben die Form `XXXXX-XXXXX`. Groß- und Kleinschreibung und der Bindestrich spielen keine Rolle.
- Bei der Anmeldung klickst du auf **Wiederherstellungscode verwenden** und tippst einen Code ein (siehe Abbildung 5). Mit **Code aus der App verwenden** gehst du zurück.
- Neue Codes erzeugst du unter **Mein Konto** mit **Wiederherstellungscodes neu erzeugen**. Die alten werden dann ungültig.

![Wiederherstellungscode eingeben](bilder/recovery-login.png)

### Sperre nach Fehlversuchen

Nach **5 falschen Eingaben** hintereinander (Passwort oder Zwei-Faktor-Code, auch bei einem falschen aktuellen Passwort oder falschen Code unter **Mein Konto**: Passwort ändern, Zwei-Faktor deaktivieren, neue Wiederherstellungscodes) sperrt die App die Anmeldung für 15 Minuten. Die Sperre gilt für diesen Benutzernamen von dem Netzwerk aus, von dem die Fehlversuche kamen (eine IPv4-Adresse oder ein IPv6-Netz vom Typ /64). Wer sich von einem anderen Netzwerk anmeldet, wird nicht ausgesperrt. Ein Fehlversuch zählt nicht mehr, wenn danach 15 Minuten lang keiner folgte. Eine erfolgreiche Anmeldung setzt den Zähler zurück. Ein falscher Benutzername wird genauso behandelt wie ein falsches Passwort. In der Benutzertabelle steht bei einem gesperrten Konto „Gesperrt bis …“.

Ein Administrator kann die Sperre auf allen Netzwerken sofort aufheben, indem er das Passwort zurücksetzt oder das Konto deaktiviert und wieder aktiviert. Auch ein Neustart des Containers hebt alle Sperren auf, denn sie liegen nur im Arbeitsspeicher. Beim Start steht im Log: „Anmeldesperren: Mit diesem Start sind alle Sperren nach Fehlversuchen aufgehoben.“ Der Neustart ist der Rettungsweg, wenn du der einzige Administrator bist und dich ausgesperrt hast.

Zusätzlich begrenzt die App die Versuche pro Minute: höchstens 10 pro Netzwerkadresse, höchstens 5 pro Benutzername und Netzwerk und höchstens 30 pro Benutzername über alle Netzwerke zusammen. Bei zu vielen Versuchen wartest du etwa eine Minute (Code `rate_limited`).

### Pflichtschritte nach der Anmeldung

Hat ein Administrator dein Passwort gesetzt oder zurückgesetzt, zeigt die App zuerst die Seite **Neues Passwort festlegen** (siehe Abbildung 6). Gib das Passwort ein, das du bekommen hast, wähle ein eigenes und wiederhole es. Klicke dann auf **Passwort ändern**. Verlangt die Installation Zwei-Faktor für alle und du hast ihn noch nicht, folgt die Seite **Zwei-Faktor einrichten**. Bis du beides erledigt hast, ist nichts anderes möglich. Mit **Abmelden** brichst du ab.

![Neues Passwort festlegen](bilder/forced-password.png)

### Zwei-Faktor für alle erzwingen

Ein Administrator kann den Zwei-Faktor-Schutz für alle Benutzer verpflichtend machen (Abschnitt „Benutzer“, Schalter **Zwei-Faktor für alle erzwingen**). Wer noch keinen hat, muss ihn nach der nächsten Anmeldung einrichten. Vorher ist nichts anderes möglich.

---

## 5. Rollen: Administrator und Betrachter

Jeder Benutzer hat genau eine Rolle. Die Rechte einer Rolle sind fest vorgegeben.

| Aktion | Administrator | Betrachter |
|---|---|---|
| Übersicht, Kandidaten, Nie-löschen-Liste und Protokoll ansehen | ja | ja |
| Einen Titel auf „Nie löschen“ setzen | ja | ja |
| Schutz eines Titels wieder aufheben | ja | nein |
| Scan starten | ja | nein |
| Titel löschen | ja | nein |
| App-Administration (Einstellungen, Benutzer, Plex-Benutzer, Aktivitätsprotokoll) | ja | nein |
| Update-Suche anstoßen | ja | nein |
| Eigenes Konto (Passwort, Zwei-Faktor, Sprache, Design) | ja | ja |
| Handbuch öffnen | ja | ja |

Die App prüft die Rechte auf dem Server bei jeder Anfrage. Ein Betrachter kann auch mit Tricks im Browser nichts löschen. Abbildung 7 zeigt die Kandidatenliste eines Betrachters: Es gibt keine Kästchen zum Auswählen und keinen Knopf zum Löschen, nur **Nie löschen**.

![Kandidaten aus Sicht eines Betrachters](bilder/viewer-candidates.png)

> [!TIPP]
> Gib Familienmitgliedern, die nur mitschauen und ihre Lieblingsfilme schützen sollen, die Rolle **Betrachter**.

---

## 6. Die Seiten der App

Links siehst du die **Seitenleiste** (siehe Abbildung 8) mit den Seiten **Übersicht**, **Kandidaten**, **Nie löschen**, **Protokoll** und für Administratoren **App-Administration**. Unter **Kandidaten** klappen die Bibliotheken auf. Ganz unten steht dein Name mit deiner Rolle. Ein Klick darauf öffnet das Benutzermenü, der Knopf daneben meldet dich ab. Darunter liegen die Schalter für Design und Sprache sowie die Knöpfe für Handbuch und Info. Mit dem Pfeil oben klappst du die Seitenleiste ein. Auf kleinen Bildschirmen öffnest du sie über das Menüsymbol.

![Die Seitenleiste](bilder/sidebar.png)

### Übersicht {#uebersicht}

Die Übersicht zeigt auf einen Blick:

- **Mögliche Ersparnis:** So viel Speicherplatz würde frei, wenn du alle vorgemerkten Titel löschst.
- **Bisher freigegeben:** So viel Platz hat die App bereits wirklich frei gemacht. Simulationen zählen nicht mit.
- **Geschützt (Whitelist):** Anzahl der Titel auf der Liste „Nie löschen“.
- **Nächster automatischer Scan**, darunter der **Letzte Scan**.
- Ob der **Dry-Run** oder der **Live-Modus** aktiv ist und welche **Löschmethode** gilt.

![Die Übersicht](bilder/dashboard.png)

Die ersten drei Kacheln führen zu **Kandidaten**, **Protokoll** und **Nie löschen**. Die vierte öffnet für Administratoren die Prüfregeln (Abbildung 9).

Als Administrator startest du hier mit **Jetzt scannen** eine Prüfung. Ein Scan dauert je nach Bibliothek einige Sekunden bis Minuten. Es läuft immer nur ein Scan oder eine Löschung gleichzeitig. Dann sind die Knöpfe grau.

Am Ende erscheint eine Meldung, wie viele Titel gefunden wurden und wie viele Plex-Benutzer berücksichtigt wurden. Wurden Titel gefunden, springt die App von der Übersicht zu **Kandidaten**. **Hinweise zum Scan** sind keine Fehler. Sie sagen dir zum Beispiel, dass die Merkliste eines Benutzers privat ist oder dass plex.tv nicht antwortet. Der Scan ist trotzdem gültig.

Kann die App den Wiedergabe-Verlauf deines Servers nicht lesen, bricht der Scan ab. Ohne Verlauf wäre keine Liste sicher.

### Kandidaten {#kandidaten}

Die Seite heißt „Lösch-Kandidaten“. Hier stehen alle Titel, die die Regeln als ungenutzt einstufen. Eine Serie ist ein Eintrag, die Größe ist die Summe aller Folgen (siehe Abbildung 10).

![Die Kandidatenliste](bilder/candidates.png)

So arbeitest du mit der Liste:

1. Filtere in der Seitenleiste unter **Kandidaten** nach einer **Bibliothek**, zum Beispiel nur *Filme*. Die Zahl dahinter nennt die Titel der Bibliothek.
2. Sortiere nach **Größe**, **Name** oder **Tage unberührt**.
3. Wechsle zwischen **Liste** und **Kacheln** mit Postern.
4. Hake die Titel an, die weg dürfen. Mit **Alle auswählen** markierst du alle sichtbaren Titel. Oben siehst du, wie viele Titel gewählt sind und wie viel Platz frei wird (Abbildung 11).
5. Klicke auf **Auswahl löschen** (nur Administratoren).
6. Lies den Bestätigungsdialog (Abbildung 12) und klicke auf **Endgültig löschen**. Im Dry-Run heißt der Knopf **Dry-Run ausführen**.

![Titel auswählen](bilder/candidates-selected.png)

![Löschen bestätigen (hier im Dry-Run)](bilder/delete-dialog.png)

Unter jedem Titel steht, wer ihn gesehen hat: für jeden mitzählenden Plex-Benutzer das Datum der letzten Wiedergabe, „angefangen“ oder „nie gesehen“. Der Zusatz „laut eigenem Plex-Status“ bedeutet, dass die Angabe aus dem eigenen Wiedergabestatus des Benutzers stammt und nicht aus dem Server-Verlauf. Eine Warnung am Titel erscheint, wenn Daten eines Benutzers nicht gelesen werden konnten.

Mit **Nie löschen** schützt du einen Titel dauerhaft. Das dürfen auch Betrachter.

Nach dem Löschen zeigt die App ein Ergebnis: wie viele Titel erledigt, übersprungen oder fehlgeschlagen sind. **Übersprungen** heißt: Der Titel erfüllte die Regeln nicht mehr, zum Beispiel weil ihn jemand inzwischen angesehen hat. Er wird nicht gelöscht und verschwindet aus der Kandidatenliste. Mehr zu Fehlern in Kapitel 12.

### Nie löschen {#nie-loeschen}

Diese Liste enthält alle Titel, die du dauerhaft geschützt hast. Scans überspringen sie (siehe Abbildung 13). Mit **Schutz aufheben** nimmst du einen Titel wieder in die Prüfung auf (nur Administratoren).

![Die Liste „Nie löschen“](bilder/whitelist.png)

Zusätzlich schützt Plex-Label: Titel, die in Plex das Label `keep` oder `no-delete` tragen, werden ebenfalls nie vorgeschlagen.

### Löschprotokoll {#loeschprotokoll}

Die Seite heißt „Lösch-Protokoll“, in der Seitenleiste steht „Protokoll“. Sie listet jede Aktion der App, die neueste zuerst (höchstens 500 Einträge, siehe Abbildung 14):

![Das Lösch-Protokoll](bilder/logs.png)


| Ergebnis | Bedeutung |
|---|---|
| **Gelöscht** | Der Titel wurde wirklich gelöscht. |
| **Dry-Run** | Nur simuliert. Es wurde nichts gelöscht. |
| **Fehler** | Das Löschen ist fehlgeschlagen. Der Grund steht dabei. |
| **Übersprungen** | Der Titel erfüllte die Regeln nicht mehr. Der Grund steht dabei. |

Zu jedem Eintrag siehst du Größe, Zeitpunkt, die Löschmethode („über Plex“ oder „Dateien durch die App“) und wer die Löschung ausgelöst hat. Der automatische Zeitplan erscheint als „System“.

---

## 7. Mein Konto {#konto}

Öffne **Mein Konto** über dein Benutzermenü: Klicke unten in der Seitenleiste auf deinen Namen (siehe Abbildung 15). Die Einträge des Menüs springen direkt zum passenden Reiter. Hier verwaltest du nur dein eigenes Konto. Die Seite hat drei Reiter.

![Das Benutzermenü](bilder/user-menu.png)

### Passwort

1. Wähle den Reiter **Passwort**.
2. Gib dein aktuelles Passwort ein.
3. Gib das neue Passwort zweimal ein. Die Regeln stehen direkt am Feld.
4. Klicke auf **Passwort ändern**.

![Passwort ändern](bilder/account-password.png)

Dein Browser bleibt angemeldet. Alle anderen Geräte werden abgemeldet.

### Zwei-Faktor

1. Wähle den Reiter **Zwei-Faktor**.
2. Klicke auf **Einrichtung starten**.
3. Öffne deine Authenticator-App und scanne den **QR-Code**. Du kannst auch den Schlüssel darunter von Hand eintippen.
4. Gib den 6-stelligen Code aus der App ein und klicke auf **Zwei-Faktor aktivieren** (Abbildung 17).
5. Speichere die **Wiederherstellungscodes** (Abbildung 18). Du kannst sie mit **Codes kopieren** kopieren oder mit **Herunterladen** speichern. Sie werden nur jetzt angezeigt.
6. Klicke auf **Ich habe die Codes gespeichert**.

![Zwei-Faktor einrichten](bilder/account-2fa-setup.png)

![Wiederherstellungscodes sichern](bilder/account-recovery.png)

Danach steht im Reiter „Aktiv“ und wie viele Wiederherstellungscodes noch übrig sind. Mit **Wiederherstellungscodes neu erzeugen** bekommst du neue Codes. Dafür brauchst du dein Passwort. Mit **Zwei-Faktor deaktivieren** schaltest du den Schutz aus. Dafür brauchst du dein Passwort und einen aktuellen Code. Alle anderen Geräte werden dabei abgemeldet. Das geht nicht, wenn ein Administrator den Zwei-Faktor-Schutz für alle verlangt.

### Darstellung

Hier wählst du **Sprache** (Deutsch oder Englisch) und **Design** (Hell oder Dunkel). Die Auswahl gilt für dein Konto auf jedem Gerät und wird sofort gespeichert. Die Schalter in der Seitenleiste ändern dieselbe Einstellung schnell.

![Sprache und Design](bilder/account-look.png)

Außerdem kannst du hier mit **Einführung und Hinweise neu starten** den Live-Helfer erneut starten (siehe Kapitel 8).

---

## 8. App-Administration

Die **App-Administration** ist nur für Administratoren sichtbar. Sie hat Reiter. Welcher Reiter offen ist, merkt sich die Adresse: Beim Neuladen der Seite (F5) bleibst du im selben Reiter. Änderungen an Einstellungen werden erst mit **Speichern** übernommen. Die Seite zeigt „Ungespeicherte Änderungen“, solange noch etwas offen ist. Rot markierte Felder musst du vorher korrigieren. Die Reiter **Benutzer**, **Plex-Benutzer** und **Aktivitätsprotokoll** haben keinen Speichern-Knopf: Dort wirkt jede Aktion sofort. Die Reiter stehen in dieser Reihenfolge: Benutzer, Plex-Benutzer, Plex-Server, Prüfregeln, Löschen, Pfad-Mapping, Discord, Updates, Aktivitätsprotokoll.

### Benutzer {#admin-benutzer}

Hier verwaltest du die Konten der App. Das sind nicht die Plex-Benutzer. Abbildung 20 zeigt den Reiter mit dem Schalter für die Zwei-Faktor-Pflicht und der Benutzertabelle.

![Der Reiter „Benutzer“](bilder/admin-users.png)

**Benutzer anlegen**

1. Klicke auf **Benutzer anlegen** (Abbildung 21).
2. Gib den Benutzernamen ein. Es gelten dieselben Regeln wie bei der Ersteinrichtung. Groß- und Kleinschreibung zählen beim Vergleich nicht: „Anna“ und „anna“ sind derselbe Name.
3. Vergib ein **Startpasswort**, wiederhole es und gib es dem Benutzer weiter.
4. Wähle die Rolle **Betrachter** oder **Admin**.
5. Klicke auf **Benutzer anlegen**.

![Benutzer anlegen](bilder/admin-user-create.png)

Der neue Benutzer muss sein Passwort bei der ersten Anmeldung ändern. Ist der Zwei-Faktor-Schutz für alle verlangt, richtet er auch den ein.

**Was du mit einem Benutzer tun kannst**

| Aktion | Wirkung |
|---|---|
| Rolle ändern | Klicke in der Tabelle in der Spalte **Admin** oder **Betrachter**. Wirkt sofort. Die Sitzungen des Benutzers enden. |
| Deaktivieren | Der Benutzer kann sich nicht mehr anmelden. Seine Sitzungen enden sofort. Aktivieren hebt auch eine Sperre auf. |
| Passwort zurücksetzen | Du vergibst ein neues Startpasswort. Der Benutzer muss es ändern. Seine Sitzungen enden, eine Sperre ist aufgehoben. |
| 2FA zurücksetzen | Entfernt den Zwei-Faktor-Schutz und macht die Wiederherstellungscodes ungültig. Sinnvoll, wenn jemand das Handy verloren hat. |
| Löschen | Entfernt das Konto. Im Protokoll bleibt der Name erhalten. |

Es gibt immer mindestens einen aktiven Administrator. Du kannst dich nicht selbst deaktivieren, löschen oder zum Betrachter machen. Solche Felder sind gesperrt, und ein Hinweis nennt den Grund. Auch **Passwort zurücksetzen** und **2FA zurücksetzen** sind für dein eigenes Konto gesperrt: Dein Passwort und deinen Zwei-Faktor-Schutz änderst du unter **Mein Konto**. Neben deinem eigenen Namen steht „Du“. Die Tabelle zeigt auch, ob ein Konto deaktiviert oder gesperrt ist oder noch eine Pflicht offen hat („Passwort muss geändert werden“, „Zwei-Faktor muss eingerichtet werden“).

**Zwei-Faktor für alle erzwingen.** Mit dem Schalter in diesem Reiter machst du den Schutz für alle Pflicht. Das geht erst, wenn du selbst Zwei-Faktor eingerichtet hast. Wer noch keinen hat, muss ihn sofort einrichten, auch in einer laufenden Sitzung. Schaltest du es wieder aus, entfällt die Pflicht.

### Plex-Benutzer {#admin-plex-benutzer}

Hier legst du fest, wessen Wiedergaben zählen. Mehr dazu in Kapitel 9. Die Schalter wirken sofort (Abbildung 22).

![Der Reiter „Plex-Benutzer“](bilder/admin-plex-users.png)

- Die Tabelle zeigt alle Konten, die Plex kennt: Name, **Art**, letzte Aktivität, Anzahl Wiedergaben, den Schalter **Zählt mit** und den **Status** der Abfrage.
- **Art:** *Besitzer* (du), *Home* (Benutzer deines Plex-Haushalts), *Geteilt* (Freunde mit Freigabe) oder *Unbekannt*.
- **Von Plex neu laden** liest die Liste neu, zum Beispiel nach neuen Freigaben.
- Konten ohne Namen und ohne Aktivität sind meist Systemkonten. Die Tabelle blendet sie aus. Mit **versteckte Konten anzeigen** holst du sie hervor.

Status der Abfrage:

| Status | Bedeutung |
|---|---|
| Abfrage ok | Der eigene Wiedergabestatus dieses Benutzers wurde gelesen. |
| Fehler | Die Abfrage ist fehlgeschlagen. Der Grund steht in der Zeile. |
| Nicht geprüft | Es gab noch keine Abfrage. |
| PIN nötig | Der Home-Benutzer ist per PIN geschützt. Trage die 4-stellige PIN ein und klicke auf **PIN speichern**. |
| Aus | Die Abfrage pro Benutzer ist im Reiter „Prüfregeln“ ausgeschaltet. |

Die Zeile mit „PIN nötig“ klappt ein Feld auf. Die PIN wird verschlüsselt gespeichert und nie wieder angezeigt. Mit **PIN entfernen** löschst du sie. Für den Besitzer und geteilte Benutzer gibt es keine PIN.

### Plex-Server {#admin-plex-server}

Hier verbindest du die App mit deinem Plex Media Server.

1. Trage die **Plex-URL** ein, zum Beispiel `http://<UNRAID-IP>:32400`. Erlaubt sind `http://` und `https://`, ohne Benutzername und Passwort in der Adresse.
2. Trage das **Plex-Token** ein. So findest du es:
   Öffne Plex Web, wähle einen Film, öffne das Menü `⋯`, dann **Info abrufen** und **XML anzeigen**. Am Ende der Adresse steht `?X-Plex-Token=` gefolgt vom Token.
3. Klicke auf **Verbindung testen**. Der Test benutzt die Eingaben auf der Seite, auch ungespeicherte.
4. Klicke auf **Speichern**.

![Der Reiter „Plex-Server“ mit Verbindungstest](bilder/admin-plex-server.png)

Das gespeicherte Token zeigt die App nie wieder an. Lässt du das Feld leer, bleibt das gespeicherte Token. Änderst du Protokoll (`http` oder `https`), Rechnername oder Port der URL, musst du das Token neu eintragen, auch für den Verbindungstest. Die App schickt das gespeicherte Token nie an eine neue Adresse.

Nach dem Test siehst du Servername, Version, Plattform und **Löschen von Medien erlauben: eingeschaltet** oder **ausgeschaltet**. Steht dort „ausgeschaltet“, während die Löschmethode „Plex löscht die Medien“ gilt, zeigt die App eine Warnung. Schalte die Option dann in Plex ein oder wechsle die Löschmethode.

### Prüfregeln {#admin-pruefregeln}

Hier legst du fest, wann ein Titel ein Kandidat wird (Abbildung 24).

![Der Reiter „Prüfregeln“](bilder/admin-rules.png)

| Einstellung | Bedeutung |
|---|---|
| **Unberührt seit (Tagen)** | So lange darf niemand den Titel angesehen haben. Standard: 90. Erlaubt: 1 bis 3650. |
| **Scan-Intervall (Tage)** | Wie oft die App automatisch scannt. Standard: 90. Erlaubt: 1 bis 365. |
| **Schutzregel** | *Ein Benutzer reicht* (Standard) oder *Alle müssen gesehen haben*. Siehe Kapitel 9. |
| **Angefangene Titel schützen** | Teilweise angesehene Titel werden nie Kandidaten. Standardmäßig an. |
| **Eigenen Wiedergabestatus pro Benutzer lesen (plex.tv)** | Erkennt auch Wiedergaben, die nicht im Server-Verlauf stehen. Standardmäßig aus. |
| **Merklisten schützen** | Titel auf der Merkliste eines mitzählenden Benutzers werden nie Kandidaten. Standardmäßig aus. |
| **Ausgeschlossene Plex-Bibliotheken** | Angehakte Bibliotheken werden nicht geprüft. Die Liste erscheint, sobald die Plex-Verbindung gespeichert ist. |

Ein neu hinzugefügter Titel gilt ebenfalls als „berührt“. Er wird erst Kandidat, wenn er seit dem eingestellten Zeitraum im Server ist und niemand ihn gesehen hat.

### Löschen {#admin-loeschen}

Hier legst du fest, wie gelöscht wird (Abbildung 25).

![Der Reiter „Löschen“](bilder/admin-deletion.png)

| Einstellung | Bedeutung |
|---|---|
| **Löschmethode** | *Plex löscht die Medien* (empfohlen) oder *Die App löscht die Dateien*. Siehe Kapitel 10. |
| **Dry-Run-Modus** | Es wird nur simuliert und protokolliert. Nichts wird gelöscht. Standardmäßig aus. |
| **Nach geplantem Scan automatisch löschen** | Funde werden nach jedem geplanten Scan ohne Rückfrage gelöscht (im Dry-Run nur simuliert). Jeder Titel wird vorher noch einmal geprüft. |
| **Leere Ordner nach dem Löschen entfernen** | Gilt nur für die Methode „Die App löscht die Dateien“. Standardmäßig an. |

### Pfad-Mapping {#admin-pfad-mapping}

Nur nötig für die Löschmethode „Die App löscht die Dateien“. Plex und die App sehen dieselben Dateien unter verschiedenen Pfaden. Das Pfad-Mapping übersetzt zwischen beiden.

Beispiel: Plex meldet `/movies/Film (2001)/Film.mkv`. In der App liegt dieselbe Datei unter `/media/movies/Film (2001)/Film.mkv`. Dann trägst du ein:

- **Plex-Pfadpräfix:** `/movies`
- **Container-Pfadpräfix:** `/media/movies`

Mit **Zuordnung hinzufügen** legst du weitere an, höchstens 50. Das Wurzelverzeichnis `/` ist als lokaler Pfad nicht erlaubt (Abbildung 26).

![Der Reiter „Pfad-Mapping“](bilder/admin-paths.png)

### Discord {#admin-discord}

Optional schickt die App eine kurze Nachricht an einen Discord-Kanal, wenn ein geplanter Scan etwas gefunden hat.

1. Erzeuge in Discord einen **Webhook** für deinen Kanal (Kanaleinstellungen, Integrationen).
2. Trage die Webhook-URL ein. Sie muss mit `https://discord.com/api/webhooks/` beginnen.
3. Wähle die **Sprache der Benachrichtigung** (Deutsch oder Englisch).
4. Trage optional die **Web-UI-URL** ein, zum Beispiel `http://<UNRAID-IP>:5281`. Sie wird als Link in die Nachricht gesetzt.
5. Klicke auf **Testnachricht senden** und danach auf **Speichern**.

![Der Reiter „Discord“](bilder/admin-discord.png)

Die Sprache der Benachrichtigung ist anfangs Deutsch. Die Webhook-Adresse steht nie im Log der App, dort steht nur der HTTP-Status. Die gespeicherte Webhook-URL wird nie angezeigt. Mit **Webhook entfernen** löschst du sie beim nächsten Speichern.

### Updates {#admin-updates}

Hier wählst du den **Update-Kanal** und siehst die installierte Version.

| Kanal | Inhalt |
|---|---|
| **Release** | Nur fertige Vollversionen. Empfohlen. |
| **Beta** | Vorab-Versionen und Vollversionen. |
| **Nightly** | Neueste Entwickler-Builds und Vollversionen. |

Mit **Nach Updates suchen** fragt die App, ob eine neuere Version bereitsteht. Das Update selbst machst du in Unraid: Tab **Docker**, **Check for Updates**, dann **Update**.

![Der Reiter „Updates“](bilder/admin-updates.png)

### Aktivitätsprotokoll {#admin-aktivitaet}

Das Aktivitätsprotokoll hält fest, was in der App passiert: Anmeldungen und fehlgeschlagene Anmeldungen, Sperren, Passwort- und Zwei-Faktor-Änderungen, angelegte und gelöschte Benutzer, geänderte Einstellungen (nur die Namen der Einstellungen, nie Geheimnisse), Scans, Löschungen und geschützte Titel.

Die Tabelle zeigt **Wann**, **Wer**, **Bereich** und **Was**. Mit dem Pfeil in einer Zeile klappst du die Details auf, zum Beispiel die IP-Adresse (Abbildung 29). Du kannst nach Zeitraum (24 Stunden, 7 Tage, 30 Tage oder Alles), Benutzer und Aktion filtern und blätterst seitenweise (neueste zuerst). Das Protokoll lässt sich nicht ändern oder löschen, auch nicht von Administratoren. Aktionen des Zeitplans stehen unter „System“. Im Filter **Benutzer** gibt es dafür den Eintrag **System**: Er zeigt nur die automatischen Einträge. Deshalb ist der Name „system“ für App-Benutzer reserviert.

![Das Aktivitätsprotokoll](bilder/admin-activity.png)

> [!HINWEIS]
> Das Aktivitätsprotokoll ist etwas anderes als das **Löschprotokoll**. Das Löschprotokoll beschreibt nur Löschungen und ist für alle Benutzer sichtbar.

### Live-Helfer

Der Live-Helfer erklärt die App an Ort und Stelle. Beim ersten Mal führt er in sechs Schritten durch die App. Mit **Überspringen** oder der Esc-Taste beendest du ihn jederzeit. Auf jeder Seite zeigt das **Fragezeichen** oben rechts kleine Hinweise zu den wichtigsten Bedienelementen. Das **Buch-Symbol** daneben öffnet dieses Handbuch an der passenden Stelle. Die Einführung startest du unter **Mein Konto** mit **Einführung und Hinweise neu starten** neu.

![Die Einführung des Live-Helfers](bilder/helper-intro.png)

---

## 9. Plex-Benutzer und Regeln erklärt

### Wessen Wiedergaben zählen

Die App liest zwei Quellen:

1. **Den Wiedergabe-Verlauf deines Plex-Servers.** Er enthält alle Konten. Die App liest ihn seitenweise. Gelingt das nicht, bricht der Scan ab.
2. **Optional den eigenen Status jedes Benutzers bei plex.tv.** Er erfasst auch Titel, die jemand von Hand als gesehen markiert oder angefangen hat. Das aktivierst du unter Prüfregeln mit „Eigenen Wiedergabestatus pro Benutzer lesen“. Für PIN-geschützte Home-Benutzer braucht die App deren PIN.

Mit dem Schalter **Zählt mit** bestimmst du pro Plex-Benutzer, ob seine Wiedergaben Titel schützen. Wer nicht mitzählt, verhindert kein Löschen.

### Die Regeln im Überblick

Ein Titel wird nur dann Kandidat, wenn **keine** der folgenden Schutzbedingungen zutrifft:

1. Er hat in Plex das Label `keep` oder `no-delete`.
2. Er steht auf der Liste „Nie löschen“.
3. Er steht auf der Merkliste eines mitzählenden Benutzers (wenn „Merklisten schützen“ an ist).
4. Ein mitzählender Benutzer hat ihn angefangen, aber nicht zu Ende gesehen (wenn „Angefangene Titel schützen“ an ist).
5. Irgendein mitzählender Benutzer hat ihn innerhalb des eingestellten Zeitraums gesehen, oder er wurde erst in diesem Zeitraum hinzugefügt.
6. Nur bei der Regel „Alle müssen gesehen haben“: Mindestens ein mitzählender Benutzer hat ihn noch nie gesehen.

Bei Serien gilt eine neu hinzugekommene Folge für die ganze Serie.

### Beispiel mit zwei Familienmitgliedern

Anna und Ben nutzen deinen Plex-Server. Der Zeitraum ist 90 Tage. Beide zählen mit. Alle Filme sind schon länger als 90 Tage in der Bibliothek.

| Titel | Anna | Ben | Regel „Ein Benutzer reicht“ | Regel „Alle müssen gesehen haben“ |
|---|---|---|---|---|
| Film A | vor 20 Tagen gesehen | nie | geschützt | geschützt |
| Film B | vor 200 Tagen gesehen | nie | **Kandidat** | geschützt (Ben hat ihn nie gesehen) |
| Film C | vor 200 Tagen gesehen | vor 150 Tagen gesehen | **Kandidat** | **Kandidat** |
| Film D | nie | vor 10 Tagen angefangen | geschützt (angefangen) | geschützt |
| Film E | nie | nie | **Kandidat** | geschützt (niemand hat ihn gesehen) |

Weitere Fälle:

- Steht Film B auf Annas Merkliste und „Merklisten schützen“ ist an, bleibt er geschützt.
- Schaltest du bei Ben **Zählt mit** aus, verhindern seine Wiedergaben nichts mehr. Film A bleibt durch Anna geschützt. Film D wird ein Kandidat, weil nur Ben ihn angefangen hat.
- Bei „Alle müssen gesehen haben“ zählen nur Benutzer, die mitzählen und nicht versteckt sind. Gibt es keinen solchen Benutzer, schützt die App alles.

> [!TIPP]
> Die Regel „Ein Benutzer reicht“ ist das Standardverhalten und gut für den Anfang. „Alle müssen gesehen haben“ ist vorsichtiger. Sie behält Titel, die noch jemand in der Familie sehen will.

---

## 10. So wird gelöscht

### Methode 1: Plex löscht die Medien (Standard)

Die App bittet Plex, den Titel samt Dateien zu löschen. Du brauchst dafür keinen Media-Mount und kein Pfad-Mapping. Plex muss aber **Löschen von Medien erlauben** eingeschaltet haben (siehe Kapitel 2). Ist es aus, verweigert die App das Löschen mit dem Code `plex_media_deletion_disabled`.

### Methode 2: Die App löscht die Dateien

Die App löscht die Dateien selbst. Dafür brauchst du:

- den **Media Share** im Container mit Schreibrechten (`/media`),
- mindestens ein **Pfad-Mapping**,
- passende Rechte für PUID und PGID.

So geht die App dabei vor:

- Sie löscht genau die Dateien, die Plex für den Titel meldet, und gleichnamige Begleitdateien (zum Beispiel Untertitel, `.nfo` und Vorschaubilder).
- Sie löscht nie einen ganzen Ordner mitsamt Inhalt.
- Sie löscht nie außerhalb der Pfade aus dem Pfad-Mapping.
- Leere Ordner entfernt sie nur, wenn die Option „Leere Ordner nach dem Löschen entfernen“ an ist (Standard: an). Dabei bleiben der Wurzelordner des Mappings und die Bibliotheksordner von Plex immer stehen.

### Prüfung direkt vor dem Löschen

Zwischen Scan und Löschung kann Zeit vergehen. Deshalb prüft die App **jeden Titel unmittelbar vor dem Löschen noch einmal** gegen die aktuellen Plex-Daten. Hat ihn inzwischen jemand angesehen, angefangen oder auf eine Merkliste gesetzt, wird er **übersprungen**. Er erscheint dann im Protokoll mit dem Grund. Gleiches gilt für die automatische Löschung nach einem geplanten Scan.

Die App löscht außerdem einen Titel nicht, wenn:

- der Plex-Eintrag hinter der Plex-Kennung nicht mehr derselbe ist (andere GUID, anderer Typ oder anderer Titel). Das erscheint als **Fehler** mit dem Code `plex_item_changed`. Scanne neu.
- seine Bibliothek inzwischen von der Prüfung ausgeschlossen wurde. Er wird **übersprungen** (Grund `library_excluded`).
- der eigene Wiedergabestatus eines Benutzers nicht lesbar ist, während „Angefangene Titel schützen“ und „Eigenen Wiedergabestatus pro Benutzer lesen“ an sind. Das erscheint als **Fehler** mit dem Code `user_state_unavailable`. Versuche es später erneut.
- ihn jemand während der Löschung auf „Nie löschen“ gesetzt hat (auch ein Betrachter).

Eine gestartete Löschung läuft auf dem Server zu Ende, auch wenn du den Browser schließt. Nur das Beenden des Containers hält sie an, und zwar zwischen zwei Titeln. Das Ergebnis jedes Titels ist sofort im Protokoll gespeichert.

Kann die App den Wiedergabe-Verlauf nicht lesen, löscht sie nichts.

> [!WARNUNG]
> Gelöschte Medien lassen sich nicht wiederherstellen. Die App verschiebt nichts in einen Papierkorb. Teste neue Einstellungen immer zuerst im Dry-Run.

---

## 11. Sicherheit, Datensicherung und Datenschutz

### Was die App schützt

- Anmeldung für jede Seite und jede Aktion. Die Rechte prüft der Server.
- Passwörter werden nur als Hash gespeichert, also so, dass man sie nicht zurückrechnen kann.
- Plex-Token, Discord-Webhook, PINs und Zwei-Faktor-Schlüssel liegen verschlüsselt in der Datenbank.
- Poster werden über die App ausgeliefert. Das Plex-Token gelangt nie in den Browser.
- Anmeldungen sind auf wenige Versuche begrenzt. Nach 5 Fehlversuchen wird die Anmeldung für diesen Namen vom jeweiligen Netzwerk aus 15 Minuten gesperrt.

### Datensicherung

Sichere den ganzen AppData-Ordner, auf Unraid zum Beispiel `/mnt/cache/appdata/plex-auto-remover`. Er enthält:

- die Datenbank mit Einstellungen, Benutzern und Protokollen,
- den Unterordner `keys` mit den Schlüsseln für die verschlüsselten Werte.

Ohne den Ordner `keys` lassen sich Plex-Token, Webhook, PINs und Zwei-Faktor-Schlüssel nicht mehr entschlüsseln. Du musst Token und Webhook dann neu eintragen, und Benutzer mit Zwei-Faktor brauchen einen Reset durch einen Administrator.

### Zugriff über einen eigenen Namen oder HTTPS

Die App akzeptiert im Browser IP-Adressen, `localhost`, einteilige Namen (zum Beispiel `tower`) und Namen, die auf `.local`, `.lan`, `.home.arpa` oder `.internal` enden. Rufst du die App über einen anderen Namen auf, zum Beispiel `plex-aufraeumen.example.com`, trage ihn in **Allowed hosts** (`ALLOWED_HOSTS`) ein. Mehrere Namen trennst du mit Komma. `*.example.com` ist erlaubt. Sonst erscheint der Fehler `host_not_allowed`.

Läuft die App hinter einem Reverse-Proxy, der HTTPS bereitstellt, trage dessen Adresse in **Trusted proxies** (`TRUSTED_PROXIES`) ein, zum Beispiel `172.17.0.1` oder `10.0.0.0/8`. Dann markiert die App ihre Anmelde-Cookies als sicher und erkennt die echte Adresse der Benutzer. Ohne Reverse-Proxy lässt du das Feld leer.

> [!WARNUNG]
> Läuft die App hinter einem Reverse-Proxy und `TRUSTED_PROXIES` ist leer, sieht die App alle Besucher unter der Adresse des Proxys und zählt sie als ein einziges Netzwerk. Dann kann ein Angreifer über den Proxy durch Fehlversuche die Anmeldung aller Benutzer sperren, die den Proxy nutzen. Der direkte Zugriff im Heimnetz bleibt frei. Trage deshalb die Adresse des Proxys ein.

### Datenschutz: Was wird wo gespeichert?

Alle Daten bleiben auf deinem Server im AppData-Ordner. Die App sendet nichts an Dritte, außer an diese Ziele, die du selbst einrichtest oder die zur Funktion gehören:

| Ziel | Wann | Was |
|---|---|---|
| Dein Plex-Server | immer | Abfrage der Bibliotheken und des Verlaufs, Löschbefehle |
| plex.tv | nur wenn „Eigenen Wiedergabestatus pro Benutzer lesen“ oder „Merklisten schützen“ an ist | Benutzerliste, Wiedergabestatus, Merklisten |
| Discord | nur wenn du einen Webhook einträgst | kurze Benachrichtigung über Funde |
| GitHub | bei der Update-Suche | Abfrage der veröffentlichten Versionen |

Gespeichert werden:

- App-Benutzer: Name, Rolle, Passwort-Hash, Zwei-Faktor-Schlüssel (verschlüsselt), Zeitpunkt der letzten Anmeldung, Sprach- und Designwahl.
- Plex-Benutzer: Name, Art, letzte Aktivität und optional die PIN (verschlüsselt).
- Kandidaten, Schutzliste und Löschprotokoll.
- Aktivitätsprotokoll mit Zeit, Benutzer, Aktion und Netzwerkadresse.
- Anmelde-Sitzungen (nur als Hash).

Es gibt keine Telemetrie und keine Werbung.

---

## 12. Fehlersuche

Bei einem Fehler zeigt die App ein Meldungsfeld mit **Code**, **Meldung**, ggf. **Fehler-ID** und **Details**. Mit dem Knopf **Kopieren** übernimmst du den ganzen Text, zum Beispiel für eine Fehlermeldung bei GitHub. Die folgende Tabelle erklärt die häufigsten Codes.

### Verbindung und Plex

| Code | Bedeutung | Was du tun kannst |
|---|---|---|
| `plex_not_configured` | Es ist noch keine Plex-URL oder kein Token gespeichert. | Trage beides im Reiter Plex-Server ein. |
| `plex_unreachable` | Der Plex-Server antwortet nicht. | Prüfe, ob Plex läuft und die URL stimmt (Adresse und Port 32400). Prüfe, ob die App den Server erreicht. |
| `plex_unauthorized` | Plex lehnt das Token ab. | Hole ein neues Token und trage es ein. |
| `plex_token_required` | Du hast Protokoll, Rechnername oder Port der URL geändert, aber kein Token angegeben. | Trage das Token erneut ein. |
| `plex_history_unavailable` | Der Wiedergabe-Verlauf ist nicht lesbar. Scan und Löschen brechen ab. | Prüfe die Plex-Verbindung und versuche es erneut. |
| `plex_accounts_unavailable` | Die Kontoliste von Plex ist nicht lesbar. | Prüfe die Plex-Verbindung. |
| `plex_media_deletion_disabled` | Plex erlaubt das Löschen nicht. | Schalte „Löschen von Medien erlauben“ in Plex ein oder wähle die Methode „Die App löscht die Dateien“. |
| `secret_unreadable` | Das gespeicherte Token oder der Webhook lässt sich nicht entschlüsseln, weil der Ordner `keys` fehlt oder verändert wurde. | Trage Token oder Webhook neu ein. Sichere künftig den Ordner `keys` mit. |
| `discord_webhook_missing`, `discord_webhook_failed` | Es ist kein Webhook eingetragen, oder Discord lehnt die Nachricht ab. | Prüfe die Webhook-URL und teste erneut. |

### Scan und Löschen

| Code | Bedeutung | Was du tun kannst |
|---|---|---|
| `scan_running`, `deletion_running` | Ein Scan, eine Löschung oder eine Aktualisierung der Plex-Benutzer läuft bereits. | Warte, bis sie fertig ist. |
| `no_selection` | Es ist kein Titel ausgewählt. | Hake mindestens einen Titel an. |
| `too_many_items` | Mehr als 1000 Titel auf einmal. | Lösche in kleineren Portionen. |
| `path_mapping_missing` | Die Methode „Die App löscht die Dateien“ braucht ein Pfad-Mapping. | Lege eines an oder wechsle zur Methode „Plex“. |
| `path_not_mapped` | Für den Plex-Pfad passt keine Zuordnung. | Prüfe das Pfad-Mapping. |
| `path_outside_mapping` | Der Pfad liegt außerhalb der zugeordneten Ordner. Die App verweigert das Löschen. | Prüfe das Pfad-Mapping. |
| `file_not_found` | Die Datei wurde nicht gefunden. | Prüfe, ob der Media Share eingebunden ist und das Mapping stimmt. |
| `folder_unreadable` | Die App darf einen Ordner nicht lesen (Rechte oder Ein-/Ausgabefehler). Nichts wurde gelöscht. | Prüfe PUID/PGID und die Ordnerrechte. |
| `file_delete_failed` | Die Datei ließ sich nicht löschen. | Prüfe die Schreibrechte (PUID/PGID) und ob die Datei in Benutzung ist. |
| `plex_delete_failed` | Plex hat das Löschen abgelehnt. | Schau in die Meldung des Eintrags und in die Plex-Einstellungen. |
| `scan_required` | Die Plex-Benutzerkonten sind noch nicht bekannt, zum Beispiel direkt nach einem Update. | Klicke zuerst auf **Jetzt scannen**. |
| `plex_item_changed` | Der Plex-Eintrag hinter dem Kandidaten ist nicht mehr derselbe. Nichts wurde gelöscht. | Scanne neu. |
| `user_state_unavailable` | Der Wiedergabestatus eines Benutzers ist nicht lesbar, und „Angefangene Titel schützen“ ist an. Nichts wurde gelöscht. | Prüfe die Plex-Benutzer und versuche es später erneut. |
| `no_media_files` | Plex meldet für den Titel keine Dateien. | Aktualisiere die Bibliothek in Plex. |

Titel, die die Regeln nicht mehr erfüllen, werden mit einem dieser Gründe **übersprungen**: `gone` (nicht mehr vorhanden), `keep_label`, `whitelisted`, `library_excluded`, `watchlist`, `watchlist_unavailable`, `in_progress`, `recently_watched`, `not_seen_by_all`, `no_users`. Das ist kein Fehler, sondern gewollt. Die Meldung am Eintrag nennt den Grund auf Deutsch.

### Hinweise zu Scan, Plex-Benutzern, Discord und Updates

Diese Meldungen sind keine Fehler im engeren Sinn. Die App zeigt sie in deiner Sprache. Der Code hilft, wenn du Hilfe suchst.

| Code | Bedeutung | Was du tun kannst |
|---|---|---|
| `plex_tv_unreachable`, `plex_tv_timeout`, `plex_tv_unauthorized`, `plex_tv_http_error`, `plex_tv_bad_response`, `plex_tv_empty_response`, `plex_tv_no_switch_token`, `plex_tv_invalid_machine_id` | plex.tv antwortet nicht, lehnt die Anmeldung ab oder liefert etwas Unbrauchbares. Der Scan bleibt gültig, aber Angaben von plex.tv fehlen. | Prüfe die Internetverbindung der App und das Plex-Token. Versuche es später erneut. |
| `plex_owner_unresolved`, `plex_tv_users_unavailable` | Das Besitzerkonto oder die Benutzerliste kommt nicht von plex.tv. Konto 1 gilt als Besitzer, die Art der Konten (Home, Geteilt) bleibt unbekannt. | Wie oben. Danach im Reiter Plex-Benutzer **Von Plex neu laden**. |
| `users_history_only`, `users_history_only_enable_setting` | Für einige Benutzer sind nur abgeschlossene Wiedergaben aus dem Verlauf bekannt. Angefangene Titel dieser Benutzer sieht die App nicht. | Schalte **Eigenen Wiedergabestatus pro Benutzer lesen (plex.tv)** unter Prüfregeln ein. |
| `user_state_unreadable` mit einer Ursache: `plex_user_no_tv_account`, `plex_user_no_share_token`, `plex_shares_unreadable`, `server_id_missing`, `stored_pin_unreadable`, `home_pin_required`, `home_pin_rejected`, `home_pin_demanded`, `home_no_server_access` | Der eigene Wiedergabestatus eines Plex-Benutzers lässt sich nicht lesen. Die App nutzt für ihn nur den Verlauf. Die Ursache steht in seiner Zeile im Reiter Plex-Benutzer. | Bei den PIN-Codes trägst du die PIN ein oder prüfst sie. Sonst prüfe in Plex, ob die Freigabe noch besteht, und lade die Liste neu. |
| `watchlist_private`, `watchlist_no_plex_account`, `watchlist_unreadable`, `plex_tv_watchlist_error` | Die Merkliste eines Benutzers ist privat, nicht zuordenbar oder nicht lesbar. Ist sie nicht lesbar, bleiben alle Einträge geschützt. | Bitte den Benutzer, die Merkliste freizugeben, oder schalte **Merklisten schützen** aus. |
| `labels_unreadable` | Die Labels einiger Einträge ließen sich nicht lesen. Diese Einträge wurden zur Sicherheit nicht aufgenommen. | Prüfe die Plex-Verbindung und scanne erneut. |
| `files_not_mapped`, `no_plex_guid` | Warnungen an einem Kandidaten: Dateien ohne passende Pfad-Zuordnung (Löschen über das Dateisystem würde abgelehnt) oder ein Titel ohne Plex-GUID (der Merklisten-Schutz erkennt ihn nicht). | Ergänze das Pfad-Mapping. Den zweiten Fall kannst du nur in Plex beheben (neuere Metadaten laden). |
| `discord_webhook_invalid`, `discord_http_error`, `discord_timeout`, `discord_unreachable` | Die Discord-Nachricht kam nicht an (Ursache des Codes `discord_webhook_failed`). | Prüfe die Webhook-URL und die Internetverbindung. |
| `update_github_http_error`, `update_github_timeout`, `update_github_bad_response`, `update_github_unreachable` | Die Update-Suche bei GitHub ist gerade nicht möglich. | Versuche es später erneut. |

### Anmeldung und Konto

| Code | Bedeutung | Was du tun kannst |
|---|---|---|
| `invalid_credentials` | Benutzername oder Passwort stimmt nicht. Die App nennt den Grund absichtlich nicht genauer. | Versuche es erneut. |
| `invalid_two_factor_code` | Der Zwei-Faktor-Code ist falsch oder wurde schon benutzt. | Warte auf den nächsten Code und prüfe die Uhrzeit deines Handys. |
| `invalid_recovery_code` | Der Wiederherstellungscode ist falsch oder schon benutzt. | Probiere einen anderen. |
| `two_factor_session_expired` | Seit der Passworteingabe sind mehr als 5 Minuten vergangen. | Melde dich neu an. |
| `account_locked` | Die Anmeldung für diesen Benutzernamen ist von deinem Netzwerk aus nach 5 Fehlversuchen für 15 Minuten gesperrt. | Warte, melde dich von einem anderen Netzwerk an oder bitte einen Administrator, dein Passwort zurückzusetzen. Bist du der einzige Administrator, starte den Container neu: Das hebt alle Sperren auf. |
| `account_disabled` | Das Konto ist deaktiviert. | Bitte einen Administrator. |
| `invalid_setup_code` | Der Einrichtungscode stimmt nicht. | Lies die Datei `setup-code.txt` erneut. |
| `setup_already_done` | Die Ersteinrichtung ist schon abgeschlossen. | Melde dich mit deinem Konto an. |
| `not_authenticated` | Deine Sitzung ist abgelaufen. | Melde dich neu an. |
| `forbidden` | Deine Rolle erlaubt diese Aktion nicht. | Bitte einen Administrator. |
| `password_change_required`, `two_factor_setup_required` | Du musst zuerst dein Passwort ändern oder Zwei-Faktor einrichten. | Erledige das, danach geht alles andere. |
| `password_too_short`, `password_too_long`, `password_needs_letter`, `password_needs_digit`, `password_equals_user_name`, `password_unchanged`, `invalid_current_password` | Das Passwort erfüllt die Regeln nicht oder das aktuelle Passwort stimmt nicht. | Halte dich an die Regeln aus Kapitel 3. |
| `user_name_taken`, `invalid_user_name`, `user_name_reserved` | Der Benutzername ist vergeben, ungültig oder reserviert („system“). | Wähle einen anderen. |
| `last_admin`, `cannot_demote_self`, `cannot_disable_self`, `cannot_delete_self` | Die Aktion würde dich aussperren oder den letzten Administrator entfernen. | Mache zuerst einen anderen Benutzer zum Administrator. |
| `two_factor_enforced` | Zwei-Faktor ist für alle Pflicht, du kannst ihn nicht ausschalten. | Bitte einen Administrator, die Pflicht aufzuheben. |
| `two_factor_required_for_enforce` | Du kannst die Pflicht erst verlangen, wenn du selbst Zwei-Faktor hast. | Richte ihn zuerst für dich ein. |

### Allgemeine Fehler

| Code | Bedeutung | Was du tun kannst |
|---|---|---|
| `host_not_allowed` | Du rufst die App über einen Namen auf, der nicht erlaubt ist. | Rufe sie per IP-Adresse auf oder trage den Namen in **Allowed hosts** ein. |
| `rate_limited` | Zu viele Anfragen in kurzer Zeit. | Warte etwa eine Minute. |
| `csrf_header_missing`, `invalid_request`, `unsupported_media_type`, `request_too_large` | Die Anfrage war fehlerhaft. Das passiert nur, wenn ein anderes Programm als die Weboberfläche zugreift. | Nutze die Weboberfläche. |
| `invalid_plex_url`, `invalid_plex_token`, `invalid_discord_webhook`, `invalid_public_url`, `invalid_path_mapping`, `invalid_excluded_libraries`, `invalid_inactivity_days`, `invalid_scan_interval`, `invalid_deletion_method`, `invalid_protection_rule`, `invalid_notification_language`, `invalid_pin`, `invalid_role`, `invalid_language`, `invalid_theme` | Ein Wert ist ungültig. Die Oberfläche prüft die Felder schon beim Tippen, daher siehst du das selten. | Korrigiere das Feld. Die Meldung nennt den Grund. |
| `not_found`, `candidate_not_found`, `user_not_found`, `plex_user_not_found`, `whitelist_entry_not_found`, `thumb_not_available` | Den Eintrag gibt es nicht mehr, oder Plex hat kein Vorschaubild geliefert. | Lade die Seite neu. |
| `two_factor_already_enabled`, `two_factor_not_enabled`, `two_factor_setup_missing` | Der Zwei-Faktor-Zustand passt nicht zur Aktion, oder die Einrichtung wurde nicht gestartet. | Starte die Einrichtung unter **Mein Konto** neu. |
| `pin_not_applicable` | Eine PIN gibt es nur für Plex-Home-Benutzer. | Lass das Feld leer. |
| `refresh_superseded`, `reason_too_long` | Die Sitzung wurde gerade in einem anderen Tab erneuert, oder ein Grund ist länger als 200 Zeichen. | Versuche es noch einmal. |
| `session_refresh_failed` | Deine Sitzung konnte im Hintergrund nicht erneuert werden, weil das Netzwerk ausfiel oder der Server vorübergehend nicht antwortete (zu viele Anfragen oder ein Serverfehler). Du bleibst angemeldet, deine Eingaben bleiben erhalten, nur die Aktion selbst hat nicht geklappt. | Warte einen Moment und wiederhole die Aktion. Hilft das nicht, prüfe, ob der Container läuft (siehe Tipp unten). |
| `internal_error` | Ein unerwarteter Fehler in der App. Die **Fehler-ID** steht auch im Container-Log. | Kopiere die Meldung und melde den Fehler. |
| `manual_not_found` | Das Handbuch fehlt in dieser Installation. | Installiere die aktuelle Version. |

> [!TIPP]
> Zeigt die Seite „Backend nicht erreichbar“, läuft der Container nicht oder antwortet nicht. Prüfe in Unraid im Tab **Docker**, ob er gestartet ist, und sieh in sein Log.

---

## 13. Begriffe

| Begriff | Erklärung |
|---|---|
| Administrator | Benutzer der App mit allen Rechten. |
| Betrachter | Benutzer der App, der ansehen und Titel schützen, aber nichts löschen oder einstellen darf. |
| Authenticator-App | Handy-App, die alle 30 Sekunden einen 6-stelligen Code erzeugt. |
| Dry-Run | Probelauf: Die App zeigt nur, was sie löschen würde. |
| Einrichtungscode | Einmaliger Code in der Datei `setup-code.txt`, mit dem der erste Administrator angelegt wird. |
| Home-Benutzer | Mitglied deines Plex-Haushalts. Kann per PIN geschützt sein. |
| Kandidat | Ein Titel, den die Regeln als ungenutzt einstufen. |
| Pfad-Mapping | Übersetzung zwischen den Pfaden, die Plex meldet, und den Pfaden im Container der App. |
| Plex-Benutzer | Konto bei Plex, das deinen Server nutzt (Besitzer, Home oder geteilt). Nicht dasselbe wie ein App-Benutzer. |
| Plex-Token | Geheimer Schlüssel, mit dem die App deinen Plex-Server abfragen darf. |
| Reverse-Proxy | Vorgeschalteter Server, der zum Beispiel HTTPS bereitstellt. |
| Wiederherstellungscode | Einmal verwendbarer Ersatz für den Zwei-Faktor-Code. |
| Whitelist | Die Liste „Nie löschen“. |
| Zwei-Faktor-Schutz (2FA) | Zusätzlicher Code zur Anmeldung neben dem Passwort. |
