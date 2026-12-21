"""Piccolo kit per creare pose di Oren in Blender con rotazioni in assi del mondo.
Assi: Oren guarda verso -Y, la sua destra e' -X, l'alto e' +Z.
  x +  = piega in avanti (busto) / porta indietro un arto che punta in basso
  x -  = alza un braccio in avanti
  z +  = ruota verso la sinistra di Oren
"""
import bpy, math, mathutils
from mathutils import Matrix, Vector

AX = {'x': Vector((1, 0, 0)), 'y': Vector((0, 1, 0)), 'z': Vector((0, 0, 1))}
P = 'mixamorig:'
THIGH, SHIN = 0.40, 0.39


def bone(arm, n):
    return arm.pose.bones.get(P + n) or arm.pose.bones[n]


def crouch(a, side='both', foot=True):
    """piega le ginocchia di a gradi tenendo i piedi a terra; ritorna (ops, abbassamento in m)"""
    ops = []
    for s in (['Left', 'Right'] if side == 'both' else [side]):
        ops += [(s + 'UpLeg', 'x', -a), (s + 'Leg', 'x', 2 * a)]
        if foot:
            ops += [(s + 'Foot', 'x', -a)]
    drop = (THIGH + SHIN) * (1 - math.cos(math.radians(a)))
    return ops, drop


def pose(*parts, hips=(0, 0, 0), hips_rot=()):
    """unisce pezzi di posa: ciascuno lista di (osso, asse, gradi) oppure (lista, drop) da crouch"""
    ops = list(hips_rot)
    off = Vector(hips)
    for p in parts:
        if isinstance(p, tuple) and len(p) == 2 and isinstance(p[1], float):
            ops += p[0]
            off.z -= p[1]
        else:
            ops += p
    return {'ops': ops, 'hips': off}


def apply(arm, ps):
    for pb in arm.pose.bones:
        pb.matrix_basis.identity()
    bpy.context.view_layer.update()
    by = {}
    for (b, ax, deg) in ps['ops']:
        by.setdefault(b, []).append((ax, deg))
    for pb in arm.pose.bones:
        short = pb.name.replace(P, '')
        lst = by.get(short, [])
        if not lst and not (short == 'Hips' and ps['hips'].length):
            continue
        M = pb.matrix.copy()
        head = M.translation.copy()
        for ax, deg in lst:
            R = Matrix.Rotation(math.radians(deg), 4, AX[ax])
            M = Matrix.Translation(head) @ R @ Matrix.Translation(-head) @ M
        if short == 'Hips':
            M.translation = M.translation + ps['hips'] * 100.0  # armatura in cm
        pb.matrix = M
        bpy.context.view_layer.update()


def make_action(arm, name, keys, fps=30):
    """keys: lista di (secondi, posa). Crea un'azione con fake user."""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    prev = {}
    for t, ps in keys:
        f = t * fps
        apply(arm, ps)
        for pb in arm.pose.bones:
            q = pb.rotation_quaternion.copy()
            if pb.name in prev and prev[pb.name].dot(q) < 0:
                q.negate()
                pb.rotation_quaternion = q
            prev[pb.name] = q
            pb.keyframe_insert('rotation_quaternion', frame=f)
            pb.keyframe_insert('location', frame=f)
    return act


def resample(arm, src, name, t0, t1, speed, fps=30):
    """nuova azione = pezzo [t0,t1] di src, accelerato di speed (secondi della sorgente)"""
    arm.animation_data.action = src
    sc = bpy.context.scene
    frames = []
    n = int(round((t1 - t0) / speed * fps))
    for i in range(n + 1):
        ts = t0 + i * speed / fps
        fsrc = ts * fps
        sc.frame_set(int(math.floor(fsrc)), subframe=fsrc - math.floor(fsrc))
        frames.append({pb.name: (pb.rotation_quaternion.copy(), pb.location.copy()) for pb in arm.pose.bones})
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data.action = act
    for i, fr in enumerate(frames):
        for pb in arm.pose.bones:
            q, l = fr[pb.name]
            pb.rotation_quaternion = q
            pb.location = l
            pb.keyframe_insert('rotation_quaternion', frame=i)
            pb.keyframe_insert('location', frame=i)
    return act
