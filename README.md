# Arena PVP

Gioco web 3D di combattimento PVP in terza persona, da giocare tra amici direttamente nel browser.

**Gioca:** https://zippo-app.github.io/arena-pvp/

## Comandi

| Tasto | Azione |
|---|---|
| WASD | Movimento |
| Mouse | Mira |
| Clic sinistro | Attacco base |
| Clic destro | Abilità 1 |
| E | Abilità 2 |
| Q | Ultimate (si carica facendo danni) |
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
3. ✅ **Due eroi elementali**: Macigno (Terra) e Vampa (Fuoco)
4. ✅ **Stile grafico**: illuminazione cartoon con luce di contorno, contorni scuri, texture "pennellate", cielo caldo, bagliore sugli elementi luminosi, stendardi, rocce, erba, montagne e uccelli

### Idee per dopo
- Sostituire i modelli fatti di forme semplici con modelli 3D veri (da un artista o da strumenti AI image-to-3D), con animazioni
- Suoni ed effetti sonori
- Squadre 3 contro 3 e altre mappe
- Altri eroi elementali (Acqua, Aria…)

## Eroi

| | Macigno · Terra | Vampa · Fuoco |
|---|---|---|
| Ruolo | Difensore, 260 vita, lento | Attaccante, 180 vita, veloce |
| Attacco base | Scaglia di pietra: lenta, 38 danni | Raffica di fiammelle: rapida, 13 danni |
| Clic destro | **Scossa**: onda d'urto attorno a sé che spinge in aria i nemici | **Ali di fiamma**: balzo in alto e planata |
| E | **Muro di roccia**: muro davanti a sé per 6 secondi, ferma colpi e giocatori | **Palla di fuoco**: esplode all'impatto, danno ad area |
| Q (ultimate) | **Frana**: un macigno cade dove miri dopo un avviso a terra | **Supernova**: si alza in aria ed esplode attorno a sé |
| Shift | Schivata corta | Schivata lunga |

I valori sono in `src/heroes.ts` e `src/abilities.ts`: si possono bilanciare cambiando i numeri.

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
| `src/character.ts` | Modelli 3D dei due eroi |
| `src/heroes.ts` | Statistiche degli eroi (vita, velocità, danni, ricariche) |
| `src/abilities.ts` | Abilità e ultimate |
| `src/combat.ts` | Proiettili e manichini |
| `src/physics.ts` | Collisioni con la mappa |
| `src/toon.ts` | Materiali cartoon, luce di contorno, contorni, texture pennellata |
| `src/sky.ts` | Cielo e uccelli |
| `src/hud.ts` | Interfaccia (vita, mirino, danni, classifica) |
| `src/net.ts` | Rete peer-to-peer e messaggi tra giocatori |
| `src/remote.ts` | Gli altri giocatori visti da noi (movimento fluido, nome e vita) |
