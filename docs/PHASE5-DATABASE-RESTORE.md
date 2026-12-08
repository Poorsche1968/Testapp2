# Phase 5: PostgreSQL-Wiederherstellung

Migration `014_fleet_management.sql` erweitert das bestehende Schema additiv. Sie löscht oder überschreibt keine Fahrzeug-, Fahrt-, Schadens- oder Arbeitszeitdatensätze. Die Migration wird beim regulären Initialisieren in einer Datenbanktransaktion ausgeführt.

## Vor einer betrieblichen Migration

1. Schreibzugriffe für das Wartungsfenster organisatorisch anhalten.
2. Einen konsistenten PostgreSQL-Backup-Snapshot mit dem betrieblichen Backup-Verfahren erstellen und dessen Prüfsumme sowie Ablageort protokollieren.
3. Den Snapshot in eine separate, isolierte Datenbank zurückspielen.
4. Die Anwendung auf diese Testdatenbank konfigurieren, Migration und Abnahmetests ausführen und die bestehenden Arbeitszeit-, Fahrzeug- und Upload-Daten prüfen.
5. Erst nach betrieblicher Freigabe das reguläre Deployment-Fenster beginnen. Diese Phase hat keine produktive Unternehmensdatenbank verändert.

## Wiederherstellung

Es gibt absichtlich kein destruktives Down-SQL: ein Zurückrollen durch Löschen der Phase-5-Spalten oder Tabellen könnte zwischenzeitlich entstandene Wartungs-, Dokumenten- oder Korrekturdaten vernichten.

Falls ein betriebliches Problem auftritt:

1. Schreibzugriffe stoppen und den betroffenen Anwendungsstand nicht weiter initialisieren.
2. Eine neue PostgreSQL-Datenbank aus dem geprüften Vor-Migrations-Backup wiederherstellen. Die betroffene Datenbank nicht mit einem selbst zusammengestellten `DROP COLUMN`/`DROP TABLE`-Skript bereinigen.
3. In der wiederhergestellten Datenbank Konten, Fahrzeuge, Fahrten, Schadensdaten, Arbeitszeitdaten, Dokumentreferenzen und Datenbankmigrationen prüfen.
4. Den Dateispeicher aus demselben Wiederherstellungszeitpunkt wiederherstellen; Datenbankreferenzen allein stellen Upload-Dateien nicht wieder her.
5. Die Anwendung erst nach Prüfung und betrieblicher Freigabe auf die wiederhergestellte Datenbank und den passenden Dateispeicher umstellen.

Bei einem Rücksprung müssen Daten, die nach dem Snapshot geschrieben wurden, separat gesichert und fachlich abgeglichen werden. Die Phase-5-Migration wurde nur in der isolierten PostgreSQL-Testdatenbank validiert; ein produktiver Restore oder ein Rollback wurde nicht ausgeführt.
