# Mein Blutdruck

Private, werbefreie Blutdruck-App als installierbare Web-App (PWA) für das iPhone.

## Was die App kann (Version 1.1)
- Messung erfassen, einzeln oder als Messserie (Mittelwert wird gespeichert)
- Ampel-Einschätzung je Messung (grün, gelb, rot, blau) mit Typ und Grad, z. B. „Isolierte diastolische Hypertonie Grad 1“. Grenzen für Heimmessung nach ESC 2024, Grade nach ESH 2023
- Verlauf als Diagramm, 7-Tage-Protokoll, Anteil im Ziel
- Arztbericht als PDF (Drucken > Als PDF sichern)
- Import der CSV aus der bisherigen App, Export als CSV
- PIN-Sperre, alle Daten verschlüsselt im Gerät (AES-GCM 256, Schlüssel aus PIN)
- Backup als passwortverschlüsselte Datei über das Teilen-Menü (z. B. in die Google-Drive-App)

## Grenzen als PWA auf iOS
Kein Apple Health, kein Bluetooth, kein Widget. Kein Face ID in Version 1, nur PIN.
Wichtig: Daten liegen nur im Safari-Speicher dieser Web-App. Regelmäßig Backup machen.

## Entwicklung
Kein Build-Schritt, reines HTML/CSS/JavaScript.
- `npm test` startet die Unit-Tests
- `npm start` startet einen lokalen Server

## Installation auf dem iPhone
Seite in Safari öffnen, Teilen-Symbol, "Zum Home-Bildschirm".
