import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { registerOfflineShell } from "./lib/offline-shell";

createRoot(document.getElementById("root")!).render(<App />);
registerOfflineShell();
