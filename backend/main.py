import uvicorn
import socketio
import json
import os
from fastapi import FastAPI
import redis

sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins=["http://localhost:5173", "http://127.0.0.1:5173", "*"],
    allow_upgrades=True
)

REDIS_HOST = os.environ.get("REDIS_HOST", "localhost")
r = redis.Redis(host=REDIS_HOST, port=6379, db=0, decode_responses=True)

app = FastAPI()
app = socketio.ASGIApp(sio, app)

@sio.event
async def connect(sid, environ, auth):
    print(f"✅ Connected: {sid}")
    spaces = r.smembers("spaces") or set()
    await sio.emit("spaces_list", list(spaces), to=sid)

@sio.event
async def disconnect(sid):
    print(f"❌ Disconnected: {sid}")
    username = r.get(f"user:{sid}")
    if username:
        spaces = r.smembers("spaces") or set()
        for space in spaces:
            r.srem(f"space:{space}:users", username)
        r.delete(f"user:{sid}")

@sio.event
async def create_space(sid, data):
    space_name = data["space"]
    username = data["user"]

    # Add space and admin to Redis
    r.sadd("spaces", space_name)
    r.set(f"space:{space_name}:admin", username)

    r.sadd(f"space:{space_name}:users", username)
    r.set(f"user:{sid}", username)
    sio.enter_room(sid, space_name)

    # Send updated spaces and users list
    spaces = r.smembers("spaces")
    await sio.emit("spaces_list", list(spaces))

    users = r.smembers(f"space:{space_name}:users")
    await sio.emit("users_list", list(users), room=space_name)

    # Notify the creator that they are admin
    await sio.emit("admin_data", {"isAdmin": True, "space": space_name}, to=sid)

@sio.event
async def join_space(sid, data):
    space_name = data["space"]
    username = data["user"]

    r.sadd(f"space:{space_name}:users", username)
    r.set(f"user:{sid}", username)
    sio.enter_room(sid, space_name)

    # Send users list
    users = list(r.smembers(f"space:{space_name}:users"))
    await sio.emit("users_list", users, room=space_name)

    # Send leaderboard
    songs_data = r.hgetall(f"space:{space_name}:songs")
    leaderboard = []
    for song_json in songs_data.values():
        s = json.loads(song_json)
        s["votes"] = s.get("votes", 0)
        s["voters"] = s.get("voters", [])
        leaderboard.append(s)
    leaderboard.sort(key=lambda x: -x["votes"])
    await sio.emit("leaderboard", leaderboard, to=sid)

    # Check if this user is admin
    admin = r.get(f"space:{space_name}:admin")
    is_admin = (admin == username)
    await sio.emit("admin_data", {"isAdmin": is_admin, "space": space_name}, to=sid)

@sio.event
async def get_spaces(sid):
    spaces = r.smembers("spaces") or set()
    await sio.emit("spaces_list", list(spaces), to=sid)

@sio.event
async def send_message(sid, data):
    msg = {"user": data["user"], "msg": data["msg"]}
    await sio.emit("chat_message", msg, room=data["space"])

@sio.event
async def suggest_song(sid, data):
    space_name = data["space"]
    song_name = data["song"]
    username = data["user"]

    song_id = f"{song_name}_{r.hlen(f'space:{space_name}:songs')}"
    song_data = {
        "id": song_id,
        "name": song_name,
        "votes": 0,
        "submitted_by": username,
        "voters": []
    }

    r.hset(f"space:{space_name}:songs", song_id, json.dumps(song_data))

    await sio.emit(
        "chat_message",
        {"user": username, "msg": f"🎵 Suggested: {song_name}", "songId": song_id},
        room=space_name
    )

    await _update_leaderboard(space_name)

@sio.event
async def upvote_song(sid, data):
    space_name = data["space"]
    song_id = data["songId"]
    username = data["user"]

    song_json = r.hget(f"space:{space_name}:songs", song_id)
    if not song_json:
        return
    song = json.loads(song_json)

    if song["submitted_by"] == username or username in song["voters"]:
        return

    song["votes"] += 1
    song["voters"].append(username)
    r.hset(f"space:{space_name}:songs", song_id, json.dumps(song))

    await _update_leaderboard(space_name)

@sio.event
async def delete_song(sid, data):
    """Admin can delete a song from the leaderboard."""
    space_name = data["space"]
    song_id = data["songId"]
    username = r.get(f"user:{sid}")
    admin = r.get(f"space:{space_name}:admin")

    if username != admin:
        return  # Not admin, ignore

    # Fetch song to notify the submitter
    song_json = r.hget(f"space:{space_name}:songs", song_id)
    if song_json:
        song = json.loads(song_json)
        submitted_by = song.get("submitted_by")

        # Delete song from Redis
        r.hdel(f"space:{space_name}:songs", song_id)

        # Send notification to everyone in space
        await sio.emit(
            "chat_message",
            {"user": "SYSTEM", "msg": f"❌ Admin deleted {submitted_by}'s suggestion '{song['name']}'"},
            room=space_name
        )

    await _update_leaderboard(space_name)


@sio.event
async def kick_user(sid, data):
    """Admin can remove a user from space and delete their data."""
    space_name = data["space"]
    user_to_kick = data["user"]
    username = r.get(f"user:{sid}")
    admin = r.get(f"space:{space_name}:admin")

    if username != admin:
        return  # Not admin, ignore

    # Remove user from space
    r.srem(f"space:{space_name}:users", user_to_kick)

    # Remove all their songs
    songs_data = r.hgetall(f"space:{space_name}:songs")
    for song_id, song_json in songs_data.items():
        song = json.loads(song_json)
        if song["submitted_by"] == user_to_kick:
            r.hdel(f"space:{space_name}:songs", song_id)

    # Optionally store chat messages in Redis and delete user's ones here (if you want per-user chat history)
    # For now, just notify chat
    await sio.emit(
        "chat_message",
        {"user": "SYSTEM", "msg": f"🚫 {user_to_kick} was kicked by admin. Their chats and suggestions are removed."},
        room=space_name
    )

    await _update_leaderboard(space_name)

    # Send updated users list
    users = r.smembers(f"space:{space_name}:users")
    await sio.emit("users_list", list(users), room=space_name)

    # Notify frontend to remove user’s chat history (frontend must handle this event)
    await sio.emit("clear_user_data", {"user": user_to_kick}, room=space_name)

# ---------------- UTIL ----------------
async def _update_leaderboard(space_name):
    songs_data = r.hgetall(f"space:{space_name}:songs")
    leaderboard = []
    for v in songs_data.values():
        try:
            s = json.loads(v)
            s["votes"] = s.get("votes", 0)
            s["voters"] = s.get("voters", [])
            leaderboard.append(s)
        except:
            continue
    leaderboard.sort(key=lambda x: -x["votes"])
    await sio.emit("leaderboard", leaderboard, room=space_name)

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000)
