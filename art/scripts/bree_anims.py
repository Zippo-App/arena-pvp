import bpy, sys
sys.path.insert(0, '/home/claude/anim')
from posekit import *

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath='/home/claude/bree/bree-per-blender.glb')
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for a in bpy.data.actions:
    a.use_fake_user = True

REST = pose()

# ---------- Air Blast: pugno all'aria, una volta destra e una volta sinistra ----------
def punch(side, other, tw):
    guard = [(other + 'Arm', 'x', -30), (other + 'ForeArm', 'x', -95)]
    return [
        (0.00, pose(guard, [(side + 'Arm', 'x', -30), (side + 'ForeArm', 'x', -95), ('Spine1', 'z', -tw * 0.4)])),
        (0.06, pose(guard, [(side + 'Arm', 'x', -88), (side + 'ForeArm', 'x', -2), ('Spine1', 'z', tw), ('Spine1', 'x', 6)])),
        (0.14, pose(guard, [(side + 'Arm', 'x', -84), (side + 'ForeArm', 'x', -8), ('Spine1', 'z', tw * 0.8), ('Spine1', 'x', 5)])),
        (0.30, pose(guard, [(side + 'Arm', 'x', -30), (side + 'ForeArm', 'x', -95)])),
    ]
# pugno destro: il busto ruota verso sinistra (+z); pugno sinistro: verso destra (-z)
make_action(arm, 'Bree_PunchR', punch('Right', 'Left', 18))
make_action(arm, 'Bree_PunchL', punch('Left', 'Right', -18))

# ---------- Fly Step in aria: capriola in avanti raccolta ----------
def tuck(rot, k=1.0):
    return pose([('RightUpLeg', 'x', -85 * k), ('RightLeg', 'x', 115 * k), ('LeftUpLeg', 'x', -85 * k), ('LeftLeg', 'x', 115 * k),
                 ('Spine', 'x', 25 * k), ('Head', 'x', 20 * k),
                 ('RightArm', 'x', -70 * k), ('RightForeArm', 'x', -50 * k), ('LeftArm', 'x', -70 * k), ('LeftForeArm', 'x', -50 * k)],
                hips_rot=[('Hips', 'x', rot)] if rot else ())
make_action(arm, 'Bree_FlyStep', [
    (0.00, pose([('RightArm', 'y', 40), ('LeftArm', 'y', -40), ('RightUpLeg', 'x', -20), ('RightLeg', 'x', 40)])),
    (0.08, tuck(30, 0.8)),
    (0.17, tuck(110)),
    (0.26, tuck(200)),
    (0.35, tuck(290)),
    (0.45, tuck(355, 0.5)),
    (0.55, pose([('RightArm', 'y', 55), ('RightArm', 'x', -10), ('LeftArm', 'y', -55), ('LeftArm', 'x', -10),
                 ('RightUpLeg', 'x', -25), ('RightLeg', 'x', 45), ('LeftUpLeg', 'x', -5), ('LeftLeg', 'x', 20)])),
])

# ---------- Air Slash: taglia l'aria con la mano destra, da sinistra a destra ----------
make_action(arm, 'Bree_Slash', [
    (0.00, REST),
    (0.12, pose(crouch(12), [('Spine1', 'z', 30), ('Spine', 'z', 10),
                 ('RightArm', 'x', -95), ('RightArm', 'z', 70), ('RightForeArm', 'x', -60), ('RightHand', 'x', 10),
                 ('LeftArm', 'x', -20), ('LeftForeArm', 'x', -70)])),
    (0.22, pose(crouch(18), [('Spine1', 'z', -32), ('Spine', 'z', -10), ('Spine', 'x', 8),
                 ('RightArm', 'x', -88), ('RightArm', 'z', -55), ('RightForeArm', 'x', -4),
                 ('LeftArm', 'x', -10), ('LeftArm', 'y', -20), ('LeftForeArm', 'x', -60)])),
    (0.32, pose(crouch(16), [('Spine1', 'z', -36), ('Spine', 'z', -10), ('Spine', 'x', 8),
                 ('RightArm', 'x', -80), ('RightArm', 'z', -62), ('RightForeArm', 'x', -6),
                 ('LeftArm', 'x', -10), ('LeftArm', 'y', -20), ('LeftForeArm', 'x', -60)])),
    (0.55, REST),
])

