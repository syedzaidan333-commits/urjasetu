# UrjaSetu — Community Renewable Energy Awareness & Management Portal

## Problem statement
Residential communities want to adopt renewable energy but lack a shared, understandable view of it.
Households cannot judge their consumption or whether rooftop solar will pay back, and shared
equipment can under-perform for months without anyone noticing. UrjaSetu connects **awareness**
(learn), **measurement** (household bills), **planning** (solar estimate), **action** (pledges,
events) and **management** (asset health, fault tickets) in one portal.

## Run it
Needs only Python 3.8 or newer. No installation, no internet.

```bash
python3 server.py
```

Open http://localhost:8000. On Windows use `python server.py`.

| Role | Email | Password |
|---|---|---|
| Committee admin | admin@urjasetu.local | Admin@123 |
| Resident | aisha@urjasetu.local | Resident@123 |

`python3 server.py --reset` rebuilds the demo data. `python3 test_portal.py` runs the tests.

## Modules
| Module | Who | What it does |
|---|---|---|
| Home | All | Live community figures |
| Learn | All | Energy sources, myths, quiz |
| Solar Planner | All | System size, cost, subsidy, payback, 25-year view |
| Community | All | Generation vs use, asset health, events, leaderboard |
| My Energy | Resident | Bill log, comparison with community average, tips, pledges |
| Support / Tickets | Resident, admin | Raise, track and resolve faults |
| Committee | Admin | Log generation, add assets and events, view residents |

## Demo script (5 minutes)
1. **Home** and **Learn**: introduce the problem; take the quiz.
2. **Solar Planner**: move the sliders; explain payback.
3. **Community**: show that *Water Pump Solar* is flagged at 55 % of expected output.
4. Sign in as the resident, report it through **Support**.
5. Sign in as admin, mark the ticket *In progress* under **Tickets**.

## Technology
- Front end: HTML, CSS, JavaScript (no framework), hand-drawn SVG charts
- Back end: Python standard library HTTP server, JSON API
- Database: SQLite (`urjasetu.db`)
- Security: salted PBKDF2 password hashes, HttpOnly SameSite cookies, role checks on the server,
  parameterised SQL, input validation, output escaping

## Honest limitations
- All residents, readings and generation figures are **simulated demo data**.
- Costs, subsidy, yield and emission factor are planning assumptions; verify them with current official
  sources (MNRE / PM Surya Ghar portal, CEA, your DISCOM) before quoting them as fact.
- Generation is typed in by the committee. A real deployment would read it from inverters or smart meters.
- It runs locally over HTTP; public hosting would need HTTPS, rate limiting and a production server.
