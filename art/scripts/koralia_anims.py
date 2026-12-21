import bpy, sys
sys.path.insert(0, '/home/claude/anim')
from posekit import *

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath='/home/claude/koralia/koralia-per-blender.glb')
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for a in bpy.data.actions:
    a.use_fake_user = True

REST = pose()

# ---------- Water Whip: frustata dall'alto, alternando mano destra e sinistra ----------
def whip(side, other, tw):
    rest_other = [(other + 'Arm', 'x', -20), (other + 'ForeArm', 'x', -60)]
    out = 1 if side == 'Right' else -1  # verso l'esterno per un braccio alzato: destra -y, sinistra +y
    return [
        (0.00, pose(rest_other)),
        (0.10, pose(rest_other, [('Spine1', 'z', -tw * 0.6), ('Spine1', 'x', -6),
                                 (side + 'Arm', 'x', -150), (side + 'Arm', 'y', -20 * out), (side + 'ForeArm', 'x', -70), (side + 'Hand', 'x', 20)])),
        (0.18, pose(rest_other, [('Spine1', 'z', tw), ('Spine1', 'x', 10),
                                 (side + 'Arm', 'x', -70), (side + 'ForeArm', 'x', -2), (side + 'Hand', 'x', 25)])),
        (0.26, pose(rest_other, [('Spine1', 'z', tw * 0.9), ('Spine1', 'x', 10),
                                 (side + 'Arm', 'x', -45), (side + 'ForeArm', 'x', -10), (side + 'Hand', 'x', 15)])),
        (0.45, pose(rest_other)),
    ]
make_action(arm, 'Koralia_WhipR', whip('Right', 'Left', 20))
make_action(arm, 'Koralia_WhipL', whip('Left', 'Right', -20))

# ---------- Ice Spikes: raccoglie l'acqua, poi spinge le mani giu' e avanti: il ghiaccio cresce ----------
make_action(arm, 'Koralia_IceSpikes', [
    (0.00, REST),
    (0.15, pose([('Spine', 'x', -8), ('RightArm', 'x', -110), ('RightArm', 'y', 10), ('RightForeArm', 'x', -40), ('RightHand', 'x', 30),
                 ('LeftArm', 'x', -110), ('LeftArm', 'y', -10), ('LeftForeArm', 'x', -40), ('LeftHand', 'x', 30)], hips=(0, 0, 0.02))),
    (0.28, pose(crouch(42), [('Spine', 'x', 32), ('Head', 'x', -22),
                 ('RightArm', 'x', -70), ('RightArm', 'y', 12), ('RightForeArm', 'x', -4), ('RightHand', 'x', 45),
                 ('LeftArm', 'x', -70), ('LeftArm', 'y', -12), ('LeftForeArm', 'x', -4), ('LeftHand', 'x', 45)])),
    (0.45, pose(crouch(38), [('Spine', 'x', 28), ('Head', 'x', -20),
                 ('RightArm', 'x', -66), ('RightArm', 'y', 12), ('RightForeArm', 'x', -8), ('RightHand', 'x', 40),
                 ('LeftArm', 'x', -66), ('LeftArm', 'y', -12), ('LeftForeArm', 'x', -8), ('LeftHand', 'x', 40)])),
    (0.65, REST),
])

# ---------- Bubble Shot: spinte rapide col palmo, una mano e poi l'altra ----------
def push(side, other):
    g = [(other + 'Arm', 'x', -50), (other + 'ForeArm', 'x', -80)]
    return [
        (0.00, pose(g, [(side + 'Arm', 'x', -50), (side + 'ForeArm', 'x', -80)])),
        (0.05, pose(g, [(side + 'Arm', 'x', -88), (side + 'ForeArm', 'x', -4), (side + 'Hand', 'x', -55)])),
        (0.16, pose(g, [(side + 'Arm', 'x', -60), (side + 'ForeArm', 'x', -60)])),
    ]
make_action(arm, 'Koralia_BubbleR', push('Right', 'Left'))
make_action(arm, 'Koralia_BubbleL', push('Left', 'Right'))

