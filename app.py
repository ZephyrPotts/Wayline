import json, os, sys, time, platform, threading, urllib.request, urllib.parse
from pathlib import Path
import xml.etree.ElementTree as ET
import webview
from phones import Phones

VERSION = '3.3'
MAC = sys.platform == 'darwin'
# PyInstaller unpacks bundled files to sys._MEIPASS
UI = Path(getattr(sys, '_MEIPASS', Path(__file__).parent)) / 'ui'
if MAC:
    DATA = Path.home() / 'Library' / 'Application Support' / 'Wayline' / 'library.json'
elif os.name == 'nt':
    DATA = Path(os.environ.get('APPDATA', Path.home())) / 'Wayline' / 'library.json'
else:
    DATA = Path(os.environ.get('XDG_CONFIG_HOME', Path.home() / '.config')) / 'Wayline' / 'library.json'
AGENT = f'WaylineDesktop/{VERSION} ({"macOS" if MAC else "Windows"} route planner)'
lock = threading.Lock()
last = 0

def page():
    read = lambda name: (UI / name).read_text(encoding='utf8')
    html = read('index.html')
    for name in ['leaflet.css','style.css','leaflet.js','app.js']:
        html = html.replace('@@'+name, read(name))
    return html

def fetch(url):
    global last
    with lock:
        time.sleep(max(0, last + 1.2 - time.monotonic()))
        last = time.monotonic()
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':AGENT}), timeout=12) as response:
            return json.load(response)

def valid(points):
    if not 1 <= len(points) <= 50000 or not all(-85 <= a <= 85 and -180 <= b <= 180 for a,b in points):
        raise ValueError('Unsupported track')
    return points

class Bridge:
    def __init__(self):
        self._phones = Phones()

    def devices(self):
        return self._phones.call(self._phones.scan(), 16)

    def link_phone(self, key, code):
        return self._phones.call(self._phones.connect(key, code))

    def send_point(self, point):
        return self._phones.call(self._phones.update(point), 4)

    def unlink_phone(self):
        return self._phones.call(self._phones.disconnect(), 2)

    # whole-phone mode: changes the iPhone's own location (Apple developer location simulation)
    def sim_start(self, key):
        return self._phones.call(self._phones.sim_start(key), 180)

    def sim_point(self, point):
        return self._phones.call(self._phones.sim_update(point), 6)

    def sim_stop(self):
        return self._phones.call(self._phones.sim_stop(), 8)

    def shutdown(self):
        self.sim_stop()
        self.unlink_phone()

    def info(self):
        return {'version': VERSION, 'platform': 'macOS' if MAC else 'Windows' if os.name == 'nt' else platform.system()}

    def load(self):
        return json.loads(DATA.read_text('utf8')) if DATA.exists() else {}

    def save(self, state):
        DATA.parent.mkdir(exist_ok=True, parents=True)
        tmp = DATA.with_suffix('.tmp')
        tmp.write_text(json.dumps(state,allow_nan=False),'utf8')
        tmp.replace(DATA)

    def search(self, term):
        params = urllib.parse.urlencode(dict(q=term[:200],format='jsonv2',limit=5))
        return [[r['display_name'],float(r['lat']),float(r['lon'])] for r in fetch('https://nominatim.openstreetmap.org/search?'+params)]

    def roads(self, points, profile):
        if profile not in ('foot','bike','car') or len(points)>40:
            raise ValueError()
        coords = ';'.join(f'{b:.6f},{a:.6f}' for a,b in valid(points))
        data = fetch(f'https://routing.openstreetmap.de/routed-{profile}/route/v1/driving/{coords}?overview=full&geometries=geojson')
        return valid([[a,b] for b,a in data['routes'][0]['geometry']['coordinates']])

    def read_track(self):
        paths = webview.windows[0].create_file_dialog(webview.FileDialog.OPEN,file_types=('GPX files (*.gpx)',))
        if not paths:
            return
        with open(paths[0],'rb') as f:
            raw = f.read(8000001)
        if len(raw)>8000000 or b'<!DOCTYPE' in raw.replace(b'\0',b''):
            raise ValueError()
        xml = ET.fromstring(raw)
        for tag in ['trkpt','rtept','wpt']:
            pts = [[float(p.get('lat')),float(p.get('lon'))] for p in xml.iter() if p.tag.split('}')[-1]==tag]
            if pts:
                return valid(pts)
        raise ValueError()

    def write_track(self, points):
        path = webview.windows[0].create_file_dialog(webview.FileDialog.SAVE,save_filename='Wayline.gpx',file_types=('GPX files (*.gpx)',))
        if path:
            if isinstance(path, (tuple, list)):
                path = path[0]
            root = ET.Element('gpx', version='1.1',creator='Wayline',xmlns='http://www.topografix.com/GPX/1/1')
            seg = ET.SubElement(ET.SubElement(root,'trk'),'trkseg')
            for a,b in valid(points):
                ET.SubElement(seg,'trkpt',lat=str(a),lon=str(b))
            ET.ElementTree(root).write(path,encoding='utf-8',xml_declaration=True)
            return True

if __name__ == '__main__':
    bridge = Bridge()
    window = webview.create_window('Wayline', html=page(), js_api=bridge,
                          width=1320, height=860, min_size=(980, 680), background_color='#262a35')
    window.events.closed += bridge.shutdown
    if MAC:
        # WKWebView on macOS; pywebview picks the Cocoa backend by itself
        webview.start(user_agent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15 '+AGENT)
    else:
        webview.start(gui='edgechromium', user_agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 '+AGENT)

