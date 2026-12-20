import "./styles.css";
import shellHtml from "./shell.html?raw";
document.getElementById("app").innerHTML = shellHtml;
import("../app.js");
