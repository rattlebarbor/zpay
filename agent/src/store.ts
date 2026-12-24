import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { NETWORKS, type NetworkName } from "./networks.ts";

/** Limits are stored as dollar strings so the file is easy to read and edit by hand. */
export interface Limits {
  perCall: string;
  perDay: string;
  perSellerPerDay: string;
  /** Payments above this wait for a person to run `zpay approve`. */
  approveAbove: string;
  /** Hostnames the agent may pay. Empty means any host, still inside the limits. */
  allowedSellers: string[];
}

export interface Entry {
  id: string;
  at: number;
  seller: string;
  url: string;
  payTo: string;
  amount: string;
  /**
   * reserved: about to be signed. sent: signed and handed to the seller, outcome unknown.
   * paid: the seller reported settlement. released: never left this machine.
   * Everything except `released` counts against the budget.
   */
  status: "reserved" | "sent" | "paid" | "released";
  tx?: string;
}

export interface Approval {
  id: string;
  at: number;
  method: string;
  url: string;
  payTo: string;
  amount: string;
  status: "pending" | "approved" | "used" | "denied";
}

export interface State { entries: Entry[]; approvals: Approval[] }
interface Config { network: NetworkName; limits: Limits }
type KeyFile = { address: string } & (
  | { kind: "plain"; key: `0x${string}` }
  | { kind: "scrypt-aes-256-gcm"; salt: string; iv: string; tag: string; data: string }
);

export const DEFAULT_LIMITS: Limits = {
  perCall: "0.50", perDay: "5.00", perSellerPerDay: "2.00", approveAbove: "0.20", allowedSellers: [],
};

export class Store {
  readonly dir: string;
  constructor(dir = process.env.ZPAY_HOME ?? join(homedir(), ".zpay")) { this.dir = dir; }

  private path(name: string) { return join(this.dir, name); }
  private read<T>(name: string): T { return JSON.parse(readFileSync(this.path(name), "utf8")) as T; }
  private write(name: string, value: unknown) {
    const tmp = this.path(`${name}.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    renameSync(tmp, this.path(name));
  }

  get exists() { return existsSync(this.path("wallet.json")); }

  init(network: NetworkName = "base-sepolia", passphrase = process.env.ZPAY_PASSPHRASE): string {
    if (this.exists) throw new Error(`A wallet already exists in ${this.dir}`);
    if (NETWORKS[network].real && !passphrase) {
      throw new Error("Set ZPAY_PASSPHRASE first. Real-money wallets must be encrypted.");
    }
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const key = generatePrivateKey();
    const { address } = privateKeyToAccount(key);
    let file: KeyFile = { address, kind: "plain", key };
    if (passphrase) {
      const salt = randomBytes(16), iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", scryptSync(passphrase, salt, 32), iv);
      const data = Buffer.concat([c.update(key, "utf8"), c.final()]);
      file = {
        address, kind: "scrypt-aes-256-gcm", salt: salt.toString("hex"), iv: iv.toString("hex"),
        tag: c.getAuthTag().toString("hex"), data: data.toString("hex"),
      };
    }
    this.write("config.json", { network, limits: DEFAULT_LIMITS } satisfies Config);
    this.write("state.json", { entries: [], approvals: [] } satisfies State);
    this.write("wallet.json", file);
    return address;
  }

  address(): string { return this.read<KeyFile>("wallet.json").address; }

  account(passphrase = process.env.ZPAY_PASSPHRASE): PrivateKeyAccount {
    const f = this.read<KeyFile>("wallet.json");
    if (f.kind === "plain") {
      if (NETWORKS[this.config().network].real) throw new Error("Refusing to use an unencrypted key with real money.");
      return privateKeyToAccount(f.key);
    }
    if (!passphrase) throw new Error("This wallet is encrypted. Set ZPAY_PASSPHRASE.");
    const d = createDecipheriv("aes-256-gcm", scryptSync(passphrase, Buffer.from(f.salt, "hex"), 32), Buffer.from(f.iv, "hex"));
    d.setAuthTag(Buffer.from(f.tag, "hex"));
    try {
      const key = Buffer.concat([d.update(Buffer.from(f.data, "hex")), d.final()]).toString("utf8");
      return privateKeyToAccount(key as `0x${string}`);
    } catch { throw new Error("Wrong passphrase."); }
  }

  config(): Config { return this.read<Config>("config.json"); }
  setLimits(limits: Limits) { this.write("config.json", { ...this.config(), limits }); }
  state(): State { return this.read<State>("state.json"); }

  /** Read-modify-write under a lock file, so two agents can't both spend the last dollar. */
  async update<T>(fn: (s: State) => T): Promise<T> {
    const lock = this.path("state.lock");
    let fd: number | undefined;
    for (let i = 0; i < 200 && fd === undefined; i++) {
      try { fd = openSync(lock, "wx"); }
      catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code !== "EEXIST" && code !== "EPERM") throw e;
        await sleep(15 + Math.random() * 20);
      }
    }
    // Fail closed. A stale lock needs a person, not a guess that could double-spend.
    if (fd === undefined) throw new Error(`Wallet is locked. If no zpay process is running, delete ${lock}`);
    try {
      const s = this.state();
      const out = fn(s);
      this.write("state.json", s);
      return out;
    } finally { closeSync(fd); rmSync(lock, { force: true }); }
  }
}
