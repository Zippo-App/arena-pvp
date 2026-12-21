import bpy, sys
sys.path.insert(0, '/home/claude/anim')
from posekit import *

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath='/home/claude/ignis/ignis-per-blender.glb')
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for a in bpy.data.actions:
    a.use_fake_user = True

REST = pose()
guardL = [('LeftArm', 'x', -25), ('LeftForeArm', 'x', -70)]

# ---------- Will O Wisp: apre la mano destra davanti a se' ----------
make_action(arm, 'Ignis_Wisp', [
    (0.00, REST),
    (0.06, pose(guardL, [('Spine1', 'z', 12), ('RightArm', 'x', -86), ('RightArm', 'z', 6),
                         ('RightForeArm', 'x', -4), ('RightHand', 'x', -62)])),
    (0.20, pose(guardL, [('Spine1', 'z', 10), ('RightArm', 'x', -80), ('RightArm', 'z', 6),
                         ('RightForeArm', 'x', -14), ('RightHand', 'x', -55)])),
    (0.40, REST),
])

# ---------- Flamethrower: palmi uniti davanti, fiammata continua (posa tenuta, trema un po') ----------
def flame_pose(j=0.0):
    return pose(crouch(14, 'Left'), crouch(20, 'Right'),
                [('LeftUpLeg', 'x', -14), ('RightUpLeg', 'x', 12), ('Spine', 'x', 10 + j), ('Spine1', 'x', 4),
                 ('Head', 'x', -8),
                 ('RightArm', 'x', -84 + j), ('RightArm', 'z', 22), ('RightForeArm', 'x', -6), ('RightHand', 'x', -55),
                 ('LeftArm', 'x', -84 - j), ('LeftArm', 'z', -22), ('LeftForeArm', 'x', -6), ('LeftHand', 'x', -55)],
                hips=(0, 0, -0.03))
make_action(arm, 'Ignis_Flame', [(t, flame_pose(j)) for t, j in [(0, 0), (0.1, 1.5), (0.2, -1), (0.3, 1.2), (0.4, -1.4), (0.5, 0)]])

# ---------- Fire Ball: carica nella mano destra, poi la lancia ----------
charge = pose([('Spine1', 'z', -24), ('Spine', 'x', 4),
               ('RightArm', 'y', 70), ('RightArm', 'x', 15), ('RightForeArm', 'y', 75), ('RightForeArm', 'x', -25),
               ('RightHand', 'x', 20),
               ('LeftArm', 'x', -80), ('LeftArm', 'z', -8), ('LeftForeArm', 'x', -10)])
make_action(arm, 'Ignis_FbCharge', [
    (0.00, REST),
    (0.15, charge),
    (0.40, pose([('Spine1', 'z', -28), ('Spine', 'x', 4),
                 ('RightArm', 'y', 72), ('RightArm', 'x', 18), ('RightForeArm', 'y', 78), ('RightForeArm', 'x', -28),
                 ('RightHand', 'x', 20),
                 ('LeftArm', 'x', -82), ('LeftArm', 'z', -8), ('LeftForeArm', 'x', -10)])),
])
make_action(arm, 'Ignis_Fireball', [
    (0.00, charge),
    (0.10, pose([('Spine1', 'z', 26), ('Spine', 'x', 10),
                 ('RightArm', 'x', -90), ('RightArm', 'z', 10), ('RightForeArm', 'x', -4), ('RightHand', 'x', -55),
                 ('LeftArm', 'x', 10), ('LeftForeArm', 'x', -110)])),
    (0.30, pose([('Spine1', 'z', 20), ('Spine', 'x', 8),
                 ('RightArm', 'x', -84), ('RightArm', 'z', 8), ('RightForeArm', 'x', -10), ('RightHand', 'x', -45),
                 ('LeftArm', 'x', 8), ('LeftForeArm', 'x', -100)])),
    (0.60, REST),
])

