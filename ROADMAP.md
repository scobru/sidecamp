# Sidecamp: Architectural Roadmap

Questo documento delinea la visione a lungo termine per lo sviluppo del client desktop Sidecamp e della CLI.

## Visione & Obiettivi

Sidecamp cerca, scarica e registra musica in una cartella locale. Non si collega a TuneCamp e non condivide file: per la condivisione peer to peer c'è [Spore](https://github.com/scobru/spore).

### Componenti Principali

1. **`apps/sidecamp`**: Applicazione Electron (Desktop Windows, macOS, Linux).
2. **`apps/sidecamp-cli`**: Client da riga di comando per cercare e scaricare senza Electron.

### Aree di Sviluppo

- **Ricerca & Download**: Affidabilità delle sorgenti (Soulseek, torrent, YouTube/yt-dlp, Internet Archive).
- **Registrazione**: Qualità della cattura audio e della divisione automatica delle tracce.
- **Desktop UX**: Interfaccia compatta e minimale ottimizzata per flussi di lavoro desktop.
