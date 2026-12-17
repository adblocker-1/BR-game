# Blender: build one normalized weapon GLB. Config JSON passed as arg.
import bpy,sys,os,json,math,mathutils,bmesh
cfg=json.loads(sys.argv[sys.argv.index('--')+1])
SRC=cfg.get('srcdir','.')
src=os.path.join(SRC,cfg['src']); out=cfg['out']
ext=os.path.splitext(src)[1].lower()
bpy.ops.wm.read_factory_settings(use_empty=True)
if ext=='.blend': bpy.ops.wm.open_mainfile(filepath=src)
elif ext=='.fbx': bpy.ops.import_scene.fbx(filepath=src)
elif ext=='.obj': bpy.ops.wm.obj_import(filepath=src)
else: bpy.ops.import_scene.gltf(filepath=src)
sc=bpy.context.scene
for im in bpy.data.images:
    for k,p in cfg.get('imgmap',{}).items():
        if im.name==k: im.filepath=os.path.join(SRC,p); im.reload()
keep=cfg.get('keep'); drop=cfg.get('drop',[])
offs=cfg.get('offset',{})
for o in list(sc.objects):
    if o.type!='MESH' or (keep and o.name not in keep) or any(d in o.name for d in drop):
        bpy.data.objects.remove(o,do_unlink=True)
bpy.context.view_layer.update()
ms=[o for o in sc.objects]
for o in ms:
    o.hide_set(False); o.hide_viewport=False; o.hide_render=False
    # bake world transform + modifiers into mesh (except armature)
    for m in list(o.modifiers):
        if m.type=='ARMATURE': o.modifiers.remove(m)
    dg=bpy.context.evaluated_depsgraph_get()
    me=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
    me.transform(o.matrix_world)
    if o.name in offs: me.transform(mathutils.Matrix.Translation(offs[o.name]))
    o.modifiers.clear(); o.parent=None
    o.data=me; o.matrix_world=mathutils.Matrix.Identity(4)
# join
bpy.ops.object.select_all(action='DESELECT')
for o in ms: o.select_set(True)
bpy.context.view_layer.objects.active=ms[0]
if len(ms)>1: bpy.ops.object.join()
ob=bpy.context.view_layer.objects.active
ob.name=cfg['name']
me=ob.data
# remove loose verts/edges and tiny stray islands
bm=bmesh.new(); bm.from_mesh(me)
loose=[v for v in bm.verts if not v.link_faces]
bmesh.ops.delete(bm,geom=loose,context='VERTS')
bm.to_mesh(me); bm.free()
dm=cfg.get('dropmat',[])
if dm:
    bm=bmesh.new(); bm.from_mesh(me)
    idx=[i for i,sl in enumerate(ob.material_slots) if sl.material and sl.material.name in dm]
    bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.material_index in idx],context='FACES')
    bm.to_mesh(me); bm.free()
# rotation (euler deg XYZ) then scale/position
R=mathutils.Euler([math.radians(a) for a in cfg.get('rot',[0,0,0])],'XYZ').to_matrix().to_4x4()
me.transform(R)
if cfg.get('align'):
    import numpy as np
    P=np.array([v.co[:] for v in me.vertices]); P=P-P.mean(0)
    # angle in YZ plane of principal axis
    C=np.cov(P[:,1:].T); w,V=np.linalg.eigh(C); a=V[:,1]
    ang=math.atan2(a[1],a[0])
    ang=(ang+math.pi/2)%math.pi-math.pi/2
    me.transform(mathutils.Matrix.Rotation(-ang,4,'X'))
    print('align deg',math.degrees(ang))
