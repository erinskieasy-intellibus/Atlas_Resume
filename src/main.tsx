import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./legacy-design-system/legacy.css";
import "./design-system/aligned.css";
import "./design-system/primitives/floating.behavior.js";
import "./design-system/primitives/scrollbar.behavior.js";
import "./design-system/upload/upload.behavior.js";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
