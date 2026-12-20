# Arena PVP

Gioco web 3D di combattimento PVP in terza persona, da giocare tra amici direttamente nel browser.

**Gioca:** https://zippo-app.github.io/arena-pvp/

## Comandi

| Tasto | Azione |
|---|---|
| WASD | Movimento |
| Mouse | Mira |
| Clic sinistro | Attacco base |
| Spazio | Salto |
| Shift | Schivata |
| Tab | Classifica |
| Esc | Pausa (codice stanza e link d'invito) |

## Giocare con gli amici

1. Apri il gioco, scrivi il tuo nome e premi **Crea partita**.
2. Premi **Esc** e poi **Copia link d'invito**, oppure detta il codice di 4 lettere.
3. Gli amici aprono il link (o scrivono il codice e premono **Entra**). Massimo 6 giocatori.

Il collegamento è diretto tra i browser (WebRTC). Dei server pubblici gratuiti (relay Nostr) servono solo a far trovare i giocatori all'inizio. Su alcune reti molto chiuse (uffici, scuole, alcune reti mobili) la connessione diretta può non riuscire.

Per provare il multiplayer da solo, aggiungi `?locale` all'indirizzo e apri il gioco in due schede dello stesso browser.

## Stato del progetto

1. ✅ **Base giocabile**: arena, telecamera in terza persona con mirino, movimento, salto, schivata, sparo, manichini da allenamento
2. ✅ **Multiplayer tra amici**: lobby con codice stanza, fino a 6 giocatori, danni, morte e respawn, kill feed e classifica
3. ⏳ **Due eroi elementali**: Terra e Fuoco (attacco base, 2 abilità, ultimate, schivata)
4. ⏳ **Stile grafico** cartoon definitivo

## Tecnologie

- [Three.js](https://threejs.org/) per la grafica 3D
- TypeScript + [Vite](https://vite.dev/)
- GitHub Pages per la pubblicazione (automatica a ogni modifica su `main`)

## Avviarlo sul proprio computer (facoltativo)

Serve [Node.js](https://nodejs.org/) 22 o più recente.

```bash
npm install
npm run dev
```

Poi apri l'indirizzo che compare nel terminale.

## Struttura del codice

| File | Cosa fa |
|---|---|
| `src/main.ts` | Avvio del gioco e ciclo principale |
| `src/arena.ts` | Costruzione della mappa e palette dei colori |
| `src/player.ts` | Movimento del giocatore, salto e schivata |
| `src/camera.ts` | Telecamera sopra la spalla e mira |
| `src/character.ts` | Modello segnaposto del personaggio |
| `src/combat.ts` | Proiettili e manichini |
| `src/physics.ts` | Collisioni con la mappa |
| `src/toon.ts` | Materiali cartoon e contorni |
| `src/hud.ts` | Interfaccia (vita, mirino, danni, classifica) |
| `src/net.ts` | Rete peer-to-peer e messaggi tra giocatori |
| `src/remote.ts` | Gli altri giocatori visti da noi (movimento fluido, nome e vita) |
