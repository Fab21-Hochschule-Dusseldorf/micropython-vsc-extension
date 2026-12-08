/**
 * A port over the network by RFC 2217, without a board: against a small server here that answers as
 * a port server does (its options, the baud rate's echo with code 101) and echoes what it gets.
 *
 * Checked: the open callback, the options and the baud rate sent first, data both ways with a 0xFF
 * among it (doubled on the wire, single in the data), telnet commands kept out of the data, drain,
 * close; a port nobody serves fails its open callback; openSerial takes rfc2217:// without the
 * native serialport module.
 *
 *   node test/rfc2217_test.js
 */
const net = require("net");
const assert = require("assert");
const { Rfc2217Port, openSerial, isRfc2217 } = require("../out/rfc2217");

const IAC = 255, SB = 250, SE = 240, WILL = 251, DO = 253, COM_PORT = 44;

async function main() {
    assert.ok(isRfc2217("rfc2217://localhost:2217") && isRfc2217("RFC2217://h:1") && !isRfc2217("/dev/ttyACM0") && !isRfc2217("COM3"));

    let wire = Buffer.alloc(0);
    const server = net.createServer((sock) => {
        sock.on("data", (d) => {
            wire = Buffer.concat([wire, d]);
            // (the data of it, its telnet commands taken out, echoed with 0xFF doubled; and a
            // telnet command of the server's own among it, as a port server sends them)
            const data = [];
            for (let i = 0; i < d.length; i++) {
                if (d[i] !== IAC) { data.push(d[i]); continue; }
                const c = d[++i];
                if (c === IAC) data.push(IAC);
                else if (c === SB) { while (!(d[i] === IAC && d[i + 1] === SE)) i++; i++; }
                else i++;
            }
            if (data.length) {
                const out = [IAC, WILL, COM_PORT, IAC, SB, COM_PORT, 101, 0, 1, 194, 0, IAC, SE];
                for (const b of data) out.push(...(b === IAC ? [IAC, IAC] : [b]));
                sock.write(Buffer.from(out));
            }
        });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;

    const p = await new Promise((resolve, reject) => {
        const q = new Rfc2217Port({ path: `rfc2217://127.0.0.1:${port}`, baudRate: 115200 }, (err) => (err ? reject(err) : resolve(q)));
    });
    assert.ok(p.isOpen);
    const got = [];
    p.on("data", (d) => got.push(...d));
    await new Promise((r) => p.write(Buffer.from([1, 255, 2, 13, 10]), r));
    await new Promise((r) => p.drain(r));
    for (let i = 0; i < 50 && got.length < 5; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepStrictEqual(got, [1, 255, 2, 13, 10], "the data as sent, telnet commands not among it");
    // (on the wire: the options, the baud rate 115200, then the data with 0xFF doubled)
    assert.ok(wire.includes(Buffer.from([IAC, WILL, COM_PORT])), "COM port control offered");
    assert.ok(wire.includes(Buffer.from([IAC, SB, COM_PORT, 1, 0, 1, 194, 0, IAC, SE])), "the baud rate asked");
    assert.ok(wire.includes(Buffer.from([1, 255, 255, 2, 13, 10])), "0xFF doubled on the wire");
    let closed = false;
    p.on("close", () => (closed = true));
    await new Promise((r) => p.close(r));
    for (let i = 0; i < 50 && !closed; i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(closed && !p.isOpen, "closed");

    // (no server there: its open callback says so)
    server.close();
    const err = await new Promise((resolve) => new Rfc2217Port({ path: `rfc2217://127.0.0.1:${port}` }, resolve));
    assert.ok(err instanceof Error && /Could not open rfc2217:/.test(err.message), String(err));

    // (openSerial: rfc2217:// never loads the native module)
    let loaded = false;
    const q = openSerial(() => { loaded = true; return {}; }, { path: `rfc2217://127.0.0.1:${port}`, baudRate: 115200 }, () => {});
    q.on("error", () => {});
    assert.ok(q instanceof Rfc2217Port && !loaded);
    q.close();
    console.log("rfc2217_test: ok");
}

main().catch((e) => { console.error(e); process.exit(1); });
