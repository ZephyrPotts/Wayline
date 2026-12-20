"""Read paired device labels and exchange test inputs with the selected development app."""
import asyncio
import sys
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
        self.loop = asyncio.new_event_loop()
        threading.Thread(target=self.loop.run_forever, daemon=True).start()

    def call(self, coro, seconds=8):
        with self.lock:
            f = asyncio.run_coroutine_threadsafe(asyncio.wait_for(coro, seconds), self.loop)
            try:
                return f.result(seconds + 1)
            except Exception:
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

