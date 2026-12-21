# Sorgenti grafiche (Blender)

File da aprire e modificare in Blender (versione 4.2 o più recente). Il gioco non li legge: usa i `.glb` esportati in `public/models/`.

| File | Cosa contiene | Diventa |
|---|---|---|
| `heroes/oren.blend` | Oren con tutte le sue animazioni (azioni `Oren_Slab`, `Oren_Stomp`, `Oren_Wall`, `Oren_WallKick`, `Oren_Metal`, `Oren_DigIn`, `Oren_DigOut`, `Oren_RockTomp`) | animazioni dentro `public/models/heroes/oren.glb` |
| `heroes/ignis.blend` | Ignis con le sue animazioni (`Ignis_Wisp`, `Ignis_Flame`, `Ignis_FbCharge`, `Ignis_Fireball`, `Ignis_Pillar`, `Ignis_Dash`, `Ignis_MeteorUp`, `Ignis_MeteorFly`) | animazioni dentro `public/models/heroes/ignis.glb` |
| `heroes/bree.blend` | Bree con le sue animazioni (`Bree_PunchR`, `Bree_PunchL`, `Bree_FlyStep`, `Bree_Slash`, `Bree_Stream`, `Bree_Dash`, `Bree_Hurricane`) | animazioni dentro `public/models/heroes/bree.glb` |
| `heroes/koralia.blend` | Koralia con le sue animazioni (`Koralia_WhipR`, `Koralia_WhipL`, `Koralia_IceSpikes`, `Koralia_BubbleR`, `Koralia_BubbleL`, `Koralia_Heal`, `Koralia_Skate`, `Koralia_Tsunami`) | animazioni dentro `public/models/heroes/koralia.glb` |
| `fx/oren-fx.blend` | modelli degli effetti: `Rock`, `Chunk0-2`, `Spike0-1`, `Boulder`, `BoulderMoss`, `Wall`, `WallMoss`, `Mound` | `public/models/fx/oren-fx.glb` |

## Arena

Il modello originale dell'arena (quello dipinto da 200 MB, `arena.glb` nei file del progetto) non è nel repository perché è troppo grande. Gli script in `scripts/` lo trasformano nei file del gioco, in quest'ordine (si lanciano con il modulo `bpy` di Blender 5.x e con Node):

1. `arena_split.py`: porta il modello alla scala del gioco e lo divide in **Interior** (valle, rovine, pareti interne) ed **Exterior** (versanti esterni delle montagne e fondo, che da dentro non si vedono).
2. `arena_reshape.py`: toglie le collinette sparse e le rovine centrali, chiude i buchi con del prato, costruisce il tempio centrale e aggiunge scalinate (con sponde di pietra) finché ogni altura è raggiungibile; apre un corridoio di circa 5 m lungo tutto il bordo, dentro le montagne (toglie gli altipiani ai margini, chiude il taglio con pareti di roccia e stende prato alla quota della valle); nella griglia delle collisioni scale e gradoni del tempio diventano rampe, così si salgono camminando. Scrive la nuova griglia e, accanto, un file `-scale.json` con le scale per i test di camminata.
3. `arena_textures.py` + `arena_detail_maps.py`: disegnano con i nodi di Blender le tessiture ripetibili di roccia, erba e terra (`public/models/arena-detail/`).
4. `arena_details.py`: sceglie dove mettere ciuffi d'erba, fiori e sassi e crea i loro modelli (`arena/dettagli.blend`).
5. `arena_export.py` + `build-arena.mjs`: esportano e alleggeriscono: l'interno resta dettagliato, l'esterno è semplificato molto; i dettagli usano l'instancing.

Nel gioco `src/arenadetail.ts` stende la grana nitida sopra il colore dipinto, proiettandola dai tre assi (niente stiramenti sulle pareti).

## Script

In `scripts/` ci sono gli script Python con cui sono stati creati (si lanciano con il Blender di riga di comando o con il modulo `bpy`):

- `posekit.py`: piccolo kit per costruire le pose con rotazioni negli assi del mondo (Oren guarda verso −Y, la sua destra è −X).
- `anims.py`: tutte le animazioni di Oren, posa per posa, con i tempi in secondi.
- `ignis_anims.py`: le animazioni di Ignis.
- `bree_anims.py`: le animazioni di Bree.
- `koralia_anims.py`: le animazioni di Koralia.
- `fxassets.py`: i modelli degli effetti.

I percorsi negli script sono quelli della macchina dove sono stati eseguiti: cambiali prima di rilanciarli.

## Rimettere le animazioni nel gioco

Le animazioni nuove si esportano da Blender (glTF, modalità "Actions") e si aggiungono a `oren.glb` per nome, lasciando intatto il modello. Nel codice si scelgono in `src/models.ts` (`HERO_ANIM.earth`).

Gli effetti del fuoco di Ignis e del vento di Bree e dell'acqua di Koralia (onda compresa) non sono modelli: sono un materiale animato nel codice (`src/firefx.ts`) messo su coni, cilindri e sfere.

## Eroi in stile illustrato

- `hero_style.py`: ammorbidisce le tessiture dei personaggi (filtro bilaterale, contrasto locale, colori più caldi, normali sfumate, materiale opaco) e salva i `.blend` in `art/heroes/`.
- `hero_apply.mjs`: copia le tessiture nuove nei `.glb` del gioco (`public/models/heroes/`), con metallo 0 e ruvidità 0.8.