# ---------- Healing Water: mani che girano attorno ai fianchi e salgono, raccogliendo l'acqua ----------
make_action(arm, 'Koralia_Heal', [
    (0.00, REST),
    (0.20, pose([('RightArm', 'y', 35), ('RightArm', 'x', -20), ('RightForeArm', 'x', -60), ('RightHand', 'x', 40),
                 ('LeftArm', 'y', -35), ('LeftArm', 'x', 20), ('LeftForeArm', 'x', -30), ('Spine1', 'z', 15)])),
    (0.45, pose([('RightArm', 'y', 30), ('RightArm', 'x', 20), ('RightForeArm', 'x', -30),
                 ('LeftArm', 'y', -35), ('LeftArm', 'x', -20), ('LeftForeArm', 'x', -60), ('LeftHand', 'x', 40), ('Spine1', 'z', -15)])),
    (0.70, pose([('Head', 'x', -15), ('Spine1', 'x', -6),
                 ('RightArm', 'x', -60), ('RightArm', 'y', 30), ('RightForeArm', 'x', -70), ('RightHand', 'x', -30),
                 ('LeftArm', 'x', -60), ('LeftArm', 'y', -30), ('LeftForeArm', 'x', -70), ('LeftHand', 'x', -30)])),
    (0.95, REST),
])

# ---------- Skate Dash: chinata, una gamba spinge indietro, braccia per l'equilibrio ----------
def skate(j=0.0):
    return pose(crouch(28, 'Left'),
                [('Spine', 'x', 30), ('Head', 'x', -25),
                 ('RightUpLeg', 'x', 35 + j), ('RightLeg', 'x', 15), ('RightUpLeg', 'y', 15),
                 ('RightArm', 'x', -60 - j), ('RightForeArm', 'x', -30),
                 ('LeftArm', 'x', 50 + j), ('LeftArm', 'y', -15), ('LeftForeArm', 'x', -10)], hips=(0, 0, -0.04))
make_action(arm, 'Koralia_Skate', [(0, skate(0)), (0.2, skate(6)), (0.4, skate(0))])

# ---------- Tsunami: abbassa le braccia, solleva l'onda fino al cielo e la spinge avanti ----------
make_action(arm, 'Koralia_Tsunami', [
    (0.00, REST),
    (0.20, pose(crouch(35), [('Spine', 'x', 30), ('Head', 'x', -15),
                 ('RightArm', 'x', -30), ('RightArm', 'y', 25), ('RightForeArm', 'x', -10), ('RightHand', 'x', 40),
                 ('LeftArm', 'x', -30), ('LeftArm', 'y', -25), ('LeftForeArm', 'x', -10), ('LeftHand', 'x', 40)])),
    (0.50, pose([('Spine', 'x', -15), ('Spine1', 'x', -8), ('Head', 'x', -30),
                 ('RightArm', 'x', -165), ('RightArm', 'y', -25), ('RightForeArm', 'x', -10), ('RightHand', 'x', -30),
                 ('LeftArm', 'x', -165), ('LeftArm', 'y', 25), ('LeftForeArm', 'x', -10), ('LeftHand', 'x', -30)], hips=(0, 0, 0.04))),
    (0.68, pose(crouch(25), [('Spine', 'x', 22), ('Head', 'x', -10),
                 ('RightArm', 'x', -85), ('RightArm', 'z', 6), ('RightForeArm', 'x', -4), ('RightHand', 'x', -50),
                 ('LeftArm', 'x', -85), ('LeftArm', 'z', -6), ('LeftForeArm', 'x', -4), ('LeftHand', 'x', -50)])),
    (0.82, pose(crouch(24), [('Spine', 'x', 20), ('Head', 'x', -10),
                 ('RightArm', 'x', -82), ('RightArm', 'z', 6), ('RightForeArm', 'x', -8), ('RightHand', 'x', -45),
                 ('LeftArm', 'x', -82), ('LeftArm', 'z', -6), ('LeftForeArm', 'x', -8), ('LeftHand', 'x', -45)])),
    (1.05, REST),
])

arm.animation_data.action = None
bpy.ops.wm.save_as_mainfile(filepath='/home/claude/anim/koralia.blend')
print('OK', [a.name for a in bpy.data.actions if a.name.startswith('Koralia_')])
