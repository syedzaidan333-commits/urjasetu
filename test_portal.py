"""End-to-end API tests on a temporary database.  Run:  python3 test_portal.py"""
import http.cookiejar, json, tempfile, threading, unittest, urllib.error, urllib.request
from datetime import date
from pathlib import Path

import server


class Client:
    def __init__(self, base):
        self.base = base
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, path, body=None, ctype="application/json"):
        req = urllib.request.Request(self.base + path, None if body is None else json.dumps(body).encode(),
                                     {"Content-Type": ctype})
        try:
            with self.opener.open(req) as r:
                raw = r.read()
                return r.status, json.loads(raw) if path.startswith("/api/") else raw
        except urllib.error.HTTPError as e:
            raw = e.read()
            return e.code, json.loads(raw) if path.startswith("/api/") else raw


class PortalTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        server.DB = Path(cls.tmp.name) / "test.db"
        server.init_db()
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.httpd.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.tmp.cleanup()

    def login(self, email, password):
        c = Client(self.base)
        self.assertEqual(c.call("/api/login", {"email": email, "password": password})[0], 200)
        return c

    def test_public_pages_and_fault_detection(self):
        c = Client(self.base)
        for path in ("/", "/app.js", "/charts.js", "/style.css"):
            self.assertEqual(c.call(path)[0], 200, path)
        status, data = c.call("/api/community")
        self.assertEqual(status, 200)
        self.assertEqual([a["name"] for a in data["assets"] if a["health"] == "Needs attention"],
                         ["Water Pump Solar"])

    def test_access_control(self):
        anon = Client(self.base)
        self.assertEqual(anon.call("/api/my")[0], 401)
        resident = self.login("aisha@urjasetu.local", "Resident@123")
        self.assertEqual(resident.call("/api/residents")[0], 403)
        self.assertEqual(resident.call("/api/asset", {})[0], 403)
        self.assertEqual(resident.call("/api/pledge", {"id": 1}, "text/plain")[0], 415)
        self.assertEqual(anon.call("/api/login", {"email": "aisha@urjasetu.local", "password": "nope"})[0], 401)
        self.assertEqual(anon.call("/../server.py")[0], 404)

    def test_resident_journey(self):
        c = Client(self.base)
        new = {"name": "Test User", "house": "D-1", "email": "t@example.com", "password": "Secret@123"}
        self.assertEqual(c.call("/api/register", new)[0], 200)
        self.assertEqual(c.call("/api/register", new)[0], 400)
        month = date.today().strftime("%Y-%m")
        for units in (100, 140):
            self.assertEqual(c.call("/api/reading", {"month": month, "units": units, "bill": 900})[0], 200)
        self.assertEqual(c.call("/api/reading", {"month": "2999-01", "units": 1, "bill": 1})[0], 400)
        self.assertEqual(c.call("/api/pledge", {"id": 1})[0], 200)
        self.assertEqual(c.call("/api/rsvp", {"id": 1})[0], 200)
        self.assertEqual(c.call("/api/quiz", {"answers": [1, 2, 1, 1, 0]})[1]["score"], 5)
        mine = c.call("/api/my")[1]
        self.assertEqual([r["units"] for r in mine["readings"]], [140])
        self.assertEqual((mine["points"], mine["quiz_best"]), (30, 5))

    def test_ticket_and_admin_flow(self):
        resident = self.login("ravi@urjasetu.local", "Resident@123")
        ticket = {"asset_id": 3, "title": "<b>Dust</b>", "detail": "Panels dirty", "priority": "High"}
        self.assertEqual(resident.call("/api/ticket", ticket)[0], 200)
        admin = self.login("admin@urjasetu.local", "Admin@123")
        tid = max(t["id"] for t in admin.call("/api/tickets")[1]["tickets"])
        self.assertEqual(admin.call("/api/ticket/update", {"id": tid, "status": "Resolved", "note": "Cleaned"})[0], 200)
        self.assertEqual(admin.call("/api/generation",
                                    {"asset_id": 3, "month": server.months_back(1)[0], "kwh": 600})[0], 200)
        health = {a["id"]: a["health"] for a in admin.call("/api/community")[1]["assets"]}
        self.assertEqual(health[3], "Healthy")
        self.assertEqual(admin.call("/api/asset", {"name": "New", "type": "Solar", "location": "x", "capacity": 2})[0], 200)
        self.assertEqual(admin.call("/api/event", {"title": "E", "day": "2000-01-01", "venue": "v", "detail": "d"})[0], 400)


if __name__ == "__main__":
    unittest.main()
