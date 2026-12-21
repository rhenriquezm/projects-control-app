#!/bin/sh
# Hook PreToolUse (matcher: Bash). Lee el JSON del evento por stdin y bloquea
# (exit 2 + mensaje en stderr) comandos peligrosos. Falla abierto (exit 0) si
# no puede parsear. Usa node (sin jq).
command -v node >/dev/null 2>&1 || exit 0

node -e '
let raw = "";
process.stdin.on("data", d => raw += d);
process.stdin.on("end", () => {
  let cmd;
  try {
    const j = JSON.parse(raw);
    cmd = j && j.tool_input && j.tool_input.command;
  } catch (e) { process.exit(0); }
  if (typeof cmd !== "string" || !cmd) process.exit(0);

  const block = (msg) => { console.error("Bloqueado por validate-bash.sh: " + msg); process.exit(2); };

  // Separa en subcomandos simples (; && || | saltos de línea).
  const parts = cmd.split(/&&|\|\||;|\||\n/).map(s => s.trim()).filter(Boolean);
  const SENSIBLE = /(^|[\s\/=])(\.env(\.[\w.-]+)?|data(\/|\s|$)|node_modules(\/|\s|$))/;
  const ENV_FILE = /(^|[\s\/"\x27=<])\.env(\s|$|["\x27])/;

  for (const p of parts) {
    // git push --force / -f / --force-with-lease
    if (/\bgit\b[^\n]*\bpush\b/.test(p) && /(\s--force(-with-lease)?\b|\s-[a-zA-Z]*f[a-zA-Z]*(\s|$)|\s\+\S)/.test(p))
      block("git push con --force/-f no está permitido.");
    // git add -A / --all / . / -u amplio
    if (/\bgit\s+add\b/.test(p)) {
      const args = p.replace(/^.*?\bgit\s+add\b/, "").trim().split(/\s+/).filter(Boolean);
      for (const a of args) {
        if (a === "-A" || a === "--all" || a === "." || a === "./" || a === "*")
          block("git add -A / git add . no está permitido: agrega los archivos por nombre.");
        if (/(^|\/)\.env(\.[\w.-]+)?$/.test(a) && !/\.env\.example$/.test(a))
          block("no se puede agregar .env a git.");
        if (/(^|\/)(data|node_modules)(\/|$)/.test(a) && !/data\/\.gitkeep$/.test(a))
          block("no se puede agregar data/ ni node_modules/ a git.");
      }
    }
    // rm -rf fuera de /tmp o scratchpad
    if (/\brm\b/.test(p)) {
      const m = p.match(/\brm\s+(.*)$/);
      const args = m ? m[1].split(/\s+/).filter(Boolean) : [];
      const flags = args.filter(a => a.startsWith("-")).join("");
      const rec = /r/i.test(flags) || args.includes("--recursive");
      const force = /f/.test(flags) || args.includes("--force");
      if (rec && force) {
        const targets = args.filter(a => !a.startsWith("-"));
        const ok = (t) => {
          const u = t.replace(/^["\x27]|["\x27]$/g, "");
          return /^(\/tmp\/|\/private\/tmp\/|\/var\/folders\/)/.test(u) || /(^|\/)(scratchpad)(\/|$)/.test(u) || /^\$TMPDIR\//.test(u);
        };
        if (!targets.length || !targets.every(ok))
          block("rm -rf solo se permite dentro de /tmp o del scratchpad.");
      }
    }
    // leer .env
    if (/^(cat|less|more|head|tail|bat|nl|tac|strings|xxd|od|grep|rg|awk|sed|cp|source|\.)\s/.test(p) && ENV_FILE.test(p) && !/\.env\.example/.test(p))
      block("leer .env no está permitido (contiene secretos).");
  }
  process.exit(0);
});
' || { rc=$?; [ "$rc" -eq 2 ] && exit 2; exit 0; }
exit 0
