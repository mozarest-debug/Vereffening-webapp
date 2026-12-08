// leest {code, fn, args} van stdin, voert de JScript-code uit als gewone JS en schrijft het resultaat
let buf = ""; process.stdin.on("data", (d) => (buf += d)); process.stdin.on("end", () => {
  const { code, fn, args } = JSON.parse(buf);
  const f = new Function(code + "\nreturn " + fn + ";")();
  process.stdout.write(String(f.apply(null, args)));
});
