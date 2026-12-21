# Arena PVP

Gioco web 3D di combattimento PVP in terza persona, da giocare tra amici direttamente nel browser.

**Gioca:** https://zippo-app.github.io/arena-pvp/

## Comandi

| Tasto | Azione |
|---|---|
| WASD | Movimento |
| Mouse | Mira |
| Clic sinistro | Attacco base |
| Clic destro | Abilità 1 (il Flamethrower di Ignis si tiene premuto) |
| E | Abilità 2 (Oren: ripremi E per calciare il muro) |
| F | Abilità 3 |
| Q | Ultimate (si carica facendo danni) |
| Spazio | Salto |
| Shift | Schivata (diversa per ogni eroe) |
| Tab | Classifica |
| Esc | Pausa (invito, uscita) |

## Giocare con gli amici

1. Nella home premi **Gioca**, scegli formato (Bo1, Bo3, Bo5 o infinita), limite di 60 secondi a round (sì/no) e modalità (1v1, 2v2, 3v3), poi **Crea lobby**.
2. Nella lobby premi **Invita (link)** e manda il link agli amici: aprendolo entrano direttamente nella lobby. In alternativa premi **Copia codice** e loro lo scrivono in **Gioca → Entra con codice**.
3. Ognuno sceglie l'eroe e preme **Pronto**: quando le squadre sono complete e tutti sono pronti, lo scontro parte.
4. Il nome e la sensibilità del mouse si cambiano in **Impostazioni**.

Il collegamento è diretto tra i browser (WebRTC). Dei server pubblici gratuiti (relay Nostr) servono solo a far trovare i giocatori all'inizio. Su alcune reti molto chiuse (uffici, scuole, alcune reti mobili) la connessione diretta può non riuscire.

Per provare il multiplayer da solo, aggiungi `?locale` all'indirizzo e apri il gioco in due schede dello stesso browser.

## Stato del progetto

1. ✅ **Base giocabile**: arena, telecamera in terza persona con mirino, movimento, salto, schivata, sparo, manichini da allenamento
2. ✅ **Multiplayer tra amici**: lobby con link d'invito e codice, squadre 1v1/2v2/3v3, partite a round (Bo1/Bo3/Bo5/infinita), kill feed e classifica
3. ✅ **Quattro eroi elementali**: Oren (Terra), Ignis (Fuoco), Bree (Aria), Koralia (Acqua)
4. ✅ **Stile grafico**: illuminazione cartoon con luce di contorno, contorni scuri, texture "pennellate", cielo caldo, bagliore sugli elementi luminosi, stendardi, rocce, erba, montagne e uccelli

### Idee per dopo
- Suoni ed effetti sonori
- Squadre 3 contro 3 e altre mappe

## Eroi

Nel menu, il pulsante **Personaggi** mostra statistiche e abilità di ogni eroe, con il pulsante **Prova** per vedere ogni abilità in azione sui manichini.

| | Oren · Terra | Ignis · Fuoco | Bree · Aria | Koralia · Acqua |
|---|---|---|---|---|
| Ruolo | Difensore (uomo), 1100 vita | Attaccante (uomo), 850 vita | Mobilità (donna), 800 vita | Controllo (donna), 1000 vita |
| Clic sinistro | Rock Slab | Will O Wisp | Air Blast | Water Whip |
| Clic destro | Stomping Ground | Flamethrower (tieni premuto) | Fly Step | Ice Spikes |
| E | Wall (ripremi per calciarlo) | Fire Ball | Air Slash | Bubble Shot |
| F | Metal Skin | Flame Pillar | Wind Stream (tira verso di sé) | Healing Water |
| Shift | Dig Dash | Rocket Dash | Breath Dash | Skate Dash |
| Q | Rock Stomp | Meteor | Hurricane | Tsunami |

## Scontri

Ogni round si gioca con una sola vita: vince il round la squadra che elimina tutti gli avversari. Con il limite di tempo attivo, allo scadere dei 60 secondi vince la squadra con più vita rimasta. Bo3 = vince chi conquista 2 round, Bo5 = 3 round; la partita infinita continua finché l'host (chi ha creato la lobby) non preme **Termina la partita** nel menu di pausa. Non c'è fuoco amico. L'eroe resta bloccato per tutta la partita e si cambia nella lobby.

I colpi alla testa fanno il 25% di danno in più (numero rosso con il punto esclamativo).

I valori sono in `src/heroes.ts` e `src/abilities.ts`: si possono bilanciare cambiando i numeri.

## Crediti

Arena: modello dipinto a mano fornito dal proprietario del progetto (valle circondata da montagne), rielaborato in Blender (vedi `art/README.md`): interno dettagliato e versanti esterni alleggeriti, tempio a gradoni al centro, meno collinette, scalinate verso gli altipiani. Sopra il colore dipinto il gioco stende una grana nitida di roccia, erba e terra proiettata dai tre assi (`src/arenadetail.ts`), più ciuffi d'erba, fiori e sassi (`public/models/arena-details.glb`). Le collisioni usano una griglia precalcolata dal modello (`public/models/arena-grid.bin`, letta da `src/terrain.ts`): le montagne fanno da confine.

Eroi (Oren, Ignis, Bree, Koralia): modelli in stile dipinto a mano forniti dal proprietario del progetto, ognuno con il suo scheletro (ossa Mixamo) e le sue animazioni (corsa, camminata e una per abilità), alleggeriti a ~1,2 MB in `public/models/heroes/`. Quale animazione usa ogni abilità (e da che punto parte) è definito in `HERO_ANIM` in `src/models.ts`.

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
| `src/arena.ts` | Caricamento del modello dell'arena, punti di partenza e palette |
| `src/arenadetail.ts` | Grana nitida dell'arena (shader triplanare), erba che ondeggia |
| `src/terrain.ts` | Collisioni con il terreno dell'arena (griglia a strati) |
| `src/player.ts` | Movimento del giocatore, salto e schivata |
| `src/camera.ts` | Telecamera sopra la spalla e mira |
| `src/models.ts` | Eroi 3D animati: aspetto di ogni elemento, animazioni di gambe e busto separate |
| `src/character.ts` | Modelli di riserva fatti di forme semplici |
| `src/heroes.ts` | Statistiche degli eroi (vita, velocità, danni, ricariche) |
| `src/abilities.ts` | Abilità e ultimate |
| `src/combat.ts` | Proiettili e manichini |
| `src/physics.ts` | Collisioni con la mappa |
| `src/toon.ts` | Materiali cartoon, luce di contorno, contorni, texture pennellata |
| `src/sky.ts` | Cielo e uccelli |
| `src/hud.ts` | Interfaccia (vita, mirino, danni, classifica) |
| `src/net.ts` | Rete peer-to-peer e messaggi tra giocatori |
| `src/remote.ts` | Gli altri giocatori visti da noi (movimento fluido, nome e vita) |