# ---------- Wind Stream: allunga le braccia verso il bersaglio, poi le riporta a se' ----------
make_action(arm, 'Bree_Stream', [
    (0.00, REST),
    (0.12, pose([('Spine', 'x', 10), ('RightArm', 'x', -88), ('RightArm', 'z', 8), ('RightForeArm', 'x', -2), ('RightHand', 'x', -45),
                 ('LeftArm', 'x', -88), ('LeftArm', 'z', -8), ('LeftForeArm', 'x', -2), ('LeftHand', 'x', -45)])),
    (0.25, pose([('Spine', 'x', 12), ('RightArm', 'x', -86), ('RightArm', 'z', 8), ('RightForeArm', 'x', -4), ('RightHand', 'x', -45),
                 ('LeftArm', 'x', -86), ('LeftArm', 'z', -8), ('LeftForeArm', 'x', -4), ('LeftHand', 'x', -45)])),
    (0.50, pose([('Spine', 'x', -10), ('Spine1', 'x', -6),
                 ('RightArm', 'x', -15), ('RightArm', 'y', 30), ('RightForeArm', 'x', -120),
                 ('LeftArm', 'x', -15), ('LeftArm', 'y', -30), ('LeftForeArm', 'x', -120)])),
    (0.75, REST),
])

# ---------- Breath Dash: fluttua inclinata, braccia aperte come ali, gambe raccolte dietro ----------
def glide(j=0.0):
    return pose([('Spine', 'x', 18), ('Head', 'x', -15),
                 ('RightArm', 'y', 65 + j), ('RightArm', 'x', 25), ('RightForeArm', 'x', -15),
                 ('LeftArm', 'y', -65 - j), ('LeftArm', 'x', 25), ('LeftForeArm', 'x', -15),
                 ('RightUpLeg', 'x', 12), ('RightLeg', 'x', 35 + j), ('LeftUpLeg', 'x', 4), ('LeftLeg', 'x', 20 - j)],
                hips=(0, 0, 0.12))
make_action(arm, 'Bree_Dash', [(0, glide(0)), (0.25, glide(6)), (0.5, glide(0))])

# ---------- Hurricane: fa girare le braccia sopra la testa e lancia il vortice avanti ----------
make_action(arm, 'Bree_Hurricane', [
    (0.00, REST),
    (0.18, pose(crouch(20), [('Spine1', 'z', -30), ('Spine', 'x', 12),
                 ('RightArm', 'x', -40), ('RightArm', 'z', 40), ('RightForeArm', 'x', -50),
                 ('LeftArm', 'x', -40), ('LeftArm', 'z', -10), ('LeftForeArm', 'x', -90)])),
    (0.38, pose([('Spine1', 'z', 20), ('Spine', 'x', -10), ('Head', 'x', -20),
                 ('RightArm', 'x', -165), ('RightArm', 'y', -20), ('RightForeArm', 'x', -30),
                 ('LeftArm', 'x', -150), ('LeftArm', 'y', 25), ('LeftForeArm', 'x', -40)], hips=(0, 0, 0.03))),
    (0.52, pose([('Spine1', 'z', 40), ('Spine', 'x', -8), ('Head', 'x', -18),
                 ('RightArm', 'x', -160), ('RightArm', 'y', 30), ('RightForeArm', 'x', -30),
                 ('LeftArm', 'x', -150), ('LeftArm', 'y', -25), ('LeftForeArm', 'x', -40)], hips=(0, 0, 0.03))),
    (0.66, pose(crouch(22), [('Spine', 'x', 18),
                 ('RightArm', 'x', -85), ('RightArm', 'z', 6), ('RightForeArm', 'x', -4), ('RightHand', 'x', -45),
                 ('LeftArm', 'x', -85), ('LeftArm', 'z', -6), ('LeftForeArm', 'x', -4), ('LeftHand', 'x', -45)])),
    (0.90, REST),
])

arm.animation_data.action = None
bpy.ops.wm.save_as_mainfile(filepath='/home/claude/anim/bree.blend')
print('OK', [a.name for a in bpy.data.actions if a.name.startswith('Bree_')])
