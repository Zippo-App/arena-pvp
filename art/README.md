# Sorgenti grafiche (Blender)

File da aprire e modificare in Blender (versione 4.2 o più recente). Il gioco non li legge: usa i `.glb` esportati in `public/models/`.

| File | Cosa contiene | Diventa |
|---|---|---|
| `heroes/oren.blend` | Oren con tutte le sue animazioni (azioni `Oren_Slab`, `Oren_Stomp`, `Oren_Wall`, `Oren_WallKick`, `Oren_Metal`, `Oren_DigIn`, `Oren_DigOut`, `Oren_RockTomp`) | animazioni dentro `public/models/heroes/oren.glb` |
| `heroes/ignis.blend` | Ignis con le sue animazioni (`Ignis_Wisp`, `Ignis_Flame`, `Ignis_FbCharge`, `Ignis_Fireball`, `Ignis_Pillar`, `Ignis_Dash`, `Ignis_MeteorUp`, `Ignis_MeteorFly`) | animazioni dentro `public/models/heroes/ignis.glb` |
| `heroes/bree.blend` | Bree con le sue animazioni (`Bree_PunchR`, `Bree_PunchL`, `Bree_FlyStep`, `Bree_Slash`, `Bree_Stream`, `Bree_Dash`, `Bree_Hurricane`) | animazioni dentro `public/models/heroes/bree.glb` |
| `heroes/koralia.blend` | Koralia con le sue animazioni (`Koralia_WhipR`, `Koralia_WhipL`, `Koralia_IceSpikes`, `Koralia_BubbleR`, `Koralia_BubbleL`, `Koralia_Heal`, `Koralia_Skate`, `Koralia_Tsunami`) | animazioni dentro `public/models/heroes/koralia.glb` |
| `fx/oren-fx.blend` | modelli degli effetti: `Rock`, `Chunk0-2`, `Spike0-1`, `Boulder`, `BoulderMoss`, `Wall`, `WallMoss`, `Mound` | `public/models/fx/oren-fx.glb` |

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
