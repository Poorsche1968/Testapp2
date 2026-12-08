# Phase 6: Materialverwaltung – Migration und Wiederherstellung

## Migration 016

`016_material_management_quality.sql` ergänzt das vorhandene Schema transaktional. Sie legt Materialkategorien an, übernimmt vorhandene Kategorien aus `material_catalog`, verknüpft Materialstammdaten mit Kategorien und ergänzt optionale Artikelnummern, Beschreibungen, Bilder und Aktivkennzeichen. Bestandsereignisse erhalten Vorher-Snapshots, Notizen und eine Herkunftsangabe. Materialbewegungen unterscheiden dokumentierten Verbrauch von sonstigen Entnahmen. Ein eindeutiger Index verhindert doppelte aktive Fahrzeugzuordnungen desselben Materialstamms.

Die Migration löscht keine vorhandenen Fahrzeuge, Soll- oder Ist-Bestände, Fahrten, Arbeitszeitdaten oder historischen Materialereignisse. Bewegungs- und Bestandsereignisse sind nach dem Schreiben unveränderlich. Es gibt absichtlich kein destruktives Down-SQL; ein manuelles Entfernen der Tabellen, Spalten oder Trigger könnte historische Daten vernichten.

## Vor einem betrieblichen Update

1. Schreibzugriffe während des Wartungsfensters anhalten.
2. PostgreSQL-Datenbank und geschütztes Upload-Volume zum selben Zeitpunkt sichern; Ablageort und Prüfsummen dokumentieren.
3. Die Sicherung in eine neue, getrennte Datenbank und ein getrenntes Upload-Volume zurückspielen.
4. Die Anwendung ausschließlich gegen diese isolierte Kopie starten. Migration 016 wird beim Initialisieren in einer Transaktion angewendet.
5. Bestehende Fahrzeugbestände, Kategorien, Upload-Zugriffe und Rollen prüfen; danach die vollständigen Tests gegen eine eigens angelegte Testdatenbank ausführen.
6. Erst nach fachlicher Prüfung und betrieblicher Freigabe den vorgesehenen Updateablauf beginnen.

Für automatisierte Tests muss `WERKRAUM_TEST_DATABASE_URL` ausschließlich auf eine isolierte Testdatenbank zeigen, zum Beispiel:

```powershell
$env:WERKRAUM_TEST_DATABASE_URL = 'postgres://testuser@127.0.0.1:55432/werkraum_phase6_test'
npm test
Remove-Item Env:WERKRAUM_TEST_DATABASE_URL
```

Die Testdatenbank muss entbehrliche, fiktive Daten enthalten. Keine produktive Unternehmensdatenbank als Testziel verwenden.

## Wiederherstellung

Ein Rücksprung erfolgt durch Wiederherstellung eines geprüften Vor-Migrations-Backups in eine neue Datenbank zusammen mit dem passenden Upload-Stand. Kein manuelles `DROP TABLE`, `DROP COLUMN` oder Entfernen der Unveränderlichkeitstrigger gegen die migrierte Datenbank verwenden.

1. Schreibzugriffe stoppen und aktuelle Datenbank sowie Uploads sichern.
2. Neue, separate PostgreSQL-Datenbank und getrenntes Upload-Volume bereitstellen.
3. Vor-Migrations-Datenbanksicherung und Upload-Sicherung in diese neue Umgebung wiederherstellen.
4. Anwendungsversion und Konfiguration auf den passenden Stand setzen und die wiederhergestellte Umgebung prüfen.
5. Konten, Fahrzeugdaten, Materialbestände, Historie, Arbeitszeitdaten, Berichtsausgaben und geschützte Dokumentzugriffe überprüfen, bevor Datenverkehr umgeschaltet wird.
6. Nach dem Sicherungszeitpunkt erfasste Vorgänge separat sichern und fachlich abgleichen, bevor sie übernommen werden.

Phase 6 wurde nur mit einer isolierten lokalen PostgreSQL-Testumgebung validiert. Eine produktive Migration, ein produktiver Restore und eine Veröffentlichung wurden nicht ausgeführt.
