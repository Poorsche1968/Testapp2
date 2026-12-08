# Zeiterfassung · Fahrtenbuch

Interne Web-App für Fahrzeugübergaben, Fahrten, Material und Schäden. Die Demo und der Firmenbetrieb nutzen dieselbe Oberfläche. Der Firmenbetrieb speichert Einträge in PostgreSQL und Bilder in einem privaten Upload-Volume.

## Demo öffnen

Die separat gelieferte **Werkraum-Demo.html** lässt sich direkt im Browser öffnen. **Handy-Vorschau.html** öffnet dieselbe Teamansicht in Smartphone-Breite. Beide Dateien nebeneinander ablegen. Der Demo-Datensatz liegt im jeweiligen Browser. Über **Admin → Einstellungen → Erscheinungsbild → Demo zurücksetzen** lässt sich der fiktive Ausgangsstand wiederherstellen.

Beim Start erscheint die Anmeldung. Über **Demo-Team einsetzen** oder **Demo-Admin einsetzen** füllst du die Felder mit einem Beispielkonto und dem fiktiven Passwort aus. Mit **E-Mail merken** wird nach erfolgreicher Anmeldung nur die Adresse für den nächsten Besuch gespeichert. Der Firmen-Login unterstützt das automatische Ausfüllen durch den Passwortmanager des Browsers.

Optional mit Node.js 22 oder neuer aus diesem Projektordner:

```powershell
node demo.mjs
```

