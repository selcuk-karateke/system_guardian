import { Client } from "ssh2";
import type { SshTarget } from "./target";
import type { SshClient, SshExecResult } from "./types";

export class RealSshClient implements SshClient {
  private client: Client | null = null;
  private readonly target: SshTarget;

  constructor(target: SshTarget) {
    this.target = target;
  }

  private async connect(): Promise<Client> {
    if (this.client) return this.client;

    const { host, port, username, privateKey, password } = this.target;

    return new Promise((resolve, reject) => {
      const client = new Client();
      client
        .on("ready", () => {
          this.client = client;
          resolve(client);
        })
        .on("error", (err) => {
          this.client = null;
          const hint =
            err.message.includes("authentication methods failed")
              ? " – Prüfe Key/Passwort und authorized_keys auf dem Zielhost."
              : "";
          reject(new Error(`${err.message}${hint}`));
        })
        .connect({
          host,
          port,
          username,
          privateKey: privateKey || undefined,
          password: password || undefined,
          readyTimeout: 20000,
          tryKeyboard: false,
        });
    });
  }

  async exec(command: string, timeoutMs = 30000): Promise<SshExecResult> {
    const client = await this.connect();
    return new Promise((resolve, reject) => {
      let stream: { close: () => void } | null = null;
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          stream?.close();
        } catch {
          /* channel already gone */
        }
        reject(new Error(`SSH timeout: ${command}`));
      }, timeoutMs);
      client.exec(command, (err, nextStream) => {
        if (err) {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(err);
          }
          return;
        }
        stream = nextStream;
        let stdout = "";
        let stderr = "";
        nextStream
          .on("close", (code: number) => {
            clearTimeout(timer);
            if (settled) return;
            settled = true;
            resolve({ stdout, stderr, code: code ?? 0 });
          })
          .on("data", (d: Buffer) => {
            stdout += d.toString();
          });
        nextStream.stderr?.on("data", (d: Buffer) => {
          stderr += d.toString();
        });
      });
    });
  }
}
