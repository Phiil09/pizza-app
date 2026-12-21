# Impasto in den App Store und Google Play bringen – Checkliste

Stand: Dezember 2026. Die App ist eine Web-App (PWA). Für die Stores wird sie in eine App-Hülle gepackt. Regeln und Preise der Stores ändern sich, prüfe sie vor dem Start auf den offiziellen Seiten.

## Schon erledigt
- [x] Keine Konten, keine Werbung, kein Tracking, keine Datenübertragung an Dritte
- [x] Schriften lokal eingebunden (keine Verbindung zu Google Fonts mehr)
- [x] Seite „Info & Rechtliches“ (`rechtliches.html`) mit Haftungsausschluss, Datenschutz, Lizenzen, verlinkt im App-Fuß
- [x] Offline-Betrieb (Service Worker), Manifest, Icons (192, 512, Apple-Touch-Icon)
- [x] Hinweise zu Hitze, Hackfleisch, rohem Teig und Allergenen

## Vor der Veröffentlichung selbst erledigen
- [x] **Anbieterdaten** in `rechtliches.html` eingetragen (Philipp Kunz, Wiesau). Beachte: Die Privatadresse ist damit öffentlich sichtbar. Wer geschäftsmäßig handelt (auch bei Verkauf oder Werbung), braucht ein vollständiges Impressum nach § 5 DDG. Lass das bei Zweifeln rechtlich prüfen.
- [ ] **Datenschutz-URL**: Die Stores verlangen eine öffentlich erreichbare Adresse. Sie lautet nach dem Hochladen: `https://phiil09.github.io/pizza-app/rechtliches.html`
- [ ] **Entwicklerkonten**: Apple Developer Program (ca. 99 USD pro Jahr), Google Play Console (einmalig ca. 25 USD). Neue Privatkonten bei Google Play müssen vor der Veröffentlichung oft eine Testphase mit mehreren Testern durchlaufen.
- [ ] **Markenprüfung**: Name „Impasto“ auf Markenregistern (DPMA, EUIPO) und in den Stores suchen, ob er schon vergeben ist.
- [ ] **Rezeptinhalte**: Die Rezepte stützen sich auf veröffentlichte Rezepte (u. a. Teichners Pizza Palace, Ooni, Gozney). Die Zusammensetzung ist eigene Arbeit, trotzdem prüfen, ob du die Quellen so nennen willst und darfst. Bei kommerzieller Nutzung im Zweifel die Urheber fragen.
- [ ] **Store-Texte**: Beschreibung, Screenshots (iPhone und Android), Kategorie (Essen & Trinken), Altersfreigabe (Fragebogen, hier voraussichtlich 4+ bzw. „Jeder“).
- [ ] **Datenschutzangaben in den Stores**: Apple „App Privacy“ und Google „Data safety“: angeben, dass keine Daten erhoben werden.

## Technischer Weg zur App-Hülle
1. **Google Play**: Mit PWABuilder (pwabuilder.com) oder Bubblewrap aus der Web-App ein Android-Paket (TWA) erzeugen. Dafür muss die Seite über HTTPS erreichbar sein (ist sie) und eine Verknüpfungsdatei (`assetlinks.json`) bereitstellen.
2. **Apple App Store**: Mit Capacitor (capacitorjs.com) die Web-App in ein iOS-Projekt packen und mit Xcode auf einem Mac signieren und hochladen. Apple prüft, ob die App „mehr als eine Website“ ist. Der Offline-Betrieb, Timer, Kalenderexport und Bildschirm-wach-Funktion helfen dabei. Es empfiehlt sich, native Extras zu ergänzen (zum Beispiel echte Benachrichtigungen für Timer).
3. **Timer im Hintergrund**: In der Web-Version können Timer nur bei geöffneter App klingeln. Für die Stores wären lokale Benachrichtigungen (Capacitor-Plugin) sinnvoll.
4. Version und Cache-Nummer (`sw.js`) bei jedem Update erhöhen.

## Worauf Prüfer häufig achten
- Die App muss ohne Anmeldung vollständig nutzbar sein (ist sie).
- Datenschutzerklärung, Kontakt und Altersfreigabe müssen stimmen.
- Keine irreführenden Gesundheits- oder Medizinversprechen (die App macht keine).
- Keine Verweise auf Inhalte, die nicht mehr existieren.

## Hinweis
Das ist eine technische Vorbereitung und keine Rechtsberatung. Vor der Veröffentlichung Impressum, Datenschutz und Markenfragen am besten von einer fachkundigen Person prüfen lassen.
