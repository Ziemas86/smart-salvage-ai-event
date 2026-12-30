# Smart Salvage · Handshake-Simulation

Das statische Dashboard enthält zwei abgeschlossene Testläufe, das Replay, die Agentenübergaben und die Qualitätskontrollen. Die [Auswertung](auswertung.html) dokumentiert Ergebnisse und offene Befunde. Veranstaltung, Teilnehmende, Anmeldungen und Kosten sind simuliert.

## Lokal ansehen

Im Repository-Ordner `python -m http.server 8000` starten und [das Dashboard](http://localhost:8000/?run=team#night) öffnen.

## GitHub Pages nach Freigabe

1. Ein separates öffentliches Repository für diese Präsentation anlegen, zum Beispiel `handshake-smart-salvage-demo`.
2. Ausschließlich den Inhalt dieses Ordners einschließlich `.nojekyll` als Repository-Wurzel auf den Branch `main` übernehmen.
3. Unter **Settings → Pages → Build and deployment** die Option **Deploy from a branch** wählen. Als Quelle `main` und `/(root)` speichern.
4. Über die von Pages angezeigte URL Dashboard, beide Replays und Auswertung prüfen. Das [Vorschaubild](preview.png) misst 1800 × 1200 Pixel.

[GitHub Pages: Veröffentlichungsquelle konfigurieren](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
