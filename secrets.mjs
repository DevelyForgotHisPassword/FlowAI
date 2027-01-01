import { randomBytes, createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
const key = () => randomBytes(32).toString("hex");
const password = key();
writeFileSync(
  ".dev.vars",
  [
    "OWNER_HASH=" + createHash("sha256").update(password).digest("hex"),
    "TOKEN_KEY=" + key(),
    "WEBHOOK_VERIFY=" + key(),
    "IG_APP_SECRET=",
  ].join("\n"),
  { flag: "wx", mode: 0o600 },
);
console.log(
  "Save your owner password in a password manager now. It cannot be recovered.\n" +
    password,
);
