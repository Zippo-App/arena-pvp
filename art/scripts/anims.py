import bpy, sys
sys.path.insert(0, '/home/claude/anim')
from posekit import *

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath='/home/claude/out/oren-per-blender.glb')
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
for a in bpy.data.actions:
    a.use_fake_user = True

REST = pose()

def guard(k=1.0):
    return [('RightArm', 'x', -25 * k), ('RightForeArm', 'x', -75 * k),
            ('LeftArm', 'x', -25 * k), ('LeftForeArm', 'x', -75 * k)]

def joined_up(k=1.0):  # braccia sopra la testa, mani unite
    return [('RightArm', 'x', -165 * k), ('RightArm', 'y', 14 * k), ('RightForeArm', 'x', -15 * k),
            ('LeftArm', 'x', -165 * k), ('LeftArm', 'y', -14 * k), ('LeftForeArm', 'x', -15 * k)]

# ---------- Rock Slab: calcio a terra, la roccia salta su, pugno ----------
slab = make_action(arm, 'Oren_Slab', [
    (0.00, REST),
    (0.12, pose(guard(), crouch(10, 'Left'),
                [('Spine', 'x', 6), ('RightUpLeg', 'x', -75), ('RightLeg', 'x', 85), ('RightFoot', 'x', -10)])),
    (0.20, pose(crouch(22, 'Left'),
                [('Spine', 'x', 14), ('Spine1', 'z', -18),
                 ('RightUpLeg', 'x', -32), ('RightLeg', 'x', 18), ('RightFoot', 'x', 14),
                 ('RightArm', 'x', 35), ('RightArm', 'y', 15), ('RightForeArm', 'x', -95),
                 ('LeftArm', 'x', -35), ('LeftForeArm', 'x', -60)], hips=(0, 0, -0.04))),
    (0.33, pose(crouch(24, 'Left'),
                [('Spine', 'x', 10), ('Spine1', 'z', -34),
                 ('RightUpLeg', 'x', -32), ('RightLeg', 'x', 20), ('RightFoot', 'x', 12),
                 ('RightArm', 'x', 50), ('RightArm', 'y', 25), ('RightForeArm', 'x', -110),
                 ('LeftArm', 'x', -60), ('LeftForeArm', 'x', -35)], hips=(0, 0, -0.04))),
    (0.43, pose(crouch(20, 'Left'),
                [('Spine', 'x', 12), ('Spine1', 'z', 28),
                 ('RightUpLeg', 'x', -30), ('RightLeg', 'x', 18), ('RightFoot', 'x', 12),
                 ('RightArm', 'x', -88), ('RightArm', 'z', 8), ('RightForeArm', 'x', -5),
                 ('LeftArm', 'x', 15), ('LeftForeArm', 'x', -110)], hips=(0, 0, -0.04))),
    (0.53, pose(crouch(16, 'Left'),
                [('Spine', 'x', 10), ('Spine1', 'z', 22),
                 ('RightUpLeg', 'x', -24), ('RightLeg', 'x', 14), ('RightFoot', 'x', 10),
                 ('RightArm', 'x', -80), ('RightForeArm', 'x', -10),
                 ('LeftArm', 'x', 10), ('LeftForeArm', 'x', -100)], hips=(0, 0, -0.03))),
    (0.75, REST),
])

# ---------- Stomping Ground: mani unite in alto, sbattute al suolo ----------
stomp = make_action(arm, 'Oren_Stomp', [
    (0.00, REST),
    (0.17, pose(joined_up(), [('Spine', 'x', -10), ('Spine1', 'x', -6), ('Head', 'x', -12)], hips=(0, 0, 0.04))),
    (0.22, pose(joined_up(1.02), [('Spine', 'x', -12), ('Spine1', 'x', -6), ('Head', 'x', -14)], hips=(0, 0, 0.05))),
    (0.30, pose(crouch(55), [('Spine', 'x', 45), ('Spine1', 'x', 22), ('Head', 'x', -28),
                ('RightArm', 'x', -78), ('RightArm', 'y', 18), ('LeftArm', 'x', -78), ('LeftArm', 'y', -18),
                ('RightForeArm', 'x', -5), ('LeftForeArm', 'x', -5)])),
    (0.36, pose(crouch(60), [('Spine', 'x', 50), ('Spine1', 'x', 22), ('Head', 'x', -30),
                ('RightArm', 'x', -74), ('RightArm', 'y', 18), ('LeftArm', 'x', -74), ('LeftArm', 'y', -18),
                ('RightForeArm', 'x', -5), ('LeftForeArm', 'x', -5)])),
    (0.52, pose(crouch(52), [('Spine', 'x', 42), ('Spine1', 'x', 18), ('Head', 'x', -28),
                ('RightArm', 'x', -72), ('RightArm', 'y', 16), ('LeftArm', 'x', -72), ('LeftArm', 'y', -16),
                ('RightForeArm', 'x', -10), ('LeftForeArm', 'x', -10)])),
    (0.75, REST),
])

