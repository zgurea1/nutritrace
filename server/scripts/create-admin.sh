#!/usr/bin/env bash
# Run from an authorized NutriTrace server terminal with DB_PATH set.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

if [[ $# -ne 1 ]]; then
  printf 'Utilizare: bash scripts/create-admin.sh NUME_UTILIZATOR\n' >&2
  exit 1
fi

read -r -s -p 'Parola noului administrator: ' password </dev/tty
printf '\n' >/dev/tty
read -r -s -p 'Confirmă parola: ' confirmation </dev/tty
printf '\n' >/dev/tty
if [[ "$password" != "$confirmation" ]]; then
  printf 'Parolele nu coincid.\n' >&2
  exit 1
fi
unset confirmation

printf '%s' "$password" | node --input-type=module -e '
import fs from "node:fs";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import { estimate, STRONG_MIN_SCORE } from "./lib/password-strength.js";

const username = process.argv[1].trim().toLowerCase();
const password = fs.readFileSync(0, "utf8");
const dbPath = process.env.DB_PATH;

if (!dbPath) throw new Error("DB_PATH lipsește din mediul containerului.");
if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
  throw new Error("Numele trebuie să aibă 3–40 de caractere: litere, cifre, punct, cratimă sau underscore.");
}
if (password.length < 12 || Buffer.byteLength(password) > 72 ||
    !/[a-z]/.test(password) || !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password) || !/[^a-zA-Z0-9]/.test(password)) {
  throw new Error("Alege o parolă de minimum 12 caractere, cu majusculă, minusculă, cifră și simbol, de maximum 72 de octeți.");
}

const db = new Database(dbPath, { fileMustExist: true });
try {
  const policy = db.prepare("SELECT value FROM app_config WHERE key = ?").get("password_policy")?.value;
  if (policy === "strong" && estimate(password, [username]).score < STRONG_MIN_SCORE) {
    throw new Error("Parola este prea ușor de ghicit pentru politica de securitate a aplicației.");
  }
  const hash = bcrypt.hashSync(password, 12);
  const createAdmin = db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM users LIMIT 1").get()) {
      throw new Error("Instanța nu are conturi. Creează primul administrator din configurarea NutriTrace.");
    }
    if (db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(username)) {
      throw new Error("Numele există deja.");
    }
    db.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)")
      .run(username, hash, "admin");
  });
  createAdmin.immediate();
  console.log(`Administrator creat. Nume de utilizator: ${username}`);
} finally {
  db.close();
}
' -- "$1"
