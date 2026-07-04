"""CardForge SDD Management Backend — FastAPI server."""

import hashlib
import io
import json
import os
import secrets
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request, Depends
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

from schemas import CardRow, EffectRow, BuffRow, CharacterRow, GameModeRow, KeywordRow
from auth import (
    _ensure_default_admin, _load_user, _save_user, _hash_password,
    authenticate, logout, get_current_user, require_role,
)

app = FastAPI(title="CardForge SDD Management")

app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

DATA_DIR = Path(__file__).parent / "data"
BACKUP_DIR = DATA_DIR / ".backups"
PLAYERS_DIR = DATA_DIR / "players"
MATCHES_DIR = DATA_DIR / "matches"

TABLES = {
    "cards": ("cards.json", CardRow),
    "effects": ("effects.json", EffectRow),
    "buffs": ("buffs.json", BuffRow),
    "characters": ("characters.json", CharacterRow),
    "game-modes": ("game_modes.json", GameModeRow),
    "keywords": ("keywords.json", KeywordRow),
    "enemies": ("enemies.json", None),
    "relics": ("relics.json", None),
    "events": ("events.json", None),
}

# Ensure default admin on startup
_ensure_default_admin()


def _read_table(name: str) -> list[dict]:
    filename, _ = TABLES[name]
    path = DATA_DIR / filename
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))


def _backup(filename: str) -> None:
    BACKUP_DIR.mkdir(exist_ok=True)
    src = DATA_DIR / filename
    if not src.exists():
        return
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    shutil.copy2(src, BACKUP_DIR / f"{filename}.{ts}.bak")


