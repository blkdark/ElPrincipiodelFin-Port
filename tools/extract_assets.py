import os
import re
import json
import zlib
import base64
import struct
from collections import defaultdict

ROOT_DIR = r"D:\GitProjects\ElPrincipioPort"
EPDF_DIR = os.path.join(ROOT_DIR, "El Principio del Fin - DOSBox", "C", "EPDF")
IMG_DIR = os.path.join(EPDF_DIR, "IMAGENES")
WEB_DIR = os.path.join(ROOT_DIR, "web")
os.makedirs(WEB_DIR, exist_ok=True)

def load_palette(co_path):
    data = open(co_path, 'rb').read()
    pal = []
    for i in range(16):
        r, g, b, _ = struct.unpack('<4B', data[12+i*4:16+i*4])
        pal.append(((r * 255) // 63, (g * 255) // 63, (b * 255) // 63))
    return pal

def decode_ggp_chunk(ggp_path):
    data = open(ggp_path, 'rb').read()
    w, h = struct.unpack('<HH', data[7:11])
    row_plane_bytes = (w + 7) // 8
    pixels = []
    pos = 11
    for _ in range(h):
        row = [0] * w
        for plane in range(4):
            p_data = data[pos : pos + row_plane_bytes]
            pos += row_plane_bytes
            bit_val = 1 << plane
            for x in range(w):
                if p_data[x >> 3] & (0x80 >> (x & 7)):
                    row[x] |= bit_val
        pixels.append(row)
    return w, h, pixels

def encode_png_bytes(w, h, rows, pal):
    raw = bytearray()
    for r in rows:
        raw.append(0)
        raw.extend(r)
    def chunk(ctype, cdata):
        return struct.pack('>I', len(cdata)) + ctype + cdata + struct.pack('>I', zlib.crc32(ctype + cdata) & 0xffffffff)
    ihdr = struct.pack('>IIBBBBB', w, h, 8, 3, 0, 0, 0)
    plte = bytearray()
    for r, g, b in pal:
        plte.extend((r, g, b))
    return (
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', ihdr)
        + chunk(b'PLTE', bytes(plte))
        + chunk(b'IDAT', zlib.compress(bytes(raw), 9))
        + chunk(b'IEND', b'')
    )

def qb_tokenize(text):
    tokens = []
    i = 0
    n = len(text)
    while i < n:
        while i < n and text[i] in ' \t\r\n\x1a':
            i += 1
        if i >= n:
            break
        if text[i] == ',':
            tokens.append('')
            i += 1
            continue
        if text[i] == '"':
            i += 1
            start = i
            while i < n and text[i] != '"' and text[i] not in '\r\n':
                i += 1
            val = text[start:i]
            if i < n and text[i] == '"':
                i += 1
            tokens.append(val)
            while i < n and text[i] in ' \t':
                i += 1
            if i < n and text[i] == ',':
                i += 1
        else:
            start = i
            while i < n and text[i] not in ',\r\n\x1a':
                i += 1
            val = text[start:i].strip()
            tokens.append(val)
            if i < n and text[i] == ',':
                i += 1
    return tokens

def parse_cond_and_actions(tokens, idx):
    conds = []
    while idx < len(tokens):
        c = tokens[idx]; idx += 1
        if c == 'X':
            break
        elif c in ('F', 'M'):
            conds.append([c, int(tokens[idx]), int(tokens[idx+1])])
            idx += 2
        elif c in ('P', 'NP', 'NC', 'N', 'C', 'E'):
            conds.append([c, int(tokens[idx])])
            idx += 1
        elif c == '0':
            pass
    actions = []
    while idx < len(tokens):
        a = tokens[idx]; idx += 1
        if a == 'X':
            break
        elif a == '':
            pass
        elif a in ('V', 'REDIAL', 'DXT', 'NEGRO', 'REST', 'FIN'):
            actions.append([a])
        elif a in ('T', 'I', 'C', 'A*', 'A', 'S', 'R', 'Q', 'W', 'M', 'F+', 'N', 'H'):
            actions.append([a, int(tokens[idx])])
            idx += 1
        elif a in ('E', 'TOCAR'):
            actions.append([a, tokens[idx]])
            idx += 1
        elif a in ('F', 'L', 'LL'):
            actions.append([a, int(tokens[idx]), int(tokens[idx+1])])
            idx += 2
        elif a == 'B':
            actions.append([a, int(tokens[idx]), int(tokens[idx+1]), tokens[idx+2]])
            idx += 3
        elif a == 'P':
            actions.append([a, int(tokens[idx]), int(tokens[idx+1]), int(tokens[idx+2]), int(tokens[idx+3]), tokens[idx+4].upper()])
            idx += 5
    return conds, actions, idx

def main():
    files = sorted(os.listdir(IMG_DIR))
    palettes = {}
    for f in files:
        if f.upper().endswith('CO.GGP'):
            palettes[f.upper()[:-6]] = load_palette(os.path.join(IMG_DIR, f))

    groups = defaultdict(list)
    for f in files:
        u = f.upper()
        if u.endswith('CO.GGP'):
            continue
        m = re.match(r'^(.+?)([123])\.GGP$', u)
        if m:
            prefix, part = m.group(1), int(m.group(2))
            groups[prefix].append((part, f))

    intro_callej_sprites = {
        'PIRUL1_', 'PIRUL2_', 'HADA1_', 'HADA2_', 'HADA3_',
        'BOCAD_', 'BOCA1_', 'NUBE', 'NUBE2_', 'RESER1_', 'RESER2_',
        'ROTUL1_', 'ROTUL3_', 'ROTUL4_', 'ROTUL5_', 'ROTUL6_', 'ROTUL7_'
    }

    images_b64 = {}
    image_dims = {}
    for prefix, parts in sorted(groups.items()):
        parts.sort()
        all_rows = []
        w = 0
        for _, fn in parts:
            cw, ch, crows = decode_ggp_chunk(os.path.join(IMG_DIR, fn))
            w = cw
            all_rows.extend(crows)
        h = len(all_rows)
        if prefix in palettes:
            pal = palettes[prefix]
        elif prefix in intro_callej_sprites:
            pal = palettes['CALLEJ']
        elif prefix == 'ROTUL2_':
            pal = [(0, 0, 0)] * 16
            pal[13] = (255, 255, 255)
        else:
            pal = palettes['COMUN']
        png_bytes = encode_png_bytes(w, h, all_rows, pal)
        images_b64[prefix] = "data:image/png;base64," + base64.b64encode(png_bytes).decode('ascii')
        image_dims[prefix] = [w, h]

    print(f"Encoded {len(images_b64)} logical GGP images.")

    def read_dat(fn):
        return qb_tokenize(open(os.path.join(EPDF_DIR, fn), 'rb').read().decode('cp850'))

    btoks = read_dat('BOTONES.DAT')
    botones = [None]
    for i in range(0, len(btoks), 4):
        botones.append([int(btoks[i]), int(btoks[i+1]), int(btoks[i+2]), int(btoks[i+3])])

    otoks = read_dat('OBJETOS.DAT')
    dtoks = read_dat('DESCRIP.DAT')
    objetos = [None]
    for i in range(406):
        oi = i * 7
        di = i * 2
        objetos.append({
            'id': i + 1,
            'x1': int(otoks[oi]),
            'y1': int(otoks[oi+1]),
            'x2': int(otoks[oi+2]),
            'y2': int(otoks[oi+3]),
            'pantalla': int(otoks[oi+4]),
            'nombre': otoks[oi+5],
            'accion': int(otoks[oi+6]),
            'descrip': dtoks[di+1]
        })

    itoks = read_dat('OBJINV.DAT')
    objinv = [None]
    for i in range(66):
        objinv.append({
            'id': i + 1,
            'nombre': itoks[i*2],
            'descrip': itoks[i*2 + 1]
        })

    mtoks = read_dat('MAPA.DAT')
    mapa = {}
    for i in range(0, len(mtoks), 3):
        mapa[int(mtoks[i])] = {
            'destino': int(mtoks[i+1]),
            'texto': mtoks[i+2]
        }

    inv_toks = read_dat('INVENTAR.DAT')
    inventar = [None]
    idx = 0
    while idx < len(inv_toks):
        acts = []
        while idx < len(inv_toks):
            a = inv_toks[idx]; idx += 1
            if a == 'X': break
            elif a == '': pass
            elif a in ('V', 'REDIAL', 'DXT', 'NEGRO', 'REST', 'FIN'): acts.append([a])
            elif a in ('T', 'I', 'C', 'A*', 'A', 'S', 'R', 'Q', 'W', 'M', 'F+', 'N', 'H'):
                acts.append([a, int(inv_toks[idx])]); idx += 1
            elif a in ('E', 'TOCAR'):
                acts.append([a, inv_toks[idx]]); idx += 1
            elif a in ('F', 'L', 'LL'):
                acts.append([a, int(inv_toks[idx]), int(inv_toks[idx+1])]); idx += 2
            elif a == 'B':
                acts.append([a, int(inv_toks[idx]), int(inv_toks[idx+1]), inv_toks[idx+2]]); idx += 3
            elif a == 'P':
                acts.append([a, int(inv_toks[idx]), int(inv_toks[idx+1]), int(inv_toks[idx+2]), int(inv_toks[idx+3]), inv_toks[idx+4].upper()]); idx += 5
        inventar.append(acts)

    def parse_obj_rules(fn):
        toks = read_dat(fn)
        rules = []
        idx = 0
        while idx < len(toks):
            oid = int(toks[idx]); idx += 1
            conds, acts, idx = parse_cond_and_actions(toks, idx)
            rules.append({'obj': oid, 'conds': conds, 'actions': acts})
        return rules

    abrir = parse_obj_rules('ABRIR.DAT')
    empujar = parse_obj_rules('EMPUJAR.DAT')

    atoks = read_dat('ACTUAR.DAT')
    actuar = []
    idx = 0
    while idx < len(atoks):
        tipo = atoks[idx]; oid = int(atoks[idx+1]); idx += 2
        conds, acts, idx = parse_cond_and_actions(atoks, idx)
        actuar.append({'tipo': tipo, 'obj': oid, 'conds': conds, 'actions': acts})

    ftoks = read_dat('FLAGS.DAT')
    flags_rules = []
    idx = 0
    while idx < len(ftoks):
        oid = int(ftoks[idx]); acc = ftoks[idx+1]; idx += 2
        conds, acts, idx = parse_cond_and_actions(ftoks, idx)
        flags_rules.append({'obj': oid, 'accion': acc, 'conds': conds, 'actions': acts})

    ntoks = read_dat('NUMEROS.DAT')
    numeros = []
    idx = 0
    while idx < len(ntoks):
        num_s = ntoks[idx]; idx += 1
        conds, acts, idx = parse_cond_and_actions(ntoks, idx)
        numeros.append({'num': num_s, 'conds': conds, 'actions': acts})

    def parse_pair_rules(fn):
        toks = read_dat(fn)
        rules = []
        idx = 0
        while idx < len(toks):
            obj1 = int(toks[idx]); idx += 1
            targets = []
            while idx < len(toks):
                t = int(toks[idx]); idx += 1
                if t == 0: break
                targets.append(t)
            conds, acts, idx = parse_cond_and_actions(toks, idx)
            rules.append({'obj1': obj1, 'targets': targets, 'conds': conds, 'actions': acts})
        return rules

    dar = parse_pair_rules('DAR.DAT')
    usos = parse_pair_rules('USOS.DAT')

    htoks = read_dat('HABLAR.DAT')
    hablar = []
    idx = 0
    while idx < len(htoks):
        oid = int(htoks[idx]); nom = htoks[idx+1]; idx += 2
        conds = []
        while idx < len(htoks):
            c = htoks[idx]; idx += 1
            if c == 'X': break
            elif c in ('F', 'M'):
                conds.append([c, int(htoks[idx]), int(htoks[idx+1])]); idx += 2
            elif c in ('P', 'NP', 'NC', 'N', 'C', 'E'):
                conds.append([c, int(htoks[idx])]); idx += 1
        linea = int(htoks[idx]); idx += 1
        hablar.append({'obj': oid, 'nombre': nom, 'conds': conds, 'linea': linea})

    def parse_dialog_file(fn):
        toks = read_dat(fn)
        lines = [None]
        for i in range(0, len(toks), 3):
            lines.append({
                'texto': toks[i],
                'sig': int(toks[i+1]),
                'cod': int(toks[i+2])
            })
        return lines

    dialogo = parse_dialog_file('DIALOGO.DAT')
    telefono = parse_dialog_file('TELEFONO.DAT')

    dep_lines = [l.strip() for l in open(os.path.join(EPDF_DIR, 'DIGITAL.DEP'), 'rb').read().decode('cp850').splitlines() if l.strip()]
    digital_dep = [[int(x) for x in l.split(',')] for l in dep_lines]

    snds = {}
    for f in os.listdir(EPDF_DIR):
        if f.upper().endswith('.SND'):
            raw_snd = open(os.path.join(EPDF_DIR, f), 'rb').read().decode('cp850')
            notes = [l.strip() for l in raw_snd.splitlines() if l.strip() and not l.strip().startswith('&')]
            snds[f.upper()[:-4]] = " ".join(notes)

    bundle = {
        'images': images_b64,
        'dims': image_dims,
        'palettes': palettes,
        'botones': botones,
        'objetos': objetos,
        'objinv': objinv,
        'mapa': mapa,
        'inventar': inventar,
        'abrir': abrir,
        'empujar': empujar,
        'actuar': actuar,
        'flags_rules': flags_rules,
        'numeros': numeros,
        'dar': dar,
        'usos': usos,
        'hablar': hablar,
        'dialogo': dialogo,
        'telefono': telefono,
        'digital_dep': digital_dep,
        'snds': snds,
    }

    js_path = os.path.join(WEB_DIR, "assets_data.js")
    with open(js_path, 'w', encoding='utf-8') as f:
        f.write("window.EPDF_ASSETS = ")
        json.dump(bundle, f, ensure_ascii=False, separators=(',', ':'))
        f.write(";\n")
    print(f"Wrote {js_path} ({os.path.getsize(js_path) / (1024*1024):.2f} MB)")

if __name__ == '__main__':
    main()
