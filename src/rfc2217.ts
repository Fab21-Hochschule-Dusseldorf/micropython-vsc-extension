// SPDX-License-Identifier: MIT

/**
 * A serial port over the network, by RFC 2217 (Telnet COM Port Control), named as pyserial
 * names one: rfc2217://host:port.
 *
 * A board's port shared by a port server is reached so, and a simulated board's: fabelica serves
 * the USB serial of its emulated Pico 2 this way, the REPL on one port and the debug channel on
 * the next. No driver and no serial device of the system are needed, so it works the same on
 * Windows, macOS and Linux.
 *
 * It answers to what this extension uses of serialport's SerialPort: the constructor's open
 * callback, the events "data", "error" and "close", write(data, cb), drain(cb), close(cb) and
 * isOpen. The telnet layer stays out of the data both ways: a 0xFF byte is sent doubled and read
 * back single, options and their subnegotiations are not data. The baud rate is asked of the
 * server as RFC 2217 does (a USB CDC ignores it, as on a board).
 */
import { EventEmitter } from "events";
import * as net from "net";

const IAC = 255, WILL = 251, DONT = 254, SB = 250, SE = 240;
const DO = 253;
const BINARY = 0, SGA = 3, COM_PORT = 44, SET_BAUDRATE = 1;

/** Whether `path` names a port over the network, rfc2217://host:port. */
export function isRfc2217(path: string): boolean {
    return /^rfc2217:\/\//i.test(path);
}

export class Rfc2217Port extends EventEmitter {
    private readonly sock: net.Socket;
    private opened = false;
    // the telnet reader: 0 data, 1 after IAC, 2 an option's byte to skip, 3 in a
    // subnegotiation, 4 IAC inside one
    private state = 0;

    constructor(opts: { path: string; baudRate?: number }, cb?: (err: Error | null) => void) {
        super();
        const url = new URL(opts.path);
        const host = url.hostname || "localhost";
        const port = Number(url.port) || 2217;
        this.sock = net.connect({ host, port }, () => {
            this.opened = true;
            const b = opts.baudRate ?? 115200;
            // (as pyserial opens such a port: binary both ways, no go-ahead, COM port control,
            // then the baud rate)
            this.sock.write(Buffer.from([
                IAC, WILL, BINARY, IAC, DO, BINARY, IAC, WILL, SGA, IAC, DO, SGA, IAC, WILL, COM_PORT,
                IAC, SB, COM_PORT, SET_BAUDRATE, (b >>> 24) & 255, (b >>> 16) & 255, (b >>> 8) & 255, b & 255, IAC, SE,
            ]));
            cb?.(null);
        });
        this.sock.setNoDelay(true);
        this.sock.on("data", (d: Buffer) => {
            const data = this.unwrap(d);
            if (data.length) {
                this.emit("data", data);
            }
        });
        this.sock.on("error", (e: Error) => {
            if (!this.opened) {
                cb?.(new Error(`Could not open ${opts.path}: ${e.message}`));
            } else {
                this.emit("error", e);
            }
        });
        this.sock.on("close", () => {
            const was = this.opened;
            this.opened = false;
            if (was) {
                this.emit("close");
            }
        });
    }

    get isOpen(): boolean {
        return this.opened;
    }

    write(data: Buffer | string | Uint8Array | number[], cb?: (err?: Error | null) => void): boolean {
        const raw = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data as Uint8Array);
        const out: number[] = [];
        for (const b of raw) {
            out.push(b);
            if (b === IAC) {
                out.push(IAC);
            }
        }
        return this.sock.write(Buffer.from(out), (err) => cb?.(err ?? null));
    }

    drain(cb?: (err?: Error | null) => void): void {
        if (this.sock.writableNeedDrain) {
            this.sock.once("drain", () => cb?.(null));
        } else {
            setImmediate(() => cb?.(null));
        }
    }

    close(cb?: (err?: Error | null) => void): void {
        if (!this.opened) {
            setImmediate(() => cb?.(null));
            return;
        }
        this.sock.once("close", () => cb?.(null));
        this.sock.end();
        this.sock.destroy();
    }

    /** The data of what the server sent, its telnet commands taken out. */
    private unwrap(d: Buffer): Buffer {
        const out: number[] = [];
        for (const b of d) {
            switch (this.state) {
                case 0:
                    if (b === IAC) { this.state = 1; } else { out.push(b); }
                    break;
                case 1:
                    if (b === IAC) { out.push(IAC); this.state = 0; }
                    else if (b >= WILL && b <= DONT) { this.state = 2; }
                    else if (b === SB) { this.state = 3; }
                    else { this.state = 0; } // (NOP, a go-ahead ...)
                    break;
                case 2:
                    this.state = 0; // (the option of a WILL, WONT, DO or DONT)
                    break;
                case 3:
                    if (b === IAC) { this.state = 4; }
                    break;
                default:
                    this.state = b === SE ? 0 : 3; // (IAC SE ends it; IAC IAC is a 255 in it)
            }
        }
        return Buffer.from(out);
    }
}

/**
 * The port `opts.path` names: over the network by RFC 2217, else serialport's SerialPort (loaded
 * by `serialport()` only then: a port over the network needs no native module).
 */
export function openSerial(serialport: () => any, opts: { path: string; baudRate: number; autoOpen?: boolean }, cb?: (err: Error | null | undefined) => void): any {
    if (isRfc2217(opts.path)) {
        return new Rfc2217Port(opts, cb);
    }
    return new (serialport().SerialPort)(opts, cb);
}
