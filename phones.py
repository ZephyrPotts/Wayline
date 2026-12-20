"""Read paired device labels and exchange test inputs with the selected development app."""
import asyncio
import os
import sys
import time
import traceback
from pathlib import Path

LOG = (Path(os.environ.get('APPDATA', Path.home())) / 'Wayline' / 'wayline.log') if os.name == 'nt' \
    else Path.home() / 'Library' / 'Logs' / 'Wayline.log' if sys.platform == 'darwin' \
    else Path.home() / '.wayline.log'


def log_error(where, error):
    """Keep the full traceback so problems on a real phone can be diagnosed."""
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG, 'a', encoding='utf8') as f:
            f.write(f"\n--- {time.strftime('%Y-%m-%d %H:%M:%S')} {where}\n")
            f.write(''.join(traceback.format_exception(type(error), error, error.__traceback__)))
    except Exception:
        pass


def short(error):
    text = f'{type(error).__name__}: {error}'.strip()
    return text if len(text) < 220 else text[:217] + '...'
import json
import secrets
import threading

from pymobiledevice3.lockdown import create_using_usbmux
from pymobiledevice3.usbmux import list_devices

class Phones:
    def __init__(self):
        self.lock = threading.Lock()
        self.targets = {}
        self.writer = None
        self.sim = None  # (tunnel, dvt, location) while whole-phone mode is on
        self.loop = asyncio.new_event_loop()
        threading.Thread(target=self.loop.run_forever, daemon=True).start()

    def call(self, coro, seconds=8):
        with self.lock:
            f = asyncio.run_coroutine_threadsafe(asyncio.wait_for(coro, seconds), self.loop)
            try:
                return f.result(seconds + 1)
            except BaseException as error:
                log_error('call', error)
                f.cancel()
                if sys.platform == 'darwin':
                    return {'error': 'Unlock the phone and check the USB cable.'}
                return {'error': 'Unlock the phone, check the USB cable and refresh Apple Devices.'}

    async def scan(self):
        try:
            devices = await asyncio.wait_for(list_devices(), 3)
        except Exception:
            if sys.platform == 'darwin':
                return {'error': 'Connect the iPhone by USB, unlock it and tap Trust This Computer.'}
            return {'error': 'Open Apple Devices for Windows and check Apple Mobile Device Service.'}
        result = []
        targets = {}
        old = {item: key for key, item in self.targets.items()}
        for d in devices:
            target = (d.serial, d.connection_type)
            key = old.get(target) or secrets.token_hex(8)
            targets[key] = target
            info = dict(key=key, transport='USB' if d.is_usb else 'Wi-Fi',
                        model='Apple device', name='Unlock to identify', version='', paired=False, developer=None)
            try:
                async with asyncio.timeout(4):
                    async with await create_using_usbmux(serial=d.serial, connection_type=d.connection_type,
                                                         autopair=False) as dev:
                        values = dev.short_info
                        if values.get('DeviceClass') not in (None, 'iPhone'):
                            continue
                        info.update(model=dev.display_name or dev.product_type or 'iPhone',
                                    name=values.get('DeviceName') or 'iPhone',
                                    version=dev.product_version, paired=dev.paired)
                        if dev.paired:
                            info['developer'] = await dev.get_value(domain='com.apple.security.mac.amfi',
                                                                    key='DeveloperModeStatus')
            except Exception:
                pass
            result.append(info)
        self.targets = targets
        return {'devices': sorted(result, key=lambda item: item['transport'] != 'USB')}

    async def usb(self, key):
        serial, transport = self.targets[key]
        if transport != 'USB':
            raise ValueError('USB required')
        return await create_using_usbmux(serial=serial, connection_type='USB', autopair=False)

    async def connect(self, key, code):
        if not isinstance(code, str) or not code.isascii() or not code.isdigit() or len(code)!=6:
            return {'error': 'Enter the six digits shown in your test app.'}
        await self.disconnect()
        async with await self.usb(key) as dev:
            if not dev.paired:
                return {'error':'Trust this computer on the iPhone first.'}
            try:
                sock = await dev.service.mux_device.connect(49737)
                self.reader, self.writer = await asyncio.open_connection(sock=sock, limit=512)
                self.writer.write(('WAYLINE3 '+code+'\n').encode())
                await self.writer.drain()
                reply = json.loads(await asyncio.wait_for(self.reader.readline(), 4))
                if reply.get('wayline') != 3:
                    raise ValueError()
                base = reply.get('base')
                if base is not None:
                    a, b = map(float, base)
                    if not (-85 <= a <= 85 and -180 <= b <= 180):
                        raise ValueError()
                    base = [a, b]
                app = reply.get('app')
                if not isinstance(app,str) or not app.strip() or len(app)>160:
                    raise ValueError()
                return {'base': base, 'app': app}
            except (Exception, asyncio.CancelledError) as error:
                self.drop()
                if isinstance(error, asyncio.CancelledError):
                    raise
                return {'error': 'Open the app’s Wayline test panel on your phone and check the code.'}

    def drop(self):
        if self.writer:
            self.writer.close()
            self.writer = None

    async def update(self, point):
        try:
            if point is None:
                value = 'reset'
            else:
                a, b = map(float, point)
                if not (-85 <= a <= 85 and -180 <= b <= 180):
                    raise ValueError()
                value = [a, b]
            self.writer.write(json.dumps(value).encode()+b'\n')
            await self.writer.drain()
            if await asyncio.wait_for(self.reader.readline(), 2) != b'ok\n':
                raise ConnectionError()
            return {'ok': True}
        except (Exception, asyncio.CancelledError):
            self.drop()
            return {'error': 'Test disconnected. Keep your test app open and reconnect by USB.'}

    async def disconnect(self):
        try:
            if self.writer:
                self.writer.write(b'"stop"\n')
                await self.writer.drain()
        finally:
            self.drop()
        return {'ok': True}



    # ---------- whole-phone mode ----------
    # Uses Apple's developer location simulation, the same feature as Xcode's
    # "Simulate Location". It lasts while Wayline holds the connection and ends
    # when Wayline stops it or closes, so the phone returns to its real GPS.

    async def sim_start(self, key):
        try:
            return await self._sim_start(key)
        except BaseException as error:
            log_error('sim_start', error)
            if isinstance(error, asyncio.CancelledError):
                return {'error': 'Starting took too long. Unlock the iPhone and try again.'}
            return {'error': 'Could not start (' + short(error) + '). Full details are in ' + str(LOG)}

    async def _sim_start(self, key):
        from pymobiledevice3.remote.rsd_tunnel import PreferredRsdTunnel
        from pymobiledevice3.services.mobile_image_mounter import auto_mount
        from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider
        from pymobiledevice3.services.dvt.instruments.location_simulation import LocationSimulation
        from pymobiledevice3.exceptions import AlreadyMountedError, DeveloperModeIsNotEnabledError, DeveloperModeError
        await self.sim_stop()
        await self.disconnect()
        if key not in self.targets:
            return {'error': 'Choose your iPhone first, then try again.'}
        serial, transport = self.targets[key]
        if transport != 'USB':
            return {'error': 'Connect the iPhone with a USB cable for whole-phone mode.'}
        tunnel = dvt = loc = None
        step = 'connect'
        try:
            tunnel = PreferredRsdTunnel(serial=serial, autopair=False)
            rsd = await tunnel.aopen()
            step = 'mount'
            try:
                await auto_mount(rsd)
            except AlreadyMountedError:
                pass
            step = 'start'
            dvt = DvtProvider(rsd)
            await dvt.__aenter__()
            loc = LocationSimulation(dvt)
            await loc.__aenter__()
            self.sim = (tunnel, dvt, loc)
            return {'ok': True, 'version': rsd.product_version}
        except (DeveloperModeIsNotEnabledError, DeveloperModeError):
            msg = 'Turn on Developer Mode on the iPhone (Settings, Privacy & Security, Developer Mode), restart it, then try again.'
        except BaseException as error:
            if isinstance(error, asyncio.CancelledError):
                await self._close(tunnel, dvt, loc)
                raise
            log_error('sim_start/' + step, error)
            text = str(error).lower()
            if 'developer mode' in text:
                msg = 'Turn on Developer Mode on the iPhone (Settings, Privacy & Security, Developer Mode), restart it, then try again.'
            elif step == 'connect':
                msg = 'Could not connect to the iPhone (' + short(error) + '). Unlock it, keep it plugged in and tap Trust if asked.'
            elif step == 'mount':
                msg = 'Could not load Apple\u2019s developer tools onto the iPhone (' + short(error) + '). Check your internet, unlock the phone and try again.'
            else:
                msg = 'The iPhone refused location simulation (' + short(error) + ').'
        await self._close(tunnel, dvt, loc)
        return {'error': msg}

    async def _close(self, tunnel, dvt, loc):
        for part, name in ((loc, 'loc'), (dvt, 'dvt')):
            if part is not None:
                try:
                    await part.__aexit__(None, None, None)
                except Exception:
                    pass
        if tunnel is not None:
            try:
                await tunnel.aclose()
            except Exception:
                pass

    async def sim_update(self, point):
        if not self.sim:
            return {'error': 'Whole-phone mode stopped. Start it again from the phone button.'}
        loc = self.sim[2]
        try:
            if point is None:
                await loc.clear()
            else:
                a, b = map(float, point)
                if not (-85 <= a <= 85 and -180 <= b <= 180):
                    raise ValueError()
                await loc.set(a, b)
            return {'ok': True}
        except (Exception, asyncio.CancelledError):
            sim, self.sim = self.sim, None
            await self._close(*sim)
            return {'error': 'Lost the iPhone. Unlock it, check the cable and start again.'}

    async def sim_stop(self):
        if self.sim:
            sim, self.sim = self.sim, None
            try:
                await asyncio.wait_for(sim[2].clear(), 4)
            except Exception:
                pass
            await self._close(*sim)
        return {'ok': True}
