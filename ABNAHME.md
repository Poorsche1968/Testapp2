# Abnahme · Werkraum Fahrtenbuch

## Tatsächlich ausgeführt

| Bereich | Ergebnis |
| --- | --- |
| Desktopbrowser | Admin-Übersicht und einklappbare Seitenleiste geprüft. |
| Teamansicht im Browser | Bei 390 Pixeln Breite Bus 03 über `980` übernommen. Bus 07 erschien als zweiter Treffer. Die Fahrt für `2026-0148` mit 05:00–10:00 Uhr gespeichert und den Bus mit drei Demo-Fotos zurückgegeben. Zusammenfassung 65 km, der Bus wieder verfügbar, der Fehlbestand und der offene Schaden weiterhin sichtbar. |
| Stempelzeiten | Aktuelle Berliner Ortszeit im Formular kontrolliert. Eine manuell eingetragene Einstempelzeit gespeichert, Seite neu geladen, offene Fahrt wiedergefunden und ausgestempelt. PostgreSQL prüft außerdem die Reihenfolge von Übernahme, Fahrten und Rückgabe. |
| QR-Code | Vom Admin erzeugtes PNG decodiert und mit der Fahrzeugadresse verglichen. Diese Adresse im Browser ausgeloggt geöffnet. Nach Anmeldung mit dem Team-Testkonto landete die App bei Bus 03 mit seinem aktuellen Zustand. |
| Profil und Gestaltung | In der mobilen Leiste Einstellungen geöffnet und Abmeldung geprüft. Vorlagen aus dem vorhandenen Werkraum-Dashboard übernommen. Eigene Farben für Hell und Dunkel getrennt gespeichert und im Browser umgeschaltet. Kontokarte und mobile Kopfleiste wechseln bei der Palettenwahl sofort mit und folgen den eigenen Farben für Kacheln und Kopfleiste. Anmeldung und derselbe gespeicherte Zustand in einem zweiten PostgreSQL-Login sowie nach Neustart geprüft. |
| Soll und Ist | Bus 07 ohne Soll-Liste geöffnet. Bei Ist 2 und vorgeschlagenem Soll 5 zeigte der Browser „3 Stk. nachlegen“. In PostgreSQL geprüft, dass die Menge und der Vorschlag separat gespeichert werden und das Büro den Vorschlag bestätigen kann. |
| Konkurrierende Übernahmeanfragen | Zwei verschiedene Konten gleichzeitig auf Bus 03 angesetzt. Eine Übernahme gespeichert, die andere mit Konflikt abgewiesen. Wiederholte Übernahme, Rückgabe und Upload mit derselben Anfragenkennung erzeugten keine Duplikate. |
| Fahrten und Kilometer | Zwei Fahrten in derselben Übernahme. Rückgabe bei laufender Fahrt gesperrt. 48.210 bis 48.275 ergaben 65 km. Übernahme ohne Tachofoto und Rückgabe mit optionalem Tachofoto geprüft. Niedrigen Kilometerstand blockiert, Büroentscheidung erfasst und Übernahme danach wiederholt. Korrekturprotokoll für Fahrtzeit und Kilometer geprüft. |
| Upload und Rechte | Einen Dateispeicherfehler durch vorübergehend fehlenden Schreibpfad provoziert. Dasselbe Bild danach mit derselben Kennung erfolgreich hochgeladen. Fremde Fahrten, fremdes Tachofoto, frühere Rückgabefotos und Fotos gesperrter Fahrzeuge für das Teamkonto nicht zugänglich. Offener Schaden und letzter freigegebener Rückgabezustand für das berechtigte Folge-Konto sichtbar. |
| Logo und Neustart | Transparente neutrale PNG hochgeladen, gespeichert und mit anderem angemeldeten Konto abgerufen. Bytegleiche Logo- und Fotodateien, Profile und Fahrdaten nach Neustart von Node und PostgreSQL abgerufen. Logo entfernt und Abruf danach gesperrt. |
| Compose und Paket | Test- und Firmenkonfiguration mit der offiziellen Standalone-Compose-CLI validiert. Git-Vormerkung und ZIP anhand eines neutralen Probe-Uploads, einer Probe-`.env` und eines Dummy-Dumps geprüft. Die Dockerignore-Regeln sind als Allowlist angelegt. |
| Begleitende Produktvorschau | Statische Stageshow-Vorschau mit der gespeicherten 65-km-Rückgabe im Desktop- und Handyformat im Browser begutachtet. |
| Handy-Navigation und Woche | Vier Einträge in der unteren Leiste kontrolliert. Fahrten, Material und Schäden über Fahrzeuge geöffnet, Filter aus den Fahrzeugdetails bei 320 Pixeln geprüft, Desktop-Seitenleiste kontrolliert. Wochenwechsel im Browser und kontogetrennte Wochenabfrage in PostgreSQL geprüft. Automatische Stempelvorgänge, Mitternacht und Berliner Sommerzeit in Tests abgedeckt. |
| Automatische Pause | Kontoeinstellungen und geplanten Termin im mobilen Browser geprüft. PostgreSQL-Test für ausgeschalteten Standard, Eingabegrenzen, manuelle Pause, Ausschalten und Nachtragen von Beginn und Ende beim Serverstart bestanden. |
| Arbeitszeit | Kommen im Außendienst, Pause, Wechsel ins Büro und Gehen im mobilen Browser geprüft. PostgreSQL-Test für ungültige Zustandswechsel, paralleles Einstempeln, getrennte Kontoansichten und Speicherung nach Serverneustart bestanden. |
| Passwörter | Mobile Kontokarte bei 320 und 390 Pixeln geprüft. Der Name hat seine eigene Zeile. „Passwort setzen“ und das Bestätigungsfeld in der Kontoverwaltung geprüft. PostgreSQL-API mit fiktiven Konten getestet: Admin-Zurücksetzen, eigenes Passwort ändern, altes Passwort und fremder Zugriff abgewiesen, vorherige Sitzungen beendet. |
| Logofarben | Ein neutrales transparentes Testlogo in der Handy-Demo geladen. Die transparente Darstellung wurde im mobilen Browser mit Graphit geprüft. Die Berechnung verwendet für alle fünf Farbvorlagen und eigene Hintergründe ausschließlich Schwarz oder Weiß. Das wurde separat getestet. Original-PNG im API-Test bytegleich abgerufen. |

