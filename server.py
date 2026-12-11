#!/usr/bin/env python3
"""UrjaSetu - Community Renewable Energy Awareness & Management Portal.

Runs on the Python standard library only (HTTP server + SQLite).
    python3 server.py            -> http://localhost:8000
    python3 server.py --reset    -> rebuild the demo database
"""
import hashlib, hmac, json, os, random, re, secrets, sqlite3, sys, time
from datetime import date
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
DB = ROOT / "urjasetu.db"
CO2_PER_KWH = 0.71          # kg CO2 avoided per kWh (approx. Indian grid average)
SESSION_SECONDS = 8 * 3600
HEALTH_LIMIT = 0.75         # below 75 % of expected output = needs attention

# Expected kWh per installed kW for each calendar month (Jan..Dec).
YIELD = {
    "Solar":  [125, 130, 150, 150, 148, 115, 100, 102, 115, 130, 120, 118],
    "Wind":   [70, 70, 80, 100, 150, 210, 220, 190, 130, 70, 60, 65],
    "Biogas": [300, 290, 320, 330, 340, 330, 325, 325, 320, 315, 300, 295],
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  salt BLOB NOT NULL, pw BLOB NOT NULL, role TEXT NOT NULL DEFAULT 'resident', house TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS readings(user_id INTEGER NOT NULL REFERENCES users(id), month TEXT NOT NULL,
  units REAL NOT NULL CHECK(units>=0), bill REAL NOT NULL CHECK(bill>=0), PRIMARY KEY(user_id,month));
CREATE TABLE IF NOT EXISTS assets(id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL,
  location TEXT NOT NULL, capacity REAL NOT NULL CHECK(capacity>0), installed TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS generation(asset_id INTEGER NOT NULL REFERENCES assets(id), month TEXT NOT NULL,
  kwh REAL NOT NULL CHECK(kwh>=0), PRIMARY KEY(asset_id,month));
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY, asset_id INTEGER REFERENCES assets(id),
  user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, detail TEXT NOT NULL, priority TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open', note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pledges(id INTEGER PRIMARY KEY, title TEXT NOT NULL, detail TEXT NOT NULL,
  points INTEGER NOT NULL, kwh_year INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS user_pledges(user_id INTEGER NOT NULL REFERENCES users(id),
  pledge_id INTEGER NOT NULL REFERENCES pledges(id), taken TEXT NOT NULL, PRIMARY KEY(user_id,pledge_id));
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, title TEXT NOT NULL, day TEXT NOT NULL,
  venue TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rsvps(user_id INTEGER NOT NULL REFERENCES users(id),
  event_id INTEGER NOT NULL REFERENCES events(id), PRIMARY KEY(user_id,event_id));
CREATE TABLE IF NOT EXISTS quiz_scores(user_id INTEGER PRIMARY KEY REFERENCES users(id), best INTEGER NOT NULL);
"""

QUIZ = [
    ("Which part of a rooftop solar system turns DC into the AC used at home?",
     ["Battery", "Inverter", "Net meter", "Panel frame"], 1, "The inverter converts the panels' DC output into AC."),
    ("What does a net meter record?",
     ["Only solar generation", "Only grid import", "Both import from and export to the grid", "Roof temperature"], 2,
     "Net metering sets exported units against imported units on your bill."),
    ("Dust on solar panels mainly causes…",
     ["Higher output", "Lower output", "Higher voltage at night", "No change"], 1,
     "Soiling blocks sunlight. Regular cleaning is the cheapest maintenance there is."),
    ("Biogas for a community plant is mainly produced from…",
     ["Plastic waste", "Wet organic waste", "Sand", "Used batteries"], 1,
     "Kitchen waste and dung are digested without oxygen to release methane."),
    ("Which appliance change usually saves the most electricity per rupee?",
     ["Old bulbs to LED", "New phone charger", "Bigger television", "Second refrigerator"], 0,
     "LEDs use a small fraction of the power of incandescent bulbs and pay back in months."),
]


def months_back(n):
    """The last n complete months, oldest first, as 'YYYY-MM'."""
    t = date.today()
    idx = t.year * 12 + t.month - 1
    return [f"{i // 12}-{i % 12 + 1:02d}" for i in range(idx - n, idx)]


def connect():
    con = sqlite3.connect(DB, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    return con


def hash_pw(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)


def add_user(con, name, email, password, house, role="resident"):
    salt = secrets.token_bytes(16)
    return con.execute("INSERT INTO users(name,email,salt,pw,role,house) VALUES(?,?,?,?,?,?)",
                       (name, email, salt, hash_pw(password, salt), role, house)).lastrowid


def seed(con):
    rnd = random.Random(7)
    months = months_back(12)
    today = date.today().isoformat()
    add_user(con, "Committee Admin", "admin@urjasetu.local", "Admin@123", "Office", "admin")
    people = [("Aisha Khan", "aisha", "A-101", 210), ("Ravi Kumar", "ravi", "A-204", 265),
              ("Meena Iyer", "meena", "B-102", 180), ("Joseph D'Souza", "joseph", "B-305", 320),
              ("Farhan Ali", "farhan", "C-110", 240), ("Sunita Rao", "sunita", "C-208", 150)]
    # more households so community totals are realistic
    extra = ["Imran Shaikh", "Priya Nair", "Karan Mehta", "Fatima Begum", "Anil Joshi", "Neha Gupta", "Samuel Peter",
             "Lakshmi Devi", "Arjun Reddy", "Zoya Mirza", "Vikram Singh", "Divya Menon", "Salman Qureshi",
             "Rekha Sharma", "George Mathew", "Nisha Patel", "Hamid Ansari", "Kavya Shetty"]
    people += [(n, n.split()[0].lower(), f"D-{101 + i}", rnd.randrange(160, 320, 5)) for i, n in enumerate(extra)]
    ids = []
    for name, handle, house, base in people:
        uid = add_user(con, name, f"{handle}@urjasetu.local", "Resident@123", house)
        ids.append(uid)
        for m in months:
            mm = int(m[5:])
            season = 1.35 if mm in (4, 5, 6) else 0.85 if mm in (12, 1) else 1.0
            units = round(base * season * rnd.uniform(0.92, 1.08))
            con.execute("INSERT INTO readings VALUES(?,?,?,?)", (uid, m, units, round(units * 7.5)))
    assets = [("Clubhouse Rooftop Array", "Solar", "Clubhouse terrace", 10, "2024-02-14"),
              ("Block B Rooftop Array", "Solar", "Block B terrace", 8, "2024-08-02"),
              ("Water Pump Solar", "Solar", "Borewell yard", 5, "2025-01-20"),
              ("Ridge Wind Turbine", "Wind", "North boundary", 3, "2025-03-11"),
              ("Kitchen-Waste Biogas Unit", "Biogas", "Compost corner", 2, "2025-06-05")]
    for name, kind, loc, cap, inst in assets:
        aid = con.execute("INSERT INTO assets(name,type,location,capacity,installed) VALUES(?,?,?,?,?)",
                          (name, kind, loc, cap, inst)).lastrowid
        for i, m in enumerate(months):
            factor = rnd.uniform(0.9, 1.02)
            if name == "Water Pump Solar" and i >= 9:     # a quiet fault for the demo
                factor *= (0.82, 0.68, 0.58)[i - 9]
            con.execute("INSERT INTO generation VALUES(?,?,?)",
                        (aid, m, round(cap * YIELD[kind][int(m[5:]) - 1] * factor)))
    con.executemany("INSERT INTO pledges(title,detail,points,kwh_year) VALUES(?,?,?,?)", [
        ("Switch every bulb to LED", "Replace the remaining incandescent and CFL lamps at home.", 30, 180),
        ("Switch off at the wall", "Cut standby power from TVs, set-top boxes and chargers.", 20, 100),
        ("Set the AC to 26 °C", "Each degree higher saves roughly 6 % of cooling energy.", 40, 250),
        ("Run heavy loads in daylight", "Use washing machine and pump while the sun is generating.", 25, 60),
        ("Segregate wet waste", "Feed the community biogas unit every day.", 25, 90),
        ("Survey my roof for solar", "Get a shadow-free area measurement and a vendor quote.", 50, 0)])
    for uid, taken in zip(ids, [4, 2, 5, 1, 3, 2]):
        for pid in rnd.sample(range(1, 7), taken):
            con.execute("INSERT INTO user_pledges VALUES(?,?,?)", (uid, pid, today))
    y, m = date.today().year, date.today().month
    nxt = lambda k, d: date(y + (m - 1 + k) // 12, (m - 1 + k) % 12 + 1, d).isoformat()
    con.executemany("INSERT INTO events(title,day,venue,detail) VALUES(?,?,?,?)", [
        ("Solar Saturday: Rooftop Walkthrough", nxt(1, 9), "Clubhouse", "See a working array and read its inverter display."),
        ("Subsidy Help Desk", nxt(1, 23), "Society office", "Bring your latest electricity bill and ID for guidance."),
        ("Biogas & Waste Segregation Workshop", nxt(2, 6), "Compost corner", "Hands-on session for families.")])
    con.execute("INSERT INTO tickets(asset_id,user_id,title,detail,priority,status,note,created,updated) "
                "VALUES(4,?,?,?,?,?,?,?,?)",
                (ids[1], "Turbine making a rattling noise", "Heard at night when the wind picks up.",
                 "Medium", "In progress", "Technician visit booked.", today, today))


def init_db(reset=False):
    if reset and DB.exists():
        DB.unlink()
    con = connect()
    with con:
        con.executescript(SCHEMA)
        if not con.execute("SELECT 1 FROM users").fetchone():
            seed(con)
    con.close()


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def rows(con, sql, *args):
    return [dict(r) for r in con.execute(sql, args)]


def text(body, key, limit=120):
    v = str(body.get(key, "")).strip()
    if not v or len(v) > limit:
        raise ApiError(f"'{key}' is required (max {limit} characters).")
    return v


def number(body, key, low, high):
    try:
        v = float(body.get(key))
    except (TypeError, ValueError):
        raise ApiError(f"'{key}' must be a number.")
    if not low <= v <= high:
        raise ApiError(f"'{key}' must be between {low} and {high}.")
    return v


def past_month(body):
    m = str(body.get("month", ""))
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", m) or m > date.today().strftime("%Y-%m"):
        raise ApiError("Choose a valid month that is not in the future.")
    return m


def exists(con, table, ident):
    # table is always a constant from this file, never user input
    if not con.execute(f"SELECT 1 FROM {table} WHERE id=?", (ident,)).fetchone():
        raise ApiError("Record not found.", 404)
    return ident


def asset_health(con):
    out = rows(con, "SELECT * FROM assets ORDER BY id")
    for a in out:
        hist = rows(con, "SELECT month,kwh FROM generation WHERE asset_id=? ORDER BY month DESC LIMIT 12", a["id"])
        a["history"] = hist[::-1]
        a["total"] = sum(h["kwh"] for h in hist)
        if hist:
            expected = a["capacity"] * YIELD[a["type"]][int(hist[0]["month"][5:]) - 1]
            ratio = hist[0]["kwh"] / expected
            a.update(latest=hist[0]["kwh"], month=hist[0]["month"], expected=round(expected),
                     ratio=round(ratio, 2), health="Healthy" if ratio >= HEALTH_LIMIT else "Needs attention")
        else:
            a.update(latest=None, month=None, expected=None, ratio=None, health="No data")
        a["open_tickets"] = con.execute(
            "SELECT COUNT(*) FROM tickets WHERE asset_id=? AND status!='Resolved'", (a["id"],)).fetchone()[0]
    return out


# ---------------------------------------------------------------- GET handlers
def get_me(con, user):
    return {"user": user}


def get_community(con, user):
    months = months_back(12)
    gen = dict(con.execute("SELECT month,SUM(kwh) FROM generation GROUP BY month").fetchall())
    use = dict(con.execute("SELECT month,SUM(units) FROM readings GROUP BY month").fetchall())
    total_gen = sum(gen.get(m, 0) for m in months)
    total_use = sum(use.get(m, 0) for m in months)
    events = rows(con, "SELECT e.*, (SELECT COUNT(*) FROM rsvps r WHERE r.event_id=e.id) AS going "
                       "FROM events e WHERE day>=? ORDER BY day", date.today().isoformat())
    mine = {r[0] for r in con.execute("SELECT event_id FROM rsvps WHERE user_id=?", (user["id"] if user else 0,))}
    for e in events:
        e["joined"] = e["id"] in mine
    return {
        "monthly": [{"month": m, "generated": gen.get(m, 0), "consumed": use.get(m, 0)} for m in months],
        "assets": asset_health(con),
        "events": events,
        "leaders": rows(con, "SELECT u.name,u.house,SUM(p.points) AS points,COUNT(*) AS pledges FROM user_pledges up "
                             "JOIN users u ON u.id=up.user_id JOIN pledges p ON p.id=up.pledge_id "
                             "GROUP BY u.id ORDER BY points DESC LIMIT 5"),
        "stats": {"generated": total_gen, "consumed": total_use,
                  "share": round(100 * total_gen / total_use) if total_use else 0,
                  "co2_t": round(total_gen * CO2_PER_KWH / 1000, 1),
                  "households": con.execute("SELECT COUNT(*) FROM users WHERE role='resident'").fetchone()[0],
                  "capacity": con.execute("SELECT COALESCE(SUM(capacity),0) FROM assets").fetchone()[0]},
    }


def get_my(con, user):
    uid = user["id"]
    mine = rows(con, "SELECT month,units,bill FROM readings WHERE user_id=? ORDER BY month DESC LIMIT 12", uid)[::-1]
    avg = dict(con.execute("SELECT month,AVG(units) FROM readings GROUP BY month").fetchall())
    for r in mine:
        r["average"] = round(avg[r["month"]])
    pledges = rows(con, "SELECT p.*, up.taken IS NOT NULL AS taken FROM pledges p LEFT JOIN user_pledges up "
                        "ON up.pledge_id=p.id AND up.user_id=? ORDER BY p.id", uid)
    best = con.execute("SELECT best FROM quiz_scores WHERE user_id=?", (uid,)).fetchone()
    tips = []
    if not mine:
        tips.append("Add your first electricity bill to unlock a personal comparison.")
    else:
        last = mine[-1]
        if last["units"] > last["average"] * 1.1:
            tips.append(f"Your latest use is {round(100 * (last['units'] / last['average'] - 1))}% above the community "
                        "average. Start with cooling, water heating and standby loads.")
        else:
            tips.append("Your latest use is at or below the community average. Good work.")
        if len(mine) > 1 and last["units"] > mine[-2]["units"] * 1.15:
            tips.append("Use jumped more than 15% over the previous month. Check for a new appliance or a leaking pump.")
        if sum(r["units"] for r in mine) / len(mine) >= 200:
            tips.append("You average 200+ units a month. Rooftop solar is worth checking in the Solar Planner.")
    return {"readings": mine, "pledges": pledges, "tips": tips, "quiz_best": best[0] if best else None,
            "points": sum(p["points"] for p in pledges if p["taken"]),
            "pledged_kwh": sum(p["kwh_year"] for p in pledges if p["taken"])}


def get_tickets(con, user):
    sql = ("SELECT t.*, u.name AS reporter, u.house, a.name AS asset FROM tickets t JOIN users u ON u.id=t.user_id "
           "LEFT JOIN assets a ON a.id=t.asset_id ")
    order = "ORDER BY t.status='Resolved', t.id DESC"
    if user["role"] == "admin":
        return {"tickets": rows(con, sql + order), "assets": rows(con, "SELECT id,name FROM assets")}
    return {"tickets": rows(con, sql + "WHERE t.user_id=? " + order, user["id"]),
            "assets": rows(con, "SELECT id,name FROM assets")}


def get_quiz(con, user):
    return {"questions": [{"q": q, "options": o} for q, o, _, _ in QUIZ]}


def get_residents(con, user):
    return {"residents": rows(con, "SELECT u.name,u.email,u.house,"
                                   "(SELECT COUNT(*) FROM readings r WHERE r.user_id=u.id) AS bills,"
                                   "(SELECT COUNT(*) FROM user_pledges p WHERE p.user_id=u.id) AS pledges "
                                   "FROM users u WHERE role='resident' ORDER BY house")}


# ---------------------------------------------------------------- POST handlers
def post_reading(con, user, b):
    con.execute("INSERT INTO readings VALUES(?,?,?,?) ON CONFLICT(user_id,month) "
                "DO UPDATE SET units=excluded.units, bill=excluded.bill",
                (user["id"], past_month(b), number(b, "units", 0, 100000), number(b, "bill", 0, 10000000)))
    return {"ok": True}


def post_pledge(con, user, b):
    pid = exists(con, "pledges", int(number(b, "id", 1, 1e9)))
    cur = con.execute("DELETE FROM user_pledges WHERE user_id=? AND pledge_id=?", (user["id"], pid))
    if not cur.rowcount:
        con.execute("INSERT INTO user_pledges VALUES(?,?,?)", (user["id"], pid, date.today().isoformat()))
    return {"ok": True}


def post_rsvp(con, user, b):
    eid = exists(con, "events", int(number(b, "id", 1, 1e9)))
    cur = con.execute("DELETE FROM rsvps WHERE user_id=? AND event_id=?", (user["id"], eid))
    if not cur.rowcount:
        con.execute("INSERT INTO rsvps VALUES(?,?)", (user["id"], eid))
    return {"ok": True}


def post_quiz(con, user, b):
    answers = b.get("answers")
    if not isinstance(answers, list) or len(answers) != len(QUIZ):
        raise ApiError("Answer every question.")
    result = [{"correct": c, "right": a == c, "why": why} for a, (_, _, c, why) in zip(answers, QUIZ)]
    score = sum(r["right"] for r in result)
    if user:
        con.execute("INSERT INTO quiz_scores VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET best=MAX(best,excluded.best)",
                    (user["id"], score))
    return {"score": score, "total": len(QUIZ), "result": result}


def post_ticket(con, user, b):
    asset = b.get("asset_id")
    if asset not in (None, ""):
        asset = exists(con, "assets", int(number(b, "asset_id", 1, 1e9)))
    else:
        asset = None
    priority = b.get("priority")
    if priority not in ("Low", "Medium", "High"):
        raise ApiError("Pick a priority.")
    today = date.today().isoformat()
    con.execute("INSERT INTO tickets(asset_id,user_id,title,detail,priority,created,updated) VALUES(?,?,?,?,?,?,?)",
                (asset, user["id"], text(b, "title", 90), text(b, "detail", 600), priority, today, today))
    return {"ok": True}


def post_ticket_update(con, user, b):
    tid = exists(con, "tickets", int(number(b, "id", 1, 1e9)))
    if b.get("status") not in ("Open", "In progress", "Resolved"):
        raise ApiError("Invalid status.")
    con.execute("UPDATE tickets SET status=?, note=?, updated=? WHERE id=?",
                (b["status"], str(b.get("note", ""))[:300], date.today().isoformat(), tid))
    return {"ok": True}


def post_asset(con, user, b):
    if b.get("type") not in YIELD:
        raise ApiError("Type must be Solar, Wind or Biogas.")
    con.execute("INSERT INTO assets(name,type,location,capacity,installed) VALUES(?,?,?,?,?)",
                (text(b, "name"), b["type"], text(b, "location"), number(b, "capacity", 0.1, 5000),
                 date.today().isoformat()))
    return {"ok": True}


def post_generation(con, user, b):
    aid = exists(con, "assets", int(number(b, "asset_id", 1, 1e9)))
    con.execute("INSERT INTO generation VALUES(?,?,?) ON CONFLICT(asset_id,month) DO UPDATE SET kwh=excluded.kwh",
                (aid, past_month(b), number(b, "kwh", 0, 10000000)))
    return {"ok": True}


def post_event(con, user, b):
    try:
        day = date.fromisoformat(str(b.get("day")))
    except ValueError:
        raise ApiError("Pick a date.")
    if day < date.today():
        raise ApiError("The event date cannot be in the past.")
    con.execute("INSERT INTO events(title,day,venue,detail) VALUES(?,?,?,?)",
                (text(b, "title"), day.isoformat(), text(b, "venue"), text(b, "detail", 300)))
    return {"ok": True}


# path -> (handler, access level: None = public, 'user', 'admin')
GET = {"/api/me": (get_me, None), "/api/community": (get_community, None), "/api/quiz": (get_quiz, None),
       "/api/my": (get_my, "user"), "/api/tickets": (get_tickets, "user"), "/api/residents": (get_residents, "admin")}
POST = {"/api/reading": (post_reading, "user"), "/api/pledge": (post_pledge, "user"),
        "/api/rsvp": (post_rsvp, "user"), "/api/quiz": (post_quiz, None), "/api/ticket": (post_ticket, "user"),
        "/api/ticket/update": (post_ticket_update, "admin"), "/api/asset": (post_asset, "admin"),
        "/api/generation": (post_generation, "admin"), "/api/event": (post_event, "admin")}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, data, status=200, cookie=None):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if cookie is not None:
            age = SESSION_SECONDS if cookie else 0
            self.send_header("Set-Cookie", f"sid={cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age={age}")
        self.end_headers()
        self.wfile.write(body)

    def token(self):
        c = SimpleCookie(self.headers.get("Cookie", ""))
        return c["sid"].value if "sid" in c else ""

    def current_user(self, con):
        r = con.execute("SELECT u.id,u.name,u.email,u.role,u.house FROM sessions s JOIN users u ON u.id=s.user_id "
                        "WHERE s.token=? AND s.expires>?", (self.token(), time.time())).fetchone()
        return dict(r) if r else None

    def do_GET(self):
        path = urlparse(self.path).path
        if not path.startswith("/api/"):
            return super().do_GET()
        self.dispatch(GET, path)

    def do_POST(self):
        self.dispatch(POST, urlparse(self.path).path)

    def dispatch(self, table, path):
        con = connect()
        try:
            body = None
            if table is POST:
                # JSON-only requests cannot be forged by a plain cross-site form
                if not self.headers.get("Content-Type", "").startswith("application/json"):
                    raise ApiError("JSON required.", 415)
                size = int(self.headers.get("Content-Length") or 0)
                if not 0 <= size <= 20000:
                    raise ApiError("Request too large.", 413)
                body = json.loads(self.rfile.read(size) or b"{}")
                if not isinstance(body, dict):
                    raise ApiError("Invalid request.")
                if path in ("/api/login", "/api/register", "/api/logout"):
                    return self.auth(con, path, body)
            if path not in table:
                raise ApiError("Not found.", 404)
            handler, level = table[path]
            user = self.current_user(con)
            if level and not user:
                raise ApiError("Please sign in first.", 401)
            if level == "admin" and user["role"] != "admin":
                raise ApiError("Committee admin access only.", 403)
            with con:
                result = handler(con, user) if table is GET else handler(con, user, body)
            self.reply(result)
        except ApiError as e:
            self.reply({"error": str(e)}, e.status)
        except (json.JSONDecodeError, ValueError):
            self.reply({"error": "Invalid request."}, HTTPStatus.BAD_REQUEST)
        finally:
            con.close()

    def auth(self, con, path, b):
        with con:
            if path == "/api/logout":
                con.execute("DELETE FROM sessions WHERE token=?", (self.token(),))
                return self.reply({"ok": True}, cookie="")
            email = text(b, "email").lower()
            password = str(b.get("password", ""))
            if path == "/api/register":
                if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
                    raise ApiError("Enter a valid email address.")
                if not 8 <= len(password) <= 100:
                    raise ApiError("Password needs at least 8 characters.")
                if con.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
                    raise ApiError("That email is already registered.")
                uid = add_user(con, text(b, "name", 60), email, password, text(b, "house", 20))
            else:
                r = con.execute("SELECT id,salt,pw FROM users WHERE email=?", (email,)).fetchone()
                if not r or not hmac.compare_digest(r["pw"], hash_pw(password[:100], r["salt"])):
                    time.sleep(0.5)
                    raise ApiError("Wrong email or password.", 401)
                uid = r["id"]
            token = secrets.token_urlsafe(32)
            con.execute("DELETE FROM sessions WHERE expires<?", (time.time(),))
            con.execute("INSERT INTO sessions VALUES(?,?,?)", (token, uid, time.time() + SESSION_SECONDS))
        self.reply({"ok": True}, cookie=token)


if __name__ == "__main__":
    init_db(reset="--reset" in sys.argv)
    port = int(os.environ.get("PORT", 8000))
    print(f"UrjaSetu is running at http://localhost:{port}  (Ctrl+C to stop)")
    try:
        ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
