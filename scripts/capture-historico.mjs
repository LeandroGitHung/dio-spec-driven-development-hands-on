import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const HISTORICO_DIR = resolve(ROOT, "historico");

export function argValue(args, key, fallback) {
  const found = args.find(
    (a) => a.startsWith(`${key}=`) || a.startsWith(`--${key}=`),
  );
  return found === undefined ? fallback : found.split("=").slice(1).join("=");
}

export function timestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function shortCommit() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
    }).trim();
  } catch {
    return "desconhecido";
  }
}

export function plan(kind, args, env = process.env) {
  if (kind === "demo") {
    const game = argValue(args, "game", env.GAME_SLUG ?? "super-mario-world");
    const fita = argValue(args, "fita", "casual");
    const speed = argValue(args, "speed", "1");
    return {
      kind,
      command: "tsx",
      commandArgs: ["src/game/demo.ts", ...args],
      filename: `demo-${game}-${fita}-${timestamp()}.md`,
      meta: {
        Comando: ["npm run demo", ...args].join(" "),
        Jogo: game,
        Fita: fita,
        Speed: `${speed}x`,
      },
    };
  }

  if (kind === "wiki") {
    const game = argValue(args, "game", "super-mario-world");
    const port = argValue(args, "port", "4321");
    const rest = args.filter((a) => !/^(--)?(game|port)=/.test(a));
    const pathArg = rest.find((a) => a.startsWith("openwiki")) ?? `openwiki/${game}`;
    const extraArgs = rest.filter((a) => a !== pathArg);
    return {
      kind,
      command: "openwiki",
      commandArgs: ["visualize", pathArg, "--port", port, "--no-open", ...extraArgs],
      filename: `wiki-${game}-${timestamp()}.md`,
      meta: {
        Comando: ["npm run wiki", ...args].join(" "),
        Jogo: game,
        Wiki: pathArg,
        Porta: port,
      },
    };
  }

  throw new Error(`Tipo de registro desconhecido "${kind}" (use demo ou wiki)`);
}

export function render(planned, output, status, now = new Date()) {
  const lines = [
    `# Registro de Execução — ${planned.kind}`,
    "",
    `- **Comando**: \`${planned.meta.Comando}\``,
    `- **Data/hora**: ${now.toISOString()}`,
    `- **Commit**: ${shortCommit()}`,
    ...Object.entries(planned.meta)
      .filter(([key]) => key !== "Comando")
      .map(([key, value]) => `- **${key}**: ${value}`),
    `- **Status**: ${status}`,
    "",
    "## Saída",
    "",
    "```text",
    output.replace(/\s+$/, ""),
    "```",
    "",
  ];
  return lines.join("\n");
}

export function run(planned) {
  const child = spawn(planned.command, planned.commandArgs, {
    cwd: ROOT,
    stdio: [process.stdin.isTTY ? "inherit" : "pipe", "pipe", "pipe"],
    env: process.env,
    detached: true,
  });

  const chunks = [];
  for (const streamName of ["stdout", "stderr"]) {
    const stream = child[streamName];
    stream.setEncoding("utf8");
    stream.on("data", (text) => {
      chunks.push(text);
      process[streamName].write(text);
    });
  }

  let shuttingDown = false;
  let receivedSignal = null;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (shuttingDown) return;
      shuttingDown = true;
      receivedSignal = signal;
      const send = (sig) => {
        try {
          process.kill(-child.pid, sig);
        } catch {
          child.kill(sig);
        }
      };
      send(planned.kind === "wiki" ? "SIGINT" : signal);
      if (planned.kind === "wiki") {
        setTimeout(() => send("SIGKILL"), 2_000).unref();
      }
    });
  }

  child.on("close", (code, signal) => {
    const status = signal
      ? `interrompido (${receivedSignal ?? signal})`
      : `código ${code ?? 0}`;
    const content = render(planned, chunks.join(""), status);
    mkdirSync(HISTORICO_DIR, { recursive: true });
    const path = resolve(HISTORICO_DIR, planned.filename);
    writeFileSync(path, content, "utf8");
    console.error(`[historico] ${planned.filename}`);
    process.exit(code ?? (signal ? 130 : 0));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [kind, ...args] = process.argv.slice(2);
  run(plan(kind, args));
}
