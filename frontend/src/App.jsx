import { useState } from "react";
import LandingPage from "./pages/LandingPage";
import SpacesPage from "./pages/SpacesPage";
import ChatWindow from "./pages/ChatWindow";

function App() {
  const [page, setPage] = useState("landing");
  const [username, setUsername] = useState("");
  const [space, setSpace] = useState("");

  if (page === "landing")
    return <LandingPage setPage={setPage} setUsername={setUsername} />;

  if (page === "spaces")
    return (
      <SpacesPage setPage={setPage} username={username} setSpace={setSpace} />
    );

  if (page === "chat") return <ChatWindow username={username} space={space} />;

  return null;
}

export default App;