# ---------- Flame Pillar: indica il punto, poi alza il palmo come a far salire il fuoco ----------
make_action(arm, 'Ignis_Pillar', [
    (0.00, REST),
    (0.12, pose([('Spine1', 'x', 8), ('RightArm', 'x', -50), ('RightForeArm', 'x', -4), ('RightHand', 'x', 30),
                 ('LeftArm', 'y', -25), ('LeftForeArm', 'x', -40)])),
    (0.32, pose([('Spine1', 'x', -10), ('Head', 'x', -10),
                 ('RightArm', 'x', -150), ('RightForeArm', 'x', -10), ('RightHand', 'x', -60),
                 ('LeftArm', 'y', -30), ('LeftForeArm', 'x', -50)])),
    (0.42, pose([('Spine1', 'x', -8), ('Head', 'x', -8),
                 ('RightArm', 'x', -145), ('RightForeArm', 'x', -14), ('RightHand', 'x', -55),
                 ('LeftArm', 'y', -28), ('LeftForeArm', 'x', -45)])),
    (0.55, REST),
])

# ---------- Rocket Dash: chinato in avanti, braccia indietro come un razzo ----------
def dash_pose(j=0.0):
    return pose(crouch(22),
                [('Spine', 'x', 22 + j), ('Head', 'x', -18),
                 ('LeftUpLeg', 'x', -30), ('LeftLeg', 'x', 30), ('RightUpLeg', 'x', 18), ('RightLeg', 'x', 25),
                 ('RightArm', 'x', 55), ('RightArm', 'y', 18), ('RightForeArm', 'x', -15),
                 ('LeftArm', 'x', 55), ('LeftArm', 'y', -18), ('LeftForeArm', 'x', -15)])
make_action(arm, 'Ignis_Dash', [(0, dash_pose(0)), (0.15, dash_pose(3)), (0.3, dash_pose(0))])

# ---------- Meteor: si carica, si alza; in volo a pugni avanti ----------
make_action(arm, 'Ignis_MeteorUp', [
    (0.00, REST),
    (0.15, pose(crouch(42), [('Spine', 'x', 28), ('Head', 'x', -10),
                 ('RightArm', 'y', 25), ('RightArm', 'x', 20), ('RightForeArm', 'x', -30),
                 ('LeftArm', 'y', -25), ('LeftArm', 'x', 20), ('LeftForeArm', 'x', -30)])),
    (0.32, pose([('Spine', 'x', -12), ('Spine1', 'x', -8), ('Head', 'x', -30),
                 ('RightArm', 'y', 30), ('RightArm', 'x', 25), ('LeftArm', 'y', -30), ('LeftArm', 'x', 25),
                 ('RightLeg', 'x', 20), ('LeftLeg', 'x', 20)], hips=(0, 0, 0.05))),
    (0.60, pose([('Spine', 'x', -6), ('Head', 'x', -22),
                 ('RightArm', 'y', 40), ('RightArm', 'x', 15), ('RightForeArm', 'x', -40),
                 ('LeftArm', 'y', -40), ('LeftArm', 'x', 15), ('LeftForeArm', 'x', -40),
                 ('RightUpLeg', 'x', -30), ('RightLeg', 'x', 60), ('LeftUpLeg', 'x', -10), ('LeftLeg', 'x', 30)])),
])
def fly_pose(j=0.0):
    return pose([('Head', 'x', -45), ('Spine', 'x', -5),
                 ('RightArm', 'x', -168 + j), ('RightArm', 'y', 8), ('RightForeArm', 'x', -5),
                 ('LeftArm', 'x', -168 - j), ('LeftArm', 'y', -8), ('LeftForeArm', 'x', -5),
                 ('RightUpLeg', 'x', 8), ('RightLeg', 'x', 12 + j), ('LeftUpLeg', 'x', 4), ('LeftLeg', 'x', 18 - j)])
make_action(arm, 'Ignis_MeteorFly', [(0, fly_pose(0)), (0.2, fly_pose(3)), (0.4, fly_pose(0))])

arm.animation_data.action = None
bpy.ops.wm.save_as_mainfile(filepath='/home/claude/anim/ignis.blend')
print('OK', [a.name for a in bpy.data.actions if a.name.startswith('Ignis_')])