# ---------- Wall: accovacciato, solleva il muro rialzandosi ----------
wall = make_action(arm, 'Oren_Wall', [
    (0.00, REST),
    (0.10, pose(crouch(58), [('Spine', 'x', 40), ('Spine1', 'x', 10), ('Head', 'x', -25),
                ('RightArm', 'x', -55), ('RightArm', 'y', -12), ('RightForeArm', 'x', -15),
                ('LeftArm', 'x', -55), ('LeftArm', 'y', 12), ('LeftForeArm', 'x', -15)])),
    (0.18, pose(crouch(55), [('Spine', 'x', 34), ('Spine1', 'x', 10), ('Head', 'x', -25),
                ('RightArm', 'x', -62), ('RightArm', 'y', -14), ('RightForeArm', 'x', -25),
                ('LeftArm', 'x', -62), ('LeftArm', 'y', 14), ('LeftForeArm', 'x', -25)])),
    (0.50, pose(crouch(10), [('Spine', 'x', -12), ('Spine1', 'x', -6), ('Head', 'x', -10),
                ('RightArm', 'x', -150), ('RightArm', 'y', -18), ('RightForeArm', 'x', -35),
                ('LeftArm', 'x', -150), ('LeftArm', 'y', 18), ('LeftForeArm', 'x', -35)])),
    (0.62, pose(crouch(12), [('Spine', 'x', -10), ('Spine1', 'x', -6), ('Head', 'x', -8),
                ('RightArm', 'x', -145), ('RightArm', 'y', -18), ('RightForeArm', 'x', -40),
                ('LeftArm', 'x', -145), ('LeftArm', 'y', 18), ('LeftForeArm', 'x', -40)])),
    (0.85, REST),
])

# ---------- Calcio al muro: dal calcio frontale Mixamo, accelerato ----------
kick = resample(arm, bpy.data.actions['Spartan_Kick'], 'Oren_WallKick', 0.25, 1.09, 1.4)

# ---------- Metal Skin: braccia incrociate, poi esplode in una posa di forza ----------
metal = make_action(arm, 'Oren_Metal', [
    (0.00, REST),
    (0.13, pose(crouch(14), [('Spine', 'x', 16), ('Head', 'x', 18),
                ('RightArm', 'x', -55), ('RightArm', 'z', 35), ('RightForeArm', 'x', -95),
                ('LeftArm', 'x', -55), ('LeftArm', 'z', -35), ('LeftForeArm', 'x', -95)])),
    (0.24, pose(crouch(20), [('Spine', 'x', -8), ('Spine1', 'x', -6), ('Head', 'x', -12),
                ('RightArm', 'y', 80), ('RightForeArm', 'y', 95),
                ('LeftArm', 'y', -80), ('LeftForeArm', 'y', -95)])),
    (0.50, pose(crouch(18), [('Spine', 'x', -6), ('Spine1', 'x', -6), ('Head', 'x', -10),
                ('RightArm', 'y', 76), ('RightForeArm', 'y', 100),
                ('LeftArm', 'y', -76), ('LeftForeArm', 'y', -100)])),
    (0.80, REST),
])

# ---------- Dig Dash: tuffo sotto terra e riemersione ----------
dig_in = make_action(arm, 'Oren_DigIn', [
    (0.00, REST),
    (0.07, pose(crouch(40), [('Spine', 'x', 35), ('RightArm', 'x', -110), ('RightArm', 'y', 12),
                ('LeftArm', 'x', -110), ('LeftArm', 'y', -12)])),
    (0.20, pose([('Spine', 'x', 10), ('RightArm', 'x', -170), ('RightArm', 'y', 12),
                 ('LeftArm', 'x', -170), ('LeftArm', 'y', -12),
                 ('RightUpLeg', 'x', 15), ('LeftUpLeg', 'x', 15)],
                hips=(0, -0.3, -1.25), hips_rot=[('Hips', 'x', 75)])),
])
dig_out = make_action(arm, 'Oren_DigOut', [
    (0.00, pose(joined_up(), hips=(0, 0, -1.6))),
    (0.15, pose(joined_up(), [('RightUpLeg', 'x', -55), ('RightLeg', 'x', 95),
                ('LeftUpLeg', 'x', -55), ('LeftLeg', 'x', 95)], hips=(0, 0, 0.35))),
    (0.27, pose(crouch(38), [('Spine', 'x', 22),
                ('RightArm', 'y', 45), ('RightForeArm', 'x', -30),
                ('LeftArm', 'y', -45), ('LeftForeArm', 'x', -30)])),
    (0.40, REST),
])

# ---------- Rock Tomp: evoca il macigno dal cielo e lo tira giu' ----------
tomp = make_action(arm, 'Oren_RockTomp', [
    (0.00, REST),
    (0.33, pose([('Spine', 'x', -18), ('Spine1', 'x', -8), ('Head', 'x', -35),
                 ('RightArm', 'x', -160), ('RightArm', 'y', -28), ('RightForeArm', 'x', -10),
                 ('LeftArm', 'x', -160), ('LeftArm', 'y', 28), ('LeftForeArm', 'x', -10)], hips=(0, 0, 0.03))),
    (0.47, pose([('Spine', 'x', -20), ('Spine1', 'x', -8), ('Head', 'x', -38),
                 ('RightArm', 'x', -165), ('RightArm', 'y', -30), ('RightForeArm', 'x', -5),
                 ('LeftArm', 'x', -165), ('LeftArm', 'y', 30), ('LeftForeArm', 'x', -5)], hips=(0, 0, 0.04))),
    (0.62, pose(crouch(28), [('Spine', 'x', 28), ('Spine1', 'x', 8), ('Head', 'x', -15),
                 ('RightArm', 'x', -70), ('RightArm', 'y', 10), ('RightForeArm', 'x', -5),
                 ('LeftArm', 'x', -70), ('LeftArm', 'y', -10), ('LeftForeArm', 'x', -5)])),
    (0.82, pose(crouch(26), [('Spine', 'x', 25), ('Spine1', 'x', 8), ('Head', 'x', -15),
                 ('RightArm', 'x', -62), ('RightArm', 'y', 10), ('RightForeArm', 'x', -10),
                 ('LeftArm', 'x', -62), ('LeftArm', 'y', -10), ('LeftForeArm', 'x', -10)])),
    (1.10, REST),
])

arm.animation_data.action = None
bpy.ops.wm.save_as_mainfile(filepath='/home/claude/anim/oren.blend')
print('OK', [a.name for a in bpy.data.actions])
