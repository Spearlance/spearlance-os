import { createRoot } from "react-dom/client";
import "./index.css";

const root = createRoot(document.getElementById("root")!);
const path = window.location.pathname.replace(/\/$/, "");

// Capability links never initialize the authenticated app, calendar, analytics
// or session listeners. The token stays in the URL fragment.
if (path === "/pulse/view" || path === "/pulse/reply") {
  document.title = "Pulse | Spearlance";
  void import("./pages/PulseLink").then(({ default: PulseLink }) =>
    root.render(<PulseLink kind={path === "/pulse/view" ? "report" : "request"} />));
} else if ((path === "/pulse/demo" || path === "/pulse/studio") && (import.meta.env.DEV || window.location.hostname.endsWith(".vercel.app"))) {
  document.title = "Pulse pilot | Sample data";
  const pilot = path === "/pulse/demo" ? import("./pages/PulseDemo") : import("./pages/PulseStudioDemo");
  void pilot.then(({ default: Demo }) => root.render(<Demo />));
} else {
  void import("./App").then(({ default: App }) => root.render(<App />));
}