if cfg.get('mirror'): me.transform(mathutils.Matrix.Scale(-1,4,(1,0,0))); me.flip_normals()
vs=[v.co for v in me.vertices]
mn=mathutils.Vector([min(v[i] for v in vs) for i in range(3)]); mx=mathutils.Vector([max(v[i] for v in vs) for i in range(3)])
# raw: scale so that length (Y in blender = -Z three) equals cfg length
L=mx.y-mn.y
s=cfg.get('length',L)/L
me.transform(mathutils.Matrix.Scale(s,4))
c=(mn+mx)/2*s
me.transform(mathutils.Matrix.Translation(-c))
for (x0,x1,y0,y1,z0,z1) in cfg.get('cut',[]):
    bm=bmesh.new(); bm.from_mesh(me)
    kill=[]
    for f in bm.faces:
        p=f.calc_center_median(); X,Y,Z=p.x,p.z,-p.y
        if x0<=X<=x1 and y0<=Y<=y1 and z0<=Z<=z1: kill.append(f)
    bmesh.ops.delete(bm,geom=kill,context='FACES'); bm.to_mesh(me); bm.free()
    print('cut',len(kill))
sh=cfg.get('shift',[0,0,0])
me.transform(mathutils.Matrix.Translation((sh[0],-sh[2],sh[1])))
me.update()
# fix normals
if cfg.get('recalc'):
    bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
# decimate
tgt=cfg.get('tris')
n=sum(len(p.vertices)-2 for p in me.polygons)
if tgt and n>tgt:
    m=ob.modifiers.new('d','DECIMATE'); m.ratio=tgt/n; m.use_collapse_triangulate=True
    bpy.ops.object.modifier_apply(modifier='d')
# material overrides by name -> class
cls=cfg.get('classes',{})
KIND={'metal':((0.055,0.058,0.065),0.85,0.38),'metallight':((0.33,0.33,0.35),0.9,0.3),'polymer':((0.03,0.03,0.035),0.0,0.62),
      'olive':((0.13,0.125,0.075),0.0,0.6),'wood':((1,1,1),0.0,0.55),'darkwood':((0.55,0.5,0.5),0.0,0.55),'glass':((0.1,0.12,0.14),0.2,0.1)}
WOOD=os.path.join(SRC,'acg/Wood049/Wood049_1K-JPG_Color.jpg')
done={}
for i,slot in enumerate(ob.material_slots):
    mat=slot.material
    if not mat: continue
    k=cls.get(mat.name)
    if not k: continue
    if k in done: slot.material=done[k]; continue
    m=bpy.data.materials.new('kumo_'+k); m.use_nodes=True
    nt=m.node_tree; b=nt.nodes['Principled BSDF']
    col,met,rough=KIND[k]
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Metallic'].default_value=met; b.inputs['Roughness'].default_value=rough
    if 'wood' in k:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(WOOD)
        if k=='darkwood':
            mix=nt.nodes.new('ShaderNodeMix'); mix.data_type='RGBA'; mix.blend_type='MULTIPLY'; mix.inputs[0].default_value=1
            nt.links.new(t.outputs[0],mix.inputs[6]); mix.inputs[7].default_value=(*col,1); nt.links.new(mix.outputs[2],b.inputs['Base Color'])
        else: nt.links.new(t.outputs[0],b.inputs['Base Color'])
    slot.material=m; done[k]=m
# UVs for untextured
if cfg.get('uv'):
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=cfg.get('uvsize',0.3)); bpy.ops.object.mode_set(mode='OBJECT')
ts=cfg.get('texsize',1024)
for im in bpy.data.images:
    if im.size[0]>ts or im.size[1]>ts:
        f=ts/max(im.size[0],im.size[1]); im.scale(max(1,int(im.size[0]*f)),max(1,int(im.size[1]*f)))
n=sum(len(p.vertices)-2 for p in me.polygons)
vs=[v.co for v in me.vertices]
mn=[round(min(v[i] for v in vs),3) for i in range(3)]; mx=[round(max(v[i] for v in vs),3) for i in range(3)]
print('XX',cfg['name'],'tris',n,'bb',mn,mx,'mats',[s.material.name if s.material else None for s in ob.material_slots])
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_yup=True,export_apply=True,export_cameras=False,export_lights=False,export_image_format='AUTO',export_tangents=False)
