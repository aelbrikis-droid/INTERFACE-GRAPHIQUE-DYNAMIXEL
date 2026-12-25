"""
Serveur Python - Système de pilotage DYNAMIXEL AX-12A
=====================================================
 Navigateur  <--HTTP/SSE-->  server.py  <--USB série-->  Arduino  <--1 fil-->  AX-12A

Le serveur construit les trames du protocole Dynamixel 1.0, les envoie à l'Arduino
("PKT <hex>\\n"), lit la réponse ("RSP <hex>\\n"), décode le statut du servo et
pousse en temps réel (Server-Sent Events) : télémétrie + trames TX/RX.

Lancement :  python server.py            (puis http://localhost:5000)
Options   :  --host 0.0.0.0 --port 5000
Le port "SIMULATION" permet de tester l'interface sans matériel.
"""
import argparse
import json
import math
import queue
import random
import threading
import time

from flask import Flask, Response, jsonify, request, send_from_directory

try:
    import serial
    import serial.tools.list_ports
except ImportError:  # pyserial absent -> simulation seulement
    serial = None

# ----------------------------------------------------------------------------
# Protocole Dynamixel 1.0 (AX-12A)
# ----------------------------------------------------------------------------
INST = {0x01: "PING", 0x02: "READ", 0x03: "WRITE", 0x04: "REG_WRITE",
        0x05: "ACTION", 0x06: "FACTORY_RESET", 0x83: "SYNC_WRITE"}
ADDR = {3: "ID", 4: "BAUD", 6: "CW_LIMIT", 8: "CCW_LIMIT", 24: "TORQUE_EN",
        25: "LED", 30: "GOAL_POS", 32: "MOVING_SPEED", 34: "TORQUE_LIMIT",
        36: "PRESENT_POS", 38: "PRESENT_SPEED", 40: "PRESENT_LOAD",
        42: "PRESENT_VOLT", 43: "PRESENT_TEMP"}
ERR_BITS = ["Input voltage", "Angle limit", "Overheating", "Range",
            "Checksum", "Overload", "Instruction"]
POS_MAX = 1023
DEG_RANGE = 300.0


def checksum(body):
    return (~sum(body)) & 0xFF


def build_packet(dxl_id, instr, params=()):
    body = [dxl_id, len(params) + 2, instr, *params]
    return bytes([0xFF, 0xFF, *body, checksum(body)])


def extract_status_packet(data, tx_pkt=None):
    """Extrait la trame de statut Dynamixel 1.0 valide (ignore les octets d'écho TX en tête)."""
    expected_id = tx_pkt[2] if tx_pkt and len(tx_pkt) >= 3 else None
    n = len(data)
    best = None
    for i in range(n - 5):
        if data[i] == 0xFF and data[i + 1] == 0xFF:
            dxl_id = data[i + 2]
            length = data[i + 3]
            if length < 2 or dxl_id == 0xFF:
                continue
            end = i + 4 + length
            if end <= n:
                cand = data[i:end]
                if tx_pkt and cand == tx_pkt:
                    continue
                if checksum(cand[2:-1]) == cand[-1]:
                    if expected_id is None or dxl_id == expected_id:
                        best = cand
    return best if best is not None else data


def decode_packet(data, bus_baud, is_status):
    """Décode une trame pour l'affichage (analyse de trame)."""
    d = {"hex": " ".join(f"{b:02X}" for b in data), "bytes": len(data),
         "bit_us": round(1e6 / bus_baud, 3),
         "duration_us": round(len(data) * 10 * 1e6 / bus_baud, 1)}
    if len(data) < 6 or data[0] != 0xFF or data[1] != 0xFF:
        d.update(ok=False, info="Trame invalide")
        return d
    d["id"] = data[2]
    d["length"] = data[3]
    d["ok"] = checksum(data[2:-1]) == data[-1]
    d["checksum"] = data[-1]
    params = list(data[5:-1])
    if is_status:
        err = data[4]
        d["error"] = err
        errs = [n for i, n in enumerate(ERR_BITS) if err & (1 << i)]
        d["info"] = "STATUS " + ("OK" if not errs else "ERR: " + ", ".join(errs))
        d["params"] = params
    else:
        name = INST.get(data[4], f"0x{data[4]:02X}")
        info = name
        if data[4] in (2, 3) and params:
            a = params[0]
            info += f" @{a} ({ADDR.get(a, '?')})"
            info += f" len={params[1]}" if data[4] == 2 else f" data={params[1:]}"
        d["info"] = info
        d["params"] = params
    return d