def _write_table(name: str, rows: list[dict]) -> None:
    filename, schema = TABLES[name]
    if schema is not None:
        for row in rows:
            schema.model_validate(row)
    _backup(filename)
    (DATA_DIR / filename).write_text(
        json.dumps(rows, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _validate_refs() -> list[str]:
    errors: list[str] = []
    cards = {r["id"] for r in _read_table("cards")}
    effects = {r["id"] for r in _read_table("effects")}
    buffs = {r["id"] for r in _read_table("buffs")}
    for card in _read_table("cards"):
        for inv in card.get("effects", []):
            eid = inv.get("effectId", "")
            if eid and eid not in effects:
                errors.append(f"Card '{card['id']}' references unknown effect '{eid}'")
            buff_ref = inv.get("parameters", {}).get("buffId_ref", "")
            if buff_ref and buff_ref not in buffs:
                errors.append(f"Card '{card['id']}' references unknown buff '{buff_ref}'")
    for char in _read_table("characters"):
        for cid in char.get("startingDeck", []):
            if cid not in cards:
                errors.append(f"Character '{char['id']}' references unknown card '{cid}'")
        for bid in char.get("innateBuffIds", []):
            if bid not in buffs:
                errors.append(f"Character '{char['id']}' references unknown buff '{bid}'")
    return errors


# ── Auth endpoints ──

@app.post("/api/auth/login")
async def auth_login(body: dict[str, str]):
    username = body.get("username", "")
    password = body.get("password", "")
    user = authenticate(username, password)
    if not user:
        raise HTTPException(401, "Invalid credentials")
    return user


@app.post("/api/auth/logout")
async def auth_logout(request: Request):
    token = request.cookies.get("cf_token") or request.headers.get("Authorization", "").removeprefix("Bearer ")
    if token:
        logout(token)
    return {"status": "ok"}


@app.get("/api/auth/me")
async def auth_me(request: Request):
    return get_current_user(request)


# ── Data table endpoints (admin only) ──

@app.get("/api/validate/refs")
async def validate_refs(request: Request):
    get_current_user(request)
    return {"valid": len(errors := _validate_refs()) == 0, "errors": errors}


@app.get("/api/export")
async def export_data(request: Request):
    get_current_user(request)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for _, (filename, _) in TABLES.items():
            p = DATA_DIR / filename
            if p.exists():
                zf.write(p, filename)
    buf.seek(0)
    from fastapi.responses import StreamingResponse
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": "attachment; filename=cardforge-data.zip"})


# ── Player endpoints ──

def _list_players() -> list[dict]:
    PLAYERS_DIR.mkdir(parents=True, exist_ok=True)
    players = []
    for f in PLAYERS_DIR.glob("*.json"):
        p = json.loads(f.read_text(encoding="utf-8"))
        p.pop("passwordHash", None)
        players.append(p)
    return players


@app.get("/api/players")
async def list_players(request: Request):
    get_current_user(request)
    return _list_players()


@app.get("/api/players/{player_id}")
async def get_player(player_id: str, request: Request):
    user = get_current_user(request)
    if user["role"] != "admin" and user["id"] != player_id:
        raise HTTPException(403, "Access denied")
    p = _load_user(player_id)
    if not p:
        raise HTTPException(404, f"Player not found: {player_id}")
    p.pop("passwordHash", None)
    return p


@app.put("/api/players/{player_id}")
async def update_player(player_id: str, body: dict[str, Any], request: Request):
    user = get_current_user(request)
    if user["role"] != "admin" and user["id"] != player_id:
        raise HTTPException(403, "Access denied")
    existing = _load_user(player_id)
    if not existing:
        raise HTTPException(404, f"Player not found: {player_id}")
    for k, v in body.items():
        if k not in ("id", "passwordHash"):
            existing[k] = v
    _save_user(existing)
    existing.pop("passwordHash", None)
    return existing


@app.post("/api/players")
async def create_player(body: dict[str, Any], request: Request):
    get_current_user(request)
    pid = body.get("id", "").strip()
    if not pid:
        raise HTTPException(400, "id is required")
    if _load_user(pid):
        raise HTTPException(409, f"Player '{pid}' already exists")
    player = {
        "id": pid,
        "username": body.get("username", pid),
        "passwordHash": _hash_password(body.get("password", "password")),
        "role": body.get("role", "player"),
        "displayName": body.get("displayName", pid),
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "stats": body.get("stats", {
            "totalMatches": 0, "wins": 0, "losses": 0, "winRate": 0,
            "favoriteCharacter": "", "favoriteCard": "",
            "totalDamageDealt": 0, "totalDamageTaken": 0, "highestDamageTurn": 0,
        }),
        "collection": body.get("collection", {"unlockedCharacters": [], "unlockedCards": []}),
        "avatarUrl": body.get("avatarUrl", ""),
    }
    _save_user(player)
    player.pop("passwordHash", None)
    return player


# ── Match endpoints ──

def _list_matches(player_id: str = "") -> list[dict]:
    MATCHES_DIR.mkdir(parents=True, exist_ok=True)
    matches = []
    for f in sorted(MATCHES_DIR.glob("*.json"), reverse=True):
        m = json.loads(f.read_text(encoding="utf-8"))
        if not player_id or any(p["playerId"] == player_id for p in m.get("players", [])):
            summary = {k: m[k] for k in ("id", "gameModeId", "players", "totalTurns", "startedAt", "endedAt", "winnerId") if k in m}
            matches.append(summary)
    return matches


@app.get("/api/matches")
async def list_matches(request: Request, playerId: str = ""):
    user = get_current_user(request)
    if user["role"] != "admin":
        playerId = user["id"]
    return _list_matches(playerId)


@app.get("/api/matches/{match_id}")
async def get_match(match_id: str, request: Request):
    user = get_current_user(request)
    path = MATCHES_DIR / f"{match_id}.json"
    if not path.exists():
        raise HTTPException(404, f"Match not found: {match_id}")
    match = json.loads(path.read_text(encoding="utf-8"))
    if user["role"] != "admin" and not any(p["playerId"] == user["id"] for p in match.get("players", [])):
        raise HTTPException(403, "Access denied")
    return match


@app.post("/api/matches")
async def create_match(body: dict[str, Any], request: Request):
    user = get_current_user(request)
    MATCHES_DIR.mkdir(parents=True, exist_ok=True)
    mid = body.get("id") or f"match_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}"
    body["id"] = mid
    body.setdefault("startedAt", datetime.now(timezone.utc).isoformat())
    body.setdefault("endedAt", datetime.now(timezone.utc).isoformat())
    (MATCHES_DIR / f"{mid}.json").write_text(
        json.dumps(body, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return body


@app.delete("/api/matches/{match_id}")
async def delete_match(match_id: str, request: Request):
    user = get_current_user(request)
    if user["role"] != "admin":
        raise HTTPException(403, "Admin only")
    path = MATCHES_DIR / f"{match_id}.json"
    if not path.exists():
        raise HTTPException(404, f"Match not found: {match_id}")
    path.unlink()
    return {"status": "ok"}


# ── Generic table endpoints (must be AFTER specific routes) ──

@app.get("/api/{table}")
async def get_table(table: str, request: Request):
    # Game data tables are public-read for battle page; auth required for mutation
    if table not in TABLES:
        raise HTTPException(404, f"Unknown table: {table}")
    return _read_table(table)


@app.put("/api/{table}")
async def put_table(table: str, rows: list[dict[str, Any]], request: Request):
    get_current_user(request)
    if table not in TABLES:
        raise HTTPException(404, f"Unknown table: {table}")
    _write_table(table, rows)
    return {"status": "ok", "count": len(rows)}


# ── Static files ──
static_dir = Path(__file__).parent / "static"
if static_dir.exists():
    app.mount("/", StaticFiles(directory=str(static_dir), html=True), name="static")
