import { useEffect, useState } from "react";
import { socket } from "./socket";

export default function ChatWindow({ username, space }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [leaderboard, setLeaderboard] = useState([]);
  const [users, setUsers] = useState([]);
  const [currentSong, setCurrentSong] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    socket.on("chat_message", (msg) => {
      setMessages((prev) => [...prev, msg]);
    });

    socket.on("leaderboard", (data) => {
      setLeaderboard(data);
    });

    socket.on("users_list", (data) => {
      setUsers(data);
    });

    socket.on("current_song", (song) => {
      setCurrentSong(song);
    });

    socket.on("admin_data", (data) => {
      setIsAdmin(data.isAdmin);
    });

    socket.on("user_kicked", (data) => {
      if (data.user === username) {
        alert("You have been removed from the space by the admin.");
        window.location.reload();
      }
    });

    socket.on("clear_user_data", ({ user }) => {
      setMessages((prev) => prev.filter((m) => m.user !== user));
      setLeaderboard((prev) => prev.filter((s) => s.submitted_by !== user));
    });

    return () => {
      socket.off("chat_message");
      socket.off("leaderboard");
      socket.off("users_list");
      socket.off("current_song");
      socket.off("admin_data");
      socket.off("user_kicked");
      socket.off("clear_user_data");
    };
  }, []);

  const sendMessage = () => {
    if (!input) return;
    socket.emit("send_message", { user: username, msg: input, space });
    setInput("");
  };

  const suggestSong = () => {
    const song = prompt("Enter song name or link:");
    if (song) {
      socket.emit("suggest_song", { user: username, song, space });
    }
  };

  const upvote = (id) => {
    socket.emit("upvote_song", { space, songId: id, user: username });
  };

  const deleteSong = (id) => {
    if (window.confirm("Are you sure you want to delete this song?")) {
      setMessages((prev) => prev.filter((m) => m.songId !== id));
      setLeaderboard((prev) => prev.filter((s) => s.id !== id));
      socket.emit("delete_song", { space, songId: id });
    }
  };

  const kickUser = (user) => {
    if (window.confirm(`Remove ${user} from this party?`)) {
      socket.emit("kick_user", { space, user });
    }
  };

  return (
    <div className="flex h-screen bg-gradient-to-r from-purple-950 via-purple-900 to-black text-white">
      {/* Left: users */}
      <div className="w-1/5 p-4 border-r border-purple-800">
        <h2 className="font-bold mb-2 text-purple-300 text-lg">Users</h2>
        <ul>
          {users.map((u) => (
            <li key={u} className="flex justify-between items-center py-1">
              <span className="text-gray-200">{u}</span>
              {isAdmin && u !== username && (
                <button
                  className="ml-2 text-xs px-3 py-1 bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white rounded-xl shadow-md transform transition duration-200 hover:scale-105"
                  onClick={() => kickUser(u)}
                >
                  Kick
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Middle: chat */}
      <div className="w-3/5 p-4 flex flex-col">
        <h2 className="font-bold text-lg mb-2 text-purple-300">
          Chat in {space}
        </h2>
        <div className="flex-1 overflow-y-auto border border-purple-700 p-3 bg-gradient-to-b from-black to-purple-950 rounded space-y-2">
          {messages.map((m, i) => (
            <div
              key={i}
              className={`mb-1 p-2 rounded ${
                m.user === "SYSTEM"
                  ? "bg-purple-800 text-yellow-300 italic"
                  : "bg-gray-900 text-white"
              }`}
            >
              <strong>{m.user}:</strong> {m.msg}
              {m.songId && (
                <>
                  <button
                    className="ml-2 px-3 py-1 bg-gradient-to-r from-yellow-400 to-yellow-500 hover:from-yellow-300 hover:to-yellow-400 text-black rounded-xl shadow-md transform transition duration-200 hover:scale-110"
                    onClick={() => upvote(m.songId)}
                  >
                    👍 Upvote
                  </button>
                  {isAdmin && (
                    <button
                      className="ml-2 px-3 py-1 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white rounded-xl shadow-md transform transition duration-200 hover:scale-110"
                      onClick={() => deleteSong(m.songId)}
                    >
                      🗑 Delete
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
        <div className="flex gap-2 mt-2">
          <input
            className="border border-purple-700 bg-gray-950 text-white flex-1 p-2 rounded focus:outline-none focus:ring focus:ring-purple-600"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your message..."
          />
          <button
            className="bg-gradient-to-r from-purple-600 to-purple-800 hover:from-purple-700 hover:to-purple-900 text-white px-4 py-2 rounded-2xl shadow-lg transform transition duration-200 hover:scale-105"
            onClick={sendMessage}
          >
            Send
          </button>
          <button
            className="bg-gradient-to-r from-green-500 to-green-700 hover:from-green-600 hover:to-green-800 text-white px-4 py-2 rounded-2xl shadow-lg transform transition duration-200 hover:scale-105"
            onClick={suggestSong}
          >
            🎵 Suggest
          </button>
        </div>
      </div>

      {/* Right: leaderboard + current song */}
      <div className="w-1/5 p-4 border-l border-purple-800 bg-gradient-to-b from-black to-purple-950">
        <h2 className="font-bold mb-2 text-purple-300">Now Playing</h2>
        {currentSong ? (
          <div className="mb-4 bg-gray-900 p-2 rounded shadow-inner">
            <p className="font-semibold">{currentSong.name}</p>
            <p className="text-sm text-gray-400">
              by {currentSong.submitted_by}
            </p>
          </div>
        ) : (
          <p className="text-gray-500">No song playing</p>
        )}

        <h2 className="font-bold mb-2 text-purple-300">Leaderboard</h2>
        <ul>
          {leaderboard.map((s, i) => (
            <li
              key={s.id}
              className="flex justify-between items-center mb-1 bg-gray-900 px-2 py-1 rounded shadow-md"
            >
              <span>
                {i + 1}. {s.name} ({s.votes})
              </span>
              {isAdmin && (
                <button
                  className="ml-2 text-xs px-3 py-1 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white rounded-xl shadow-md transform transition duration-200 hover:scale-105"
                  onClick={() => deleteSong(s.id)}
                >
                  ✖
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