# ----------------------------------------------------------------------------
# Servo simulé (mode SIMULATION)
# ----------------------------------------------------------------------------
class SimServo:
    def __init__(self, dxl_id):
        self.r = bytearray(50)
        self.r[3] = dxl_id
        self.r[4] = 1
        self.r[8:10] = POS_MAX.to_bytes(2, "little")
        self.pos = 512.0
        self.r[30:32] = (512).to_bytes(2, "little")
        self.moving = False
        self.cur_speed = 0
        self.t = time.time()
        self.temp = 32.0

    def u16(self, a):
        return self.r[a] | (self.r[a + 1] << 8)

    def step(self):
        now = time.time()
        dt, self.t = now - self.t, now
        torque = self.r[24]
        cw, ccw = self.u16(6), self.u16(8)
        wheel = cw == 0 and ccw == 0
        sp = self.u16(32)
        mag = sp & 0x3FF
        if torque and wheel:
            units_s = mag * 2.27  # 0.111 rpm * 6 deg/s * 3.41 pas/deg
            self.pos = (self.pos + (-1 if sp & 0x400 else 1) * units_s * dt) % 1024
            self.cur_speed = sp
            self.moving = mag > 0
        elif torque:
            goal = self.u16(30)
            units_s = (mag or 1023) * 2.27
            diff = goal - self.pos
            move = max(-units_s * dt, min(units_s * dt, diff))
            self.pos += move
            self.moving = abs(diff) > 1
            v = int(min(1023, abs(move) / dt / 2.27)) if self.moving and dt else 0
            self.cur_speed = v | (0 if move >= 0 else 0x400)
        else:
            self.moving, self.cur_speed = False, 0
        self.temp += ((32 + (6 if self.moving else 0)) - self.temp) * 0.01
        load = (min(300, abs(int(self.cur_speed & 0x3FF)) // 2 + random.randint(0, 8))
                if self.moving else random.randint(0, 6))
        self.r[36:38] = int(max(0, min(POS_MAX, self.pos))).to_bytes(2, "little")
        self.r[38:40] = int(self.cur_speed).to_bytes(2, "little")
        self.r[40:42] = (load | (0x400 if self.cur_speed & 0x400 else 0)).to_bytes(2, "little")
        self.r[42] = 120 + random.randint(-1, 1)
        self.r[43] = int(self.temp)

    def handle(self, pkt):
        dxl_id, instr, params = pkt[2], pkt[4], list(pkt[5:-1])
        self.step()
        out = []
        if instr == 0x02:
            a, n = params[0], params[1]
            out = list(self.r[a:a + n])
        elif instr == 0x03:
            a = params[0]
            data = params[1:]
            self.r[a:a + len(data)] = bytes(data)
        return build_packet(dxl_id, 0x00, out)


# ----------------------------------------------------------------------------
# Passerelle Arduino
# ----------------------------------------------------------------------------
class Bridge:
    def __init__(self):
        self.lock = threading.Lock()
        self.ser = None
        self.sim = False
        self.sims = {}
        self.port = None
        self.bus_baud = 1000000
        self.connected = False

    def connect(self, port, baud=115200, bus_baud=1000000):
        self.disconnect()
        self.bus_baud = bus_baud
        if port == "SIMULATION":
            self.sim, self.sims = True, {}
        else:
            if serial is None:
                raise RuntimeError("pyserial non installé (pip install pyserial)")
            self.ser = serial.Serial(port, baud, timeout=0.05)
            time.sleep(2)  # reset auto de l'Arduino à l'ouverture du port
            self.ser.reset_input_buffer()
            self.ser.write(f"BAUD {bus_baud}\n".encode())
            time.sleep(0.05)
            self.ser.reset_input_buffer()
            self.sim = False
        self.port, self.connected = port, True

    def disconnect(self):
        with self.lock:
            self.connected = False
            if self.ser:
                try:
                    self.ser.close()
                except Exception:
                    pass
            self.ser, self.sim, self.port = None, False, None

    def transact(self, pkt):
        """Envoie une trame, retourne (trame réponse | None)."""
        with self.lock:
            if self.sim:
                if pkt[2] == 0xFE:
                    return None
                time.sleep(0.002)
                sv = self.sims.setdefault(pkt[2], SimServo(pkt[2]))
                return sv.handle(pkt)
            if not self.ser:
                raise RuntimeError("Non connecté")
            self.ser.write(f"PKT {pkt.hex()}\n".encode())
            deadline = time.time() + 0.25
            while time.time() < deadline:
                line = self.ser.readline().decode(errors="ignore").strip()
                if line.startswith("RSP"):
                    h = line[3:].strip()
                    return extract_status_packet(bytes.fromhex(h), pkt) if h else None
            return None


bridge = Bridge()
app = Flask(__name__, static_folder=None)
clients = []
clients_lock = threading.Lock()
state = {"target": 1, "last": None}


history = []  # dernières trames, rejouées à chaque nouvelle page ouverte


def emit(ev):
    if ev.get("type") == "frame":
        history.append(ev)
        del history[:-40]
    with clients_lock:
        for q in clients:
            try:
                q.put_nowait(ev)
            except queue.Full:
                pass


def send(dxl_id, instr, params=(), log=True):
    """Envoie une instruction, journalise les trames et retourne le statut décodé."""
    pkt = build_packet(dxl_id, instr, params)
    if log:
        emit({"type": "frame", "dir": "TX", "t": time.time(),
              **decode_packet(pkt, bridge.bus_baud, False)})
    rsp = bridge.transact(pkt)
    if rsp is None:
        return None
    dec = decode_packet(rsp, bridge.bus_baud, True)
    if log:
        emit({"type": "frame", "dir": "RX", "t": time.time(), **dec})
    return dec


def write(dxl_id, addr, data, log=True):
    return send(dxl_id, 0x03, [addr, *data], log)


def le16(v):
    v = int(v)
    return [v & 0xFF, (v >> 8) & 0xFF]


def telemetry_loop():
    while True:
        time.sleep(0.1)
        if not bridge.connected:
            continue
        try:
            dec = send(state["target"], 0x02, [36, 8], log=False)
        except Exception as e:
            emit({"type": "error", "message": str(e)})
            continue
        if not dec or not dec.get("ok") or len(dec.get("params", [])) < 8:
            emit({"type": "timeout", "id": state["target"]})
            continue
        p = dec["params"]
        pos = p[0] | p[1] << 8
        sp = p[2] | p[3] << 8
        ld = p[4] | p[5] << 8
        ev = {
            "type": "telemetry", "t": time.time(), "id": state["target"],
            "position": pos, "deg": round(pos * DEG_RANGE / POS_MAX, 1),
            "speed_raw": sp & 0x3FF,
            "speed_rpm": round((sp & 0x3FF) * 0.111 * (-1 if sp & 0x400 else 1), 1),
            "load_pct": round((ld & 0x3FF) / 10.23 * (-1 if ld & 0x400 else 1), 1),
            "voltage": p[6] / 10.0, "temp": p[7], "error": dec["error"],
        }
        state["last"] = ev
        emit(ev)


threading.Thread(target=telemetry_loop, daemon=True).start()


# ----------------------------------------------------------------------------
# API REST
# ----------------------------------------------------------------------------
def ok(**kw):
    return jsonify(ok=True, **kw)


def fail(msg, code=400):
    return jsonify(ok=False, error=msg), code


@app.errorhandler(Exception)
def on_error(e):
    return fail(str(e), 500)


def body():
    d = request.get_json(silent=True) or {}
    state["target"] = int(d.get("id", state["target"]))
    return d


@app.get("/api/ports")
def ports():
    lst = [{"device": "SIMULATION", "desc": "Simulation (sans matériel)"}]
    if serial:
        lst += [{"device": p.device, "desc": p.description}
                for p in serial.tools.list_ports.comports()]
    return jsonify(ports=lst, connected=bridge.connected, port=bridge.port)


@app.post("/api/connect")
def connect():
    d = request.get_json(silent=True) or {}
    bridge.connect(d.get("port", "SIMULATION"), int(d.get("baud", 115200)),
                   int(d.get("bus_baud", 1000000)))
    emit({"type": "status", "connected": True, "port": bridge.port})
    return ok(port=bridge.port)


@app.post("/api/disconnect")
def disconnect():
    bridge.disconnect()
    emit({"type": "status", "connected": False, "port": None})
    return ok()


@app.post("/api/ping")
def ping():
    d = body()
    r = send(d["id"], 0x01)
    return ok(found=bool(r and r["ok"]))


@app.post("/api/mode")
def mode():
    """mode = 'servo' (limites 0..1023) ou 'wheel' (limites 0/0 = rotation continue)."""
    d = body()
    ccw = POS_MAX if d.get("mode") == "servo" else 0
    r = write(d["id"], 6, [0, 0, *le16(ccw)])
    return ok(status=r)


@app.post("/api/servo/move")
def servo_move():
    """Move_Servo(ID, position) : position 0..1023 (0..300°), vitesse 0..1023."""
    d = body()
    pos = max(0, min(POS_MAX, int(d["position"])))
    spd = max(0, min(1023, int(d.get("speed", 100))))
    r = write(d["id"], 30, [*le16(pos), *le16(spd)])
    return ok(status=r)


@app.post("/api/wheel")
def wheel():
    """Mode continu : speed 0..1023, direction 'cw' | 'ccw'."""
    d = body()
    spd = max(0, min(1023, int(d.get("speed", 0))))
    if d.get("direction", "ccw") == "cw" and spd:
        spd |= 0x400
    r = write(d["id"], 32, le16(spd))
    return ok(status=r)


@app.post("/api/stop")
def stop():
    d = body()
    if d.get("mode") == "wheel":
        r = write(d["id"], 32, le16(0))
    else:  # servo : on fige à la position actuelle
        cur = (state["last"] or {}).get("position", 512)
        r = write(d["id"], 30, [*le16(cur), *le16(0)])
    return ok(status=r)


@app.post("/api/torque")
def torque():
    d = body()
    return ok(status=write(d["id"], 24, [1 if d.get("enable") else 0]))


@app.post("/api/led")
def led():
    d = body()
    return ok(status=write(d["id"], 25, [1 if d.get("on") else 0]))


@app.post("/api/target")
def target():
    body()
    return ok(id=state["target"])


@app.get("/api/stream")
def stream():
    q = queue.Queue(maxsize=300)
    with clients_lock:
        clients.append(q)

    def gen():
        yield "retry: 1000\n\n"
        yield f"data: {json.dumps({'type': 'status', 'connected': bridge.connected, 'port': bridge.port})}\n\n"
        for ev in list(history):
            yield f"data: {json.dumps(ev)}\n\n"
        try:
            while True:
                try:
                    yield f"data: {json.dumps(q.get(timeout=15))}\n\n"
                except queue.Empty:
                    yield ": ping\n\n"
        finally:
            with clients_lock:
                clients.remove(q)

    return Response(gen(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ----------------------------------------------------------------------------
# Pages statiques
# ----------------------------------------------------------------------------
@app.get("/")
def index():
    return send_from_directory("web", "index.html")


@app.get("/<path:path>")
def static_files(path):
    return send_from_directory("web", path)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=5000)
    a = ap.parse_args()
    print(f"Interface : http://localhost:{a.port}")
    app.run(host=a.host, port=a.port, threaded=True)
