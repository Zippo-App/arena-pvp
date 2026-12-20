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
3. ✅ **Sei eroi elementali**: Oren (Terra), Ignis (Fuoco), Bree (Aria), Koralia (Acqua), Zoom (Fulmine), Lilyx (Ombra)
4. ✅ **Stile grafico**: illuminazione cartoon con luce di contorno, contorni scuri, texture "pennellate", cielo caldo, bagliore sugli elementi luminosi, stendardi, rocce, erba, montagne e uccelli

### Idee per dopo
- Suoni ed effetti sonori
- Squadre 3 contro 3 e altre mappe

## Eroi

Nel menu, il pulsante **Personaggi** mostra statistiche e abilità di ogni eroe, con il pulsante **Prova** per vedere ogni abilità in azione sui manichini.

| | Oren · Terra | Ignis · Fuoco | Bree · Aria | Koralia · Acqua | Zoom · Fulmine | Lilyx · Ombra |
|---|---|---|---|---|---|---|
| Ruolo | Difensore (uomo), 260 vita | Attaccante (uomo), 180 vita | Mobilità (donna), 170 vita | Controllo (donna), 220 vita | Area (uomo), 175 vita | Assassino (donna), 165 vita |
| Clic sinistro | Rock Slab | Will O Wisp | Air Blast | Water Whip | Lighting Strike | Void Slash |
| Clic destro | Stomping Ground | Flamethrower (tieni premuto) | Fly Step | Ice Spikes | Electric Chain | Hex (acceca) |
| E | Wall (ripremi per calciarlo) | Fire Ball | Air Slash | Bubble Shot | Thunderbolt | Back Stab |
| F | Metal Skin | Flame Pillar | Wind Stream (tira verso di sé) | Healing Water | Conduit | Shadow Recall |
| Shift | Dig Dash | Rocket Dash | Breath Dash | Skate Dash | Volt Dash | Soul Dash |
| Q | Rock Tomp | Meteor | Hurricane | Tsunami | Tempest | Eternal Night |

## Scontri

Online vince chi arriva per primo a **15 uccisioni**. L'eroe resta bloccato per tutto lo scontro: alla fine compare la classifica e si sceglie l'eroe per lo scontro successivo, che parte dopo 12 secondi.

I valori sono in `src/heroes.ts` e `src/abilities.ts`: si possono bilanciare cambiando i numeri.

## Crediti

Personaggi: corpi maschili e femminili della raccolta **Universal Base Characters** e animazioni della **Universal Animation Library**, entrambe di [Quaternius](https://quaternius.com), licenza CC0. I file sono stati alleggeriti e si trovano in `public/models/` (`Male.glb`, `Female.glb`, `Anims.glb`). Ogni eroe ha la tuta del proprio elemento con venature luminose, capelli e decorazioni, definiti in `src/models.ts`.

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
