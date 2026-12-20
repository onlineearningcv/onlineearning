import shellHtml from "./shell.html?raw";
document.getElementById("app").innerHTML = shellHtml;
await import("../app.js");