Der Datenbanktest lief mit einer portablen PostgreSQL-19-Instanz unter Windows. Die Docker-Konfiguration verwendet PostgreSQL 17. Der Integrationstest liegt in `tests/integration.test.mjs` und startet eine eigene App auf Port 18880. Er benötigt über `WERKRAUM_TEST_DATABASE_URL` eine **leere, entbehrliche Testdatenbank**. Setze `WERKRAUM_TEST_SCRATCH` auf einen existierenden temporären Ordner. Ohne Testdatenbank überspringt `npm test` den Integrationstest.

## Offen für die Abnahme im Firmennetz

- Tatsächlichen Docker-Image-Build, Start mit Docker Desktop und Prüfung des resultierenden Images durchführen. Docker Engine war hier nicht verfügbar. Die Compose-Dateien wurden unabhängig davon validiert.
- Mit einem echten iPhone und Android-Gerät die Kamera, den Scan eines gedruckten Fahrzeugcodes, die Fotoauswahl und die Installation auf dem Home-Bildschirm prüfen. Der QR-Einstieg per URL samt Login wurde am PC geprüft.
- HTTPS mit Firmenzertifikat, VPN-Zugriff sowie einen vollständigen Backup-Restore im Zielbetrieb prüfen. Die Einrichtung und Befehle stehen in der README.

Es wurden ausschließlich fiktive Konten, neutrale Beispielbilder und ein generiertes neutrales Testlogo verwendet. Aus der Werkraum-Vorlage wurden die Farbwerte und Bedienmuster benutzt.
