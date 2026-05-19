// Server.js — Smart Ride Optimizer Backend (FIXED)
// Serves static files + runs ride.exe with piped stdin input
// Usage: node Server.js

const http = require("http");
const { spawn } = require("child_process");
const path = require("path");
const fs   = require("fs");

const PORT = 3000;
const EXE  = path.join(__dirname, "ride.exe");

const MIME = {
    ".html": "text/html",
    ".css":  "text/css",
    ".js":   "application/javascript",
    ".ico":  "image/x-icon"
};

const server = http.createServer((req, res) => {

    // ── CORS Headers (allow any origin for local dev)
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if(req.method === "OPTIONS"){
        res.writeHead(204);
        return res.end();
    }

    // ════════════════════════════════════════
    //  STATIC FILE SERVING
    // ════════════════════════════════════════
    if(req.method === "GET"){
        let url = req.url.split("?")[0]; // strip query params
        if(url === "/") url = "/index.html";

        const filePath = path.join(__dirname, url);
        const ext = path.extname(url).toLowerCase();
        const mimeType = MIME[ext] || "application/octet-stream";

        // Security: prevent path traversal
        const safeBase = path.resolve(__dirname);
        const safeTarget = path.resolve(filePath);
        if(!safeTarget.startsWith(safeBase)){
            res.writeHead(403);
            return res.end("Forbidden");
        }

        fs.readFile(filePath, (err, data) => {
            if(err){
                res.writeHead(404, {"Content-Type": "text/plain"});
                return res.end("404 - File not found: " + url);
            }
            res.writeHead(200, {"Content-Type": mimeType});
            res.end(data);
        });
        return;
    }

    // ════════════════════════════════════════
    //  POST /run — Execute ride.exe
    // ════════════════════════════════════════
    if(req.method === "POST" && req.url === "/run"){

        // Check exe exists
        if(!fs.existsSync(EXE)){
            res.writeHead(500, {"Content-Type": "text/plain"});
            return res.end(
                "ERROR: ride.exe not found.\n" +
                "Please compile first:\n" +
                "  g++ -O2 -std=c++17 -o ride.exe ride.cpp\n"
            );
        }

        // Read POST body
        let body = "";
        req.on("data", chunk => body += chunk.toString());

        req.on("end", () => {
            let parsed;
            try {
                parsed = JSON.parse(body);
            } catch(e) {
                res.writeHead(400, {"Content-Type": "text/plain"});
                return res.end("Invalid JSON body");
            }

            const input = parsed.input;
            if(!input || typeof input !== "string"){
                res.writeHead(400, {"Content-Type": "text/plain"});
                return res.end("Missing or invalid 'input' field");
            }

            // Spawn ride.exe and pipe input via stdin (no temp files)
            const proc = spawn(EXE, [], {
                cwd: __dirname
            });

            // Kill process if it takes too long (8 s guard)
            const killTimer = setTimeout(() => {
                proc.kill();
                if(!res.headersSent){
                    res.writeHead(504, {"Content-Type": "text/plain"});
                    res.end("Timeout: ride.exe took too long (>8 s)");
                }
            }, 8000);

            let stdout = "";
            let stderr = "";

            proc.stdout.on("data", d => stdout += d.toString());
            proc.stderr.on("data", d => stderr += d.toString());

            proc.on("error", err => {
                clearTimeout(killTimer);
                res.writeHead(500, {"Content-Type": "text/plain"});
                res.end("Failed to start ride.exe:\n" + err.message);
            });

            proc.on("close", code => {
                clearTimeout(killTimer);
                if(res.headersSent) return; // already sent timeout response
                if(stderr){
                    res.writeHead(500, {"Content-Type": "text/plain"});
                    return res.end("C++ Error:\n" + stderr);
                }
                res.writeHead(200, {"Content-Type": "text/plain; charset=utf-8"});
                res.end(stdout || "(no output)");
            });

            // Write input to stdin and close
            proc.stdin.write(input);
            proc.stdin.end();
        });

        return;
    }

    // ── 404 fallback
    res.writeHead(404, {"Content-Type": "text/plain"});
    res.end("404 Not Found");
});

server.listen(PORT, "127.0.0.1", () => {
    console.log("╔════════════════════════════════════╗");
    console.log("║  Smart Ride Optimizer — Running    ║");
    console.log("╠════════════════════════════════════╣");
    console.log(`║  http://localhost:${PORT}              ║`);
    console.log("╚════════════════════════════════════╝");
});

server.on("error", err => {
    if(err.code === "EADDRINUSE"){
        console.error(`\nERROR: Port ${PORT} is already in use.`);
        console.error("Run: taskkill /F /IM node.exe   (Windows)");
        console.error("Or:  killall node               (Linux/Mac)\n");
    } else {
        console.error("Server error:", err);
    }
    process.exit(1);
});
