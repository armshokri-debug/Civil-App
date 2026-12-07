"""Import pinned synthetic portraits and licensed photographs, then verify every asset.
No runtime external image service, no artificial enlargement.
"""
import hashlib, json, subprocess, tempfile
from pathlib import Path
from urllib.parse import quote
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageOps

root = Path(__file__).resolve().parents[1]
assets = root / 'public' / 'assets'
manifest = json.loads((root / 'scripts' / 'media-sources.json').read_text())
def valid(path, minimum):
    if not path.is_file():
        return False
    try:
        with Image.open(path) as im:
            im.load()
            return im.format == 'WEBP' and min(im.size) >= minimum
    except Exception:
        return False

def obtain(task):
    name,url,minimum,limit = task
    out = assets / (name + '.webp')
    if not valid(out, minimum):
        with tempfile.TemporaryDirectory() as td:
            raw = Path(td)/'source'
            subprocess.run(['curl','--fail','--silent','--show-error','--location','--retry','3','--retry-delay','2','--max-time','90','--proto','=https','--proto-redir','=https','--user-agent','CIVIL-Demo-Media/1.0 (licensed image import; github.com/armshokri-debug/Civil-App)',url,'-o',str(raw)],check=True)
            with Image.open(raw) as image:
                image = ImageOps.exif_transpose(image).convert('RGB')
                if min(image.size)<minimum:
                    raise ValueError(f'{name}: source too small {image.size}')
                # Restrict the long edge without pushing the short edge below the quality floor.
                factor = min(1,max(limit/max(image.size),minimum/min(image.size)))
                if factor<1:
                    image = image.resize(tuple(round(x*factor) for x in image.size), Image.Resampling.LANCZOS)
                image.save(out,format='WEBP',quality=90,method=6)
    if not valid(out,minimum):
        raise ValueError(f'{name}: validation failed')
    with Image.open(out) as im:
        print(f'PASS MEDIA {name}: {im.size} {out.stat().st_size} bytes {hashlib.sha256(out.read_bytes()).hexdigest()}',flush=True)
    return hashlib.sha256(out.read_bytes()).hexdigest()

tasks=[]
for p in manifest['portraits']:
    tasks.append(('portrait-'+p['id'],f"https://raw.githubusercontent.com/faker-js/assets-person-portrait/{manifest['portraitRevision']}/{p['sex']}/512/{p['index']}.jpg",512,512))
for p in manifest['products']:
    filename=p['file'].replace(' ','_')
    digest=hashlib.md5(filename.encode()).hexdigest()
    url=f'https://upload.wikimedia.org/wikipedia/commons/{digest[0]}/{digest[:2]}/{quote(filename,safe="")}'
    tasks.append(('catalog-'+p['id'],url,600,1100))
with ThreadPoolExecutor(max_workers=4) as pool:
    hashes=list(pool.map(obtain,tasks))
assert len(hashes)==21 and len(set(hashes))==21, 'Media must be distinct'