Adresse [http://localhost:4173](http://localhost:4173/). Der lokale Demo-Server lauscht nur an 127.0.0.1. Die druckbaren Demo-QR-Codes zeigen auf diese Adresse. Auf einem Handy im Firmennetz ist stattdessen der QR-Code aus dem Firmenbetrieb maßgeblich.

**Beispielablauf**

1. **Kennzeichen eingeben**, nach `980` suchen und bei **Bus 03 · GÖ-DE 980** die Details öffnen. Bus 07 erscheint ebenfalls.
2. **Bus übernehmen**, `48210` eintippen und bestätigen. Für den festen Beispieldurchlauf zuvor **Beispielzeit übernehmen** antippen.
3. **Fahrt starten**, optional `2026-0148` auswählen und einstempeln. Für 05:00 Uhr **Beispielzeit übernehmen** antippen.
4. **Fahrt beenden** und ausstempeln. Die Beispielzeit 10:00 Uhr ergibt 5 Stunden.
5. **Bus zurückgeben**, `48275` eintragen, **Alle Pflichtfotos als Beispiel verwenden** wählen und bestätigen. Für den festen Beispieldurchlauf auch bei der Rückgabe die Beispielzeit wählen. Die Zusammenfassung zeigt 65 km. Bei den Fluchtstäben fehlen weiterhin drei Stück.

Bei **Bus übernehmen**, **Bus zurückgeben** und **Bestandsaufnahme** zeigt der Assistent jeweils eine Frage oder eine Materialposition. Mit **Zurück** bleiben die Antworten erhalten. Auf der Kontrollseite lässt sich jede Angabe direkt bearbeiten. Erst die abschließende Bestätigung speichert den Vorgang. Fotos werden wie bisher bereits bei der Auswahl hochgeladen. Der Entwurf bleibt im geöffneten Reiter und wird nach einem vollständigen Neuladen verworfen.

Beim Antippen von Start und Ende werden zwei Zeitpunkte erfasst. Beim Öffnen des Formulars ist die Berliner Ortszeit bereits eingetragen und lässt sich ändern. Solange sie nicht geändert ist, gilt beim Speichern die aktuelle Serverzeit. Die App braucht zwischen den Stempelvorgängen keine Stoppuhr und keine Standorterfassung. Wird die App geschlossen, steht die offene Fahrt beim nächsten Öffnen wieder bereit. Die Zeit zwischen Ein- und Ausstempeln zählt zur Fahrt.

Am Desktop öffnet das Profil unten in der Seitenleiste den Zugriff auf Konto und Erscheinungsbild. Auf dem Handy findest du das Profil in der Kopfleiste und unter **Einstellungen**. Schema und Farbpaletten sind pro Konto gespeichert. Die Breite der Seitenleiste und die bevorzugte Fahrzeugansicht merkt sich der Browser pro Konto. Das Firmenlogo verwalten Admins unter **Einstellungen → Erscheinungsbild**.

## Arbeitszeit, Farben und Passwörter

Auf dem Handy führt die untere Leiste zu **Übersicht**, **Fahrzeuge**, **Arbeitszeit** und **Einstellungen**. Unter **Fahrzeuge** gibt es **Fahrten**, **Material** und **Schäden** für die berechtigte Flotte. Wenn bereits ein Fahrzeug geöffnet ist, starten diese Bereiche mit diesem Fahrzeug.

Unter **Arbeitszeit → Kalender** wechselst du zwischen Woche, Monat und Jahr. Die Woche läuft von Montag bis Sonntag. Öffne einen Tag für Schichtdaten, Ereignisse und Korrekturanträge. Die Arbeitszeit-Karte in der Übersicht bietet einen Direkteinstieg in die Woche.

Für **Kommen** zunächst **Büro** oder **Außendienst** wählen. Während der Schicht kannst du den Arbeitsort wechseln und mehrere Pausen erfassen. **Gehen** öffnet die Zusammenfassung. Nach der Bestätigung wird gleichzeitig eine laufende Pause beendet. Eine Fahrt oder Fahrzeugübernahme bleibt bestehen. Die App verwendet Serverzeit und teilt Stunden nach Berliner Kalendertagen. Bruttoanwesenheit, manuell erfasste Pause, automatisch geplante Pause und Nettoarbeitszeit sind getrennt nachvollziehbar.

Im **Stundenkonto** erscheint ein vorläufiger Saldo aus den abgeschlossenen Tagen mit tatsächlichen Einträgen und gültigem Sollmodell. Ein leerer Tag erzeugt keinen Minuswert. Feiertagsgutschriften, Abwesenheiten und Überträge sind in diesem Stand nicht verrechnet. Die Umsetzung erzeugt keine Freigabe von Überstunden. Unter **Arbeitsaufträge** pflegt das Büro Aufträge, Zuweisungen, Status und optionale Planwerte; Mitarbeitende dokumentieren dazu Tätigkeiten mit Stunden und Minuten. Der Server begrenzt diese Zuordnungen auf die bestätigte Nettoarbeitszeit. Tätigkeitsbuchungen, Zeitkorrekturen und Monatsabschlüsse teilen eine transaktionale Mitarbeitersperre; parallele Buchungen über verschiedene Aufträge werden daher mit demselben bestätigten Tagesstand geprüft. Nachträgliche Zeitkorrekturen können eine sichtbare Überzuordnung erzeugen, ohne Tätigkeiten still zu kürzen. Freigegebene sonstige Tätigkeiten lassen sich ebenfalls erfassen. Unter **Berichte** stehen getrennte und kombinierte PDF-Nachweise, Arbeitszeit- und Tätigkeits-CSV sowie eine Druckansicht bereit. Die PDFs zeigen Tageszuordnung und unverplante Nettozeit, Zeitraum-Soll, bis zum Vortag fällige Sollzeit und einen ausdrücklich vorläufigen Saldo aus vollständigen Tagen. Unvollständige Zeiträume werden gekennzeichnet; fehlende oder offene Tage erzeugen keine Minusstunden. Ein eingerichtetes transparentes PNG-Firmenlogo wird in den PDF-Kopf eingebettet. Monatszeiträume können mit Begründung gesperrt und vom Büro wieder geöffnet werden. Mitarbeitende sehen ihre eigenen Daten. Admins können mehrere Konten auswählen und sehen unter **Mitarbeiter** eine gefilterte Teamübersicht.

Admins legen unter **Arbeitszeit → Modelle & Regeln** das Soll in Minuten je Wochentag und Wirksamkeitsdatum fest. **Korrekturen** führen über einen Antrag und eine Entscheidung. Genehmigte Zeitänderungen überlagern das Original in der Anzeige. Ein fehlender Einzelstempel kann nachgetragen werden, wenn die resultierende Ereignisfolge gültig ist. Das **Protokoll** zeigt die letzten 250 Änderungen. Phase 4.1 bringt ein konfigurierbares deutsches Standardprofil für gesetzliche Arbeitszeithinweise mit; es ist keine Bescheinigung vollständiger Rechtskonformität. Prüft vor dem Firmeneinsatz konkrete Sollmodelle, Pausenplanungen und Warnwerte, Sonderregelungen sowie Aufbewahrungs- und Löschfristen. Die rechtliche Prüfung bleibt Aufgabe des Arbeitgebers.

Unter **Einstellungen → Arbeitszeit → Pauseneinstellungen** kannst du die automatische Pause einschalten, den Abstand ab **Kommen** und die Dauer in Minuten festlegen. Die Automatik ist anfangs ausgeschaltet. Neue Zeiten gelten ab dem nächsten Kommen. Wenn du vorher manuell Pause machst, ausstempelst oder die Automatik ausschaltest, entfällt der noch ausstehende Pausenbeginn. Ein bereits automatisch begonnener Pauseneintrag endet zur geplanten Zeit oder wenn du ihn manuell beendest bzw. ausstempelst. Automatische Stempelvorgänge sind im Verlauf gekennzeichnet. Die PostgreSQL-App verarbeitet fällige Termine auch ohne geöffnete Browserseite und holt fällige Einträge nach einem Neustart mit der geplanten Uhrzeit nach. Die Offline-Demo holt sie beim erneuten Öffnen nach.

### Update auf Phase 4.1

1. Vor dem Update Datenbank und Uploads wie unten beschrieben sichern. Den Wiederherstellungstest in einem getrennten Stack ausführen.
2. Schreibzugriffe für das Update schließen und Phase 4.1 zunächst mit einer Kopie der bisherigen Daten starten. Die App führt `011_work_orders_activities.sql`, `012_organization_name.sql` und `013_nullable_audit_subject.sql` beim Start transaktional nach den vorherigen Migrationen aus. Die Migrationen ergänzen Aufträge, Zuweisungen, Tätigkeiten, Monatssperren und den Firmennamen für Berichte; allgemeine Einstellungen können ohne erfundene UUID im Änderungsprotokoll erfasst werden. Sie löschen keine vorhandenen Zeitstempel. Automatische Pausen aus der früheren Phase bleiben im historischen Verlauf unverändert; ab dem Datenbank-Cutover erzeugte automatische Pausen werden nicht mehr als tatsächliche Pause verrechnet.
3. Nach dem Start Anmeldung mit Admin und Teamkonto, vorhandene Stempel, ein Testmodell, eine genehmigte Korrektur, Tätigkeitserfassung und Exporte im isolierten Stack prüfen. Die PostgreSQL-Abnahme benötigt eine eigene leere Testdatenbank über `WERKRAUM_TEST_DATABASE_URL`. Erst nach Prüfung im Zielsystem die Freigabe für den Firmenbetrieb erteilen.
4. Bei einer Rückkehr zu einer älteren Phase die Sicherung von vor dem Update in einen getrennten Stack zurückspielen und die ältere App-Fassung daran starten. Es gibt keine automatische Rückwärtsmigration. Falls inzwischen neue Vorgänge erfasst wurden, aktuelle Datenbank und Uploads sichern und vor einer Umschaltung fachlich abgleichen.

**Graphit** ist die Standardpalette. **Klassik-Blau** enthält das dunklere Blau aus dem ersten Entwurf. In der Navigation erscheint ein transparentes Firmenlogo auf hellen Flächen schwarz und auf dunklen weiß. Die ursprüngliche PNG bleibt als Vorschau in der Firmenverwaltung sichtbar.

Admins vergeben bei der Kontoanlage ein Startpasswort und können über **Firmen-Einstellungen → Konten → Passwort setzen** ein bestehendes Passwort zurücksetzen. Alle Konten können ihr Passwort über **Mein Konto → Passwort ändern** mit dem aktuellen Passwort ändern. Beim Speichern werden die Sitzungen des betroffenen Kontos beendet. Die Demo zeigt die Formularprüfung mit fiktiven Werten.

## Windows mit Docker Desktop

1. Docker Desktop mit Linux-Containern und WSL 2 starten. Die Installationsvoraussetzungen stehen in der [Windows-Anleitung von Docker](https://docs.docker.com/desktop/setup/install/windows-install/).
2. Das Quellcode-ZIP entpacken. PowerShell im entpackten Ordner `werkraum` öffnen.
3. Die Version prüfen und den isolierten Test starten.

```powershell
docker compose version
docker compose -p werkraum-lokal --env-file .env.local-test.example -f compose.yaml -f compose.test.yaml up --build -d
docker compose -p werkraum-lokal --env-file .env.local-test.example -f compose.yaml -f compose.test.yaml logs -f app
```

4. Sobald **Zeiterfassung bereit** erscheint, [http://localhost:8080](http://localhost:8080/) öffnen. Mit Strg+C endet die Loganzeige. App und Datenbank laufen bis `docker compose … stop` weiter. Die Login-Seite bietet zusätzlich den getrennten Demomodus an.

| Rolle | E-Mail |
| --- | --- |
| Büro | `admin@example.test` |
| Team | `team@example.test` |
| Zweites Testkonto | `test2@example.test` |

Testpasswort für alle drei Konten **`Werkraum-Lokal-2026!`**. Diese Konten werden nur im lokalen Testmodus angelegt. Der Port wird in Compose ausschließlich auf dem lokalen Rechner veröffentlicht. In einem Container ist `localhost` der Container selbst. Auf dem Handy ist `localhost` das Handy. Für ein physisches Handy im Firmennetz ist die HTTPS-Firmenadresse erforderlich.

```powershell
docker compose -p werkraum-lokal --env-file .env.local-test.example -f compose.yaml -f compose.test.yaml stop
docker compose -p werkraum-lokal --env-file .env.local-test.example -f compose.yaml -f compose.test.yaml up -d
```

Compose speichert Datenbank und Uploads in zwei benannten Volumes. `stop` und `down` bewahren sie. `down --volumes` löscht sie. Für einen leeren separaten Test verwende einen anderen Compose-Projektnamen und halte nur einen Stack gleichzeitig auf Port 8080 aktiv. [Docker Compose und PostgreSQL](https://docs.docker.com/guides/postgresql/)

## Firmenserver mit HTTPS

1. Einen internen DNS-Namen festlegen und den Zugriff auf TCP 443 an der Firewall auf das Firmennetz und VPN beschränken. Den Hostport der App auf Loopback und PostgreSQL ohne Portfreigabe belassen. Für einen entfernten PostgreSQL-Dienst den Transport nach dessen TLS-Vorgaben konfigurieren.
2. `.env.example` als `.env` kopieren. `BASE_URL` auf die genaue öffentliche **interne HTTPS-Adresse** setzen. In `DATABASE_URL` den PostgreSQL-Benutzer, das Passwort und die Datenbank passend zu `POSTGRES_*` eintragen. Ein URL-sicheres Zufallspasswort vereinfacht die Eingabe. `UPLOAD_DIR` bleibt ein absoluter Pfad außerhalb der öffentlichen Dateien, standardmäßig `/srv/werkraum-uploads` im Container. Für einen alternativen Pfad sicherstellen, dass der Container-Benutzer `node` im eingebundenen Volume schreiben kann.
3. `APP_MODE=production` und `ENABLE_DEMO=false` verwenden. Ein eigenes Bootstrap-Admin-Konto und ein individuelles Passwort (12–128 Zeichen) setzen. Eine frische Firmendatenbank und eigene Volumes verwenden. Anschließend `docker compose -p werkraum-firma up --build -d` ausführen. Beim Start werden die nummerierten Migrationen in einer Transaktion angewendet. Nach erfolgreicher Ersteinrichtung die Bootstrap-Werte aus `.env` entfernen und den App-Container neu erzeugen.
4. Einen Reverse Proxy auf demselben Host mit dem Firmenzertifikat konfigurieren. Beispiel für Caddy, mit an den Standort angepassten Angaben. Zertifikat und Schlüssel gehören außerhalb des Projektordners. [Caddy TLS](https://caddyserver.com/docs/caddyfile/directives/tls), [Caddy Reverse Proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

```caddyfile
fahrtenbuch.firma.example {
    tls /etc/werkraum/tls/fahrtenbuch.pem /etc/werkraum/tls/fahrtenbuch.key
    reverse_proxy 127.0.0.1:8080
}
```

5. Von einem Gerät im Firmennetz oder VPN Anmeldung, Kamera und QR-Einstieg prüfen. Das Gerät muss der ausstellenden Zertifizierungsstelle vertrauen. Admins legen im Büro die Benutzer und optional deren Fahrzeugfreigaben an. Ein Benutzer mit Zugriff auf die gesamte Flotte sieht deren jeweils letzten Rückgabezustand. Fahrdaten anderer Konten bleiben im Bürobereich.
6. Die QR-Codes nach Festlegung der endgültigen Basis-URL unter **Fahrzeuge → Details → QR-Code drucken** ausgeben.

## Als App oder Verknüpfung öffnen

- **iPhone:** Firmenadresse in Safari öffnen. Im Teilen-Menü **Zum Home-Bildschirm** wählen, **Als Web-App öffnen** aktivieren und **Hinzufügen** antippen. [Apple-Anleitung](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26)
- **Android:** Firmenadresse in Chrome öffnen. Über das Dreipunkt-Menü **Zum Startbildschirm hinzufügen** bzw. **App installieren** wählen.
- **PC:** In Edge oder Chrome die Schaltfläche **App installieren** in der Adressleiste oder den entsprechenden Menüeintrag wählen. Als einfache Windows-Verknüpfung alternativ **Desktop → Neu → Verknüpfung** öffnen und die HTTPS-Adresse als Ziel eintragen. [PWA-Installation im Browser](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)

Speichern und Bildabruf brauchen eine Serververbindung. Bei einer vorübergehenden Störung bleiben Werte und ausgewählte Bilder im geöffneten Formular. Nach einem Bildfehler steht am betroffenen Bild **Erneut hochladen**. Nach einer unklaren Antwort dasselbe Formular unverändert erneut absenden. Der Server erkennt wiederholte Anfragen anhand ihrer Kennung.

## Sicherung und Wiederherstellung


Die Befehle sind für eine POSIX-Shell auf dem Firmenserver. Das Beispiel setzt einen laufenden Stack mit Projektname `werkraum-firma` voraus. Sicherungen gehören auf einen geschützten externen Speicher außerhalb des Quellcodeordners. Für einen konsistenten Stand das Schreibfenster kurz schließen und Datenbank und Uploads zusammen sichern. Die lokale Testkonfiguration sollte eigene Sicherungen verwenden. [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html)

```sh
umask 077
docker compose -p werkraum-firma stop app
docker compose -p werkraum-firma exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > /sicherungen/werkraum.dump
docker compose -p werkraum-firma run --rm --no-deps -T --entrypoint sh app -c 'tar -czf - -C "$UPLOAD_DIR" .' > /sicherungen/werkraum-uploads.tar.gz
docker compose -p werkraum-firma start app
```

Für eine Wiederherstellungsprobe eine separate Compose-Installation mit frischem Datenbank- und Upload-Volume vorbereiten. Im Beispiel ist `werkraum-restore` eine leere Installation und die App bleibt bis zum Ende gestoppt. Erst nach Prüfung von Anmeldung, einem Fahrzeug und beiden Bildarten (Dokumentation und Logo) auf den wiederhergestellten Stack umschalten. [PostgreSQL pg_restore](https://www.postgresql.org/docs/current/app-pgrestore.html)

```sh
docker compose -p werkraum-restore up -d --wait db
docker compose -p werkraum-restore exec -T db sh -c 'pg_restore --exit-on-error --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < /sicherungen/werkraum.dump
docker compose -p werkraum-restore build app
docker compose -p werkraum-restore run --rm --no-deps -T --entrypoint sh app -c 'tar --no-same-owner -xzf - -C "$UPLOAD_DIR"' < /sicherungen/werkraum-uploads.tar.gz
docker compose -p werkraum-restore up -d app
```

## Quellcode und GitHub

Für GitHub Pages liegt die eigenständige Demo in `docs/index.html`. Als Veröffentlichungsquelle dient **Deploy from a branch → main → /docs**. Die Handyansicht liegt unter `Handy-Vorschau.html`. Die Demo verwendet erfundene Daten und speichert Änderungen im Browser. Der Firmenbetrieb mit PostgreSQL bleibt auf dem eigenen Server. [GitHub Pages einrichten](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Mit `node make-demo.mjs --pages` erzeugst du den Pages-Ordner neu. Wenn die öffentliche HTTPS-Adresse feststeht, kannst du nach `npm ci` die Adresse mit abschließendem Schrägstrich als weiteres Argument angeben. Der Generator erstellt dann auch passende druckbare Demo-QR-Codes.

Laufzeitbilder und Logo kommen durch die App ins private Upload-Volume. Der Docker-Build-Kontext erlaubt nur Quellcode und die namentlich aufgeführten neutralen Assets. `.env`, Laufzeitverzeichnisse, Schlüssel und Dumps sind ausgeschlossen. Vor einem Push die Ausgabe von `git status --short` und die vorgemerkten Dateien mit `git diff --cached --name-only` prüfen. Die Konfiguration erwartet Firmenwerte erst zur Laufzeit. Die öffentliche Beispielversion läuft auf [GitHub Pages](https://poorsche1968.github.io/werkraum-fahrtenbuch/).

Technik: Node.js, PostgreSQL, statische PWA-Oberfläche, TLS über Reverse Proxy. Farben und Abstände sind zentral in `public/style.css` konfigurierbar. Persönliche Farben werden zusätzlich je Konto gespeichert. Zeiten werden als `timestamptz` gespeichert und in `Europe/Berlin` angezeigt. Freigaben für niedrige Kilometerstände und Korrekturen erfordern eine dokumentierte Büroentscheidung. Eine freigegebene negative Differenz bleibt am historischen Datensatz erkennbar.

Die durchgeführten und offenen Prüfungen stehen in **ABNAHME.md**.

## Materialverwaltung 2.0 · Phase 6

Am Desktop öffnet **Material** die Materialübersicht. Auf dem Smartphone ist der Bereich jetzt zusätzlich direkt über die untere Hauptnavigation erreichbar. Die Bereiche trennen Materialstammdaten und Kategorien, Fahrzeugbestände, Bewegungen, Bestandsaufnahmen, Fehlbestände und Berichte. Vollbestand, Teilbestand, bestätigter Nullbestand und ungeprüfte Menge bleiben unterscheidbar; eine unbekannte Ist-Menge erzeugt keine berechnete Fehlmenge.

Admins pflegen den zentralen Materialstamm und dessen Kategorien. Mitarbeitende buchen im Rahmen der Fahrzeugfreigabe Entnahmen und Nachfüllungen. Umbuchungen und Bestandskorrekturen bleiben administrative Vorgänge. Bestandsaufnahmen und Bewegungen werden als unveränderliche Ereignisse protokolliert. Die Materialberichte umfassen Bestand, Fehlbestände, Bewegungen, Bestandsaufnahmen und fahrzeugbezogenen Bestand als PDF, CSV und Druckansicht.

Die additive Datenbankänderung `016_material_management_quality.sql` und der Wiederherstellungsweg stehen in [PHASE6-DATABASE-RESTORE.md](docs/PHASE6-DATABASE-RESTORE.md). Für Tests muss `WERKRAUM_TEST_DATABASE_URL` ausschließlich auf eine isolierte Testdatenbank zeigen. Phase 6 wurde gegen PostgreSQL 17 in einer lokalen Testumgebung geprüft; diese Arbeit hat keine produktive Unternehmensdatenbank geändert und keine Webseite veröffentlicht.
